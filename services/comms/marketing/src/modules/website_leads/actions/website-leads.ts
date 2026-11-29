import { createHash } from "node:crypto";

import { renderEmail } from "@academorix/emails";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn, info } from "encore.dev/log";
import type { IsEmail, MaxLen, MinLen } from "encore.dev/validate";
import { notifications } from "~encore/clients";

import { edgeClient, hit, skipIp } from "../../../../../../lib/rate-limit";
import { sendLimits } from "../../../infra/cache";
import { queueCrmLead } from "./crm-twenty";
import { retentionWindowDays } from "../services/retention-window";
import { getOrm } from "../../../database/orm";

/*
 * Website form fallback (TASKLIST S.52 lane): the landing emails its demo / waitlist / DPA /
 * beta forms to the team through Resend; when that fails or is not configured, it hands the
 * submission here so nothing is lost. The row is kept until the team inbox has it: one attempt
 * right away, then the cron retries with backoff. A row is deleted as soon as it is emailed, and
 * anything still here after 30 days is purged (it holds a visitor's name and email).
 *
 * `website_leads` is global by design (a website visitor has no tenant): no RLS, written only by
 * the public endpoint below, read only by the retry job. Logs never carry what the visitor typed.
 *
 * NL2: on the first receipt of a `ref` the visitor also gets one acknowledgement (what happens
 * next, our reference, nothing they typed) in the landing page's language. The landing sends it
 * itself when its own email went out, and hands the lead here only when it did not, so a visitor
 * is acknowledged once. Best effort: no retry, and a failure never fails the lead.
 *
 * CRM (crm-twenty.ts, flag `marketing.crm.twenty`, off by default): a demo / DPA lead reaching this
 * endpoint WITH our landing's edge proof is also queued for the Twenty CRM while the flag is on and
 * Twenty is configured. With `CRM_HANDOFF` on (apps/landing), the landing hands over the leads it emailed
 * itself too, marked `emailed: true`: those are not kept here or emailed again, their visitor is not
 * acknowledged again, and without the proof they are dropped (`leadPolicy`). Hand-offs count in
 * their own rate buckets.
 */

/** The team inbox (same default as the landing's `LEADS_TO`). */
const TEAM_INBOX = "hello@academorix.com";
const MAX_ATTEMPTS = 12;

type LeadKind = "demo" | "waitlist" | "dpa" | "beta";
/** The landing's languages (`apps/landing/lib/i18n/locale.ts`). */
type LeadLocale = "en" | "ar" | "ru";

const SUBJECT: Record<LeadKind, string> = {
  demo: "Demo request",
  waitlist: "AI waitlist sign-up",
  dpa: "DPA request",
  beta: "Mobile beta sign-up",
};

/** Per caller IP, and for everyone together (the landing Worker forwards the visitor's IP). */
const IP_LIMIT = { bucket: "website-lead-ip", max: 10, windowMs: 600_000 };
const ALL_LIMIT = { bucket: "website-lead-all", max: 300, windowMs: 3_600_000 };
/** Per submitted email (L.6): one inbox can't be flooded from many networks. */
export const EMAIL_LIMIT = { bucket: "website-lead-email", max: 5, windowMs: 3_600_000 };
/**
 * The landing's CRM hand-off (`emailed: true`) has its own buckets, so a visitor's hand-off never
 * spends the fallback's allowance (and the reverse). Per visitor IP (forwarded with the proof),
 * per email, and overall.
 */
export const HANDOFF_IP_LIMIT = { bucket: "website-lead-handoff-ip", max: 10, windowMs: 600_000 };
export const HANDOFF_EMAIL_LIMIT = {
  bucket: "website-lead-handoff-email",
  max: 5,
  windowMs: 3_600_000,
};
const HANDOFF_ALL_LIMIT = { bucket: "website-lead-handoff-all", max: 300, windowMs: 3_600_000 };

/**
 * What a submission may do (pure; exported for the test). The CRM, and the `emailed` hand-off at
 * all, need our own landing's edge proof (`EdgeWorkerSharedSecret`): anyone can POST to this
 * public endpoint, so without the proof a hand-off is dropped and nothing reaches the CRM.
 */
export function leadPolicy(input: { emailed: boolean; trusted: boolean }): {
  /** Keep it for the team inbox (the email fallback) and acknowledge the visitor. */
  keepForEmail: boolean;
  /** Hand it to the CRM queue (which still needs the flag, Twenty's config and a demo / DPA kind). */
  crm: boolean;
} {
  if (input.emailed) return { keepForEmail: false, crm: input.trusted };
  return { keepForEmail: true, crm: input.trusted };
}

export interface WebsiteLeadField {
  name: string & MinLen<1> & MaxLen<40>;
  value: string & MaxLen<2000>;
}

export interface WebsiteLeadRequest {
  kind: LeadKind;
  /** The landing's reference for this submission; a repeated POST with it is a no-op. */
  ref: string & MinLen<8> & MaxLen<64>;
  email: string & IsEmail & MaxLen<254>;
  fields: WebsiteLeadField[] & MaxLen<20>;
  /** The language of the landing page the form was sent from (the acknowledgement's); default en. */
  locale?: LeadLocale;
  /** Honeypot: humans never fill it. A filled one is accepted and dropped. */
  website?: string;
  /**
   * The landing already emailed the team and acknowledged the visitor: nothing is kept for
   * email or acknowledged here; the lead is only handed to the CRM (when it is on).
   */
  emailed?: boolean;
}

export interface WebsiteLeadResponse {
  ok: true;
  /** Whether the team inbox already has it (otherwise it is queued for retry). */
  delivered: boolean;
}

interface LeadRow {
  id: string;
  kind: LeadKind;
  ref: string;
  reply_to: string;
  fields: WebsiteLeadField[];
  attempts: number;
}

const conn = async () => (await getOrm()).em.fork().getConnection();

/** One send attempt. Deletes the row on success; otherwise schedules the next try. */
export async function attempt(row: LeadRow): Promise<boolean> {
  const db = await conn();
  let status = "failed";
  try {
    const email = await renderEmail("lead-received", {
      form: SUBJECT[row.kind],
      reference: row.ref.slice(0, 8),
      fields: row.fields,
      replyTo: row.reply_to,
    });
    status = (
      await notifications.sendTransactionalEmail({
        to: TEAM_INBOX,
        subject: email.subject,
        html: email.html,
        text: email.text,
        replyTo: row.reply_to,
        idempotencyKey: createHash("sha256").update(`website-lead:${row.id}`).digest("hex"),
      })
    ).status;
  } catch (e) {
    warn("website lead: send threw", { error: e instanceof Error ? e.name : "error" });
  }
  if (status === "sent") {
    await db.execute(`DELETE FROM website_leads WHERE id = ?::uuid`, [row.id]);
    info("website lead emailed", { kind: row.kind, ref: row.ref.slice(0, 8) });
    return true;
  }
  const attempts = row.attempts + 1;
  // 5 min, 10, 20 … capped at 6 h.
  const delayMin = Math.min(5 * 2 ** (attempts - 1), 360);
  await db.execute(
    `UPDATE website_leads SET attempts = ?, last_error = ?,
       next_attempt_at = now() + (? * interval '1 minute') WHERE id = ?::uuid`,
    [attempts, status, delayMin, row.id],
  );
  const level = attempts >= MAX_ATTEMPTS ? "error" : "warn";
  if (level === "error") {
    error("website lead not emailed yet", {
      kind: row.kind,
      ref: row.ref.slice(0, 8),
      attempts,
      status,
    });
  } else {
    warn("website lead not emailed yet", {
      kind: row.kind,
      ref: row.ref.slice(0, 8),
      attempts,
      status,
    });
  }
  return false;
}

/**
 * NL2: the visitor's acknowledgement for a kept lead — the form kind, our short reference and the
 * language, never a field the visitor typed. Pure, so the content rule is testable.
 */
export function acknowledgement(row: Pick<LeadRow, "id" | "kind" | "ref">, locale?: LeadLocale) {
  return {
    props: { kind: row.kind, reference: row.ref.slice(0, 8), locale: locale ?? "en" } as const,
    idempotencyKey: createHash("sha256").update(`website-lead-ack:${row.id}`).digest("hex"),
  };
}

/** Send the acknowledgement once. Never throws; logs the outcome as a code only. */
export async function acknowledgeVisitor(
  row: Pick<LeadRow, "id" | "kind" | "ref" | "reply_to">,
  locale?: LeadLocale,
): Promise<string> {
  const ack = acknowledgement(row, locale);
  let status = "failed";
  try {
    const email = await renderEmail("lead-acknowledged", ack.props);
    status = (
      await notifications.sendTransactionalEmail({
        to: row.reply_to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        replyTo: TEAM_INBOX,
        idempotencyKey: ack.idempotencyKey,
      })
    ).status;
  } catch (e) {
    warn("website lead acknowledgement threw", { error: e instanceof Error ? e.name : "error" });
  }
  if (status !== "sent")
    warn("website lead acknowledgement not sent", {
      kind: row.kind,
      ref: row.ref.slice(0, 8),
      status,
    });
  return status;
}

/**
 * `POST /public/marketing/website-leads` — PUBLIC (no sign-in by design): the landing's fallback
 * when its own email delivery fails, and its CRM hand-off (`emailed: true`) when it did not.
 * Validated at the boundary, rate-limited per IP and overall, honeypot-guarded, idempotent on `ref`.
 */
export const submitWebsiteLead = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/public/marketing/website-leads",
    sensitive: true,
  },
  async (req: WebsiteLeadRequest): Promise<WebsiteLeadResponse> => {
    const { ip, trusted } = edgeClient();
    const policy = leadPolicy({ emailed: req.emailed === true, trusted });
    const email = req.email.trim().toLowerCase();
    if (req.emailed === true) {
      // The CRM hand-off. Without our landing's edge proof it is dropped (with the same answer)
      // BEFORE anything is counted: a stranger must not be able to spend the hand-off buckets
      // (overall, or one email's) and so block the landing's real hand-offs.
      if (!policy.crm) {
        warn("website lead hand-off without the edge proof: dropped", {
          kind: req.kind,
          ref: req.ref.slice(0, 8),
        });
        return { ok: true, delivered: true };
      }
      // Proven to be our landing: its own buckets, per visitor IP, per email and overall.
      if (!skipIp(ip)) await hit(sendLimits, HANDOFF_IP_LIMIT, ip);
      await hit(sendLimits, HANDOFF_ALL_LIMIT, "all");
      if ((req.website ?? "") !== "") return { ok: true, delivered: true };
      await hit(sendLimits, HANDOFF_EMAIL_LIMIT, email);
      // Never throws; stores nothing while the CRM is off; idempotent on ref.
      await queueCrmLead({ kind: req.kind, ref: req.ref, email: req.email, fields: req.fields });
      return { ok: true, delivered: true };
    }

    if (!skipIp(ip)) await hit(sendLimits, IP_LIMIT, ip);
    await hit(sendLimits, ALL_LIMIT, "all");
    if ((req.website ?? "") !== "") return { ok: true, delivered: false };
    await hit(sendLimits, EMAIL_LIMIT, email);
    if (policy.crm)
      await queueCrmLead({ kind: req.kind, ref: req.ref, email: req.email, fields: req.fields });

    const db = await conn();
    const rows = await db.execute<LeadRow[]>(
      `INSERT INTO website_leads (id, kind, ref, reply_to, fields)
       VALUES (gen_random_uuid(), ?, ?, ?, ?::jsonb)
       ON CONFLICT (ref) DO NOTHING
       RETURNING id::text AS id, kind, ref, reply_to, fields, attempts`,
      [req.kind, req.ref, req.email.trim(), JSON.stringify(req.fields)],
    );
    const row = rows[0];
    // Already received (a retried POST): the first call owns delivery and the acknowledgement.
    if (!row) return { ok: true, delivered: false };
    const delivered = await attempt(row);
    await acknowledgeVisitor(row, req.locale);
    return { ok: true, delivered };
  },
);

/** Retry due leads, then purge what is past retention. Internal (cron). */
export const retryWebsiteLeads = api(
  { expose: false, method: "POST", path: "/internal/marketing/website-leads/retry" },
  async (): Promise<{ sent: number; pending: number; purged: number }> => {
    const db = await conn();
    const due = await db.execute<LeadRow[]>(
      `SELECT id::text AS id, kind, ref, reply_to, fields, attempts FROM website_leads
        WHERE next_attempt_at <= now() AND attempts < ?
        ORDER BY next_attempt_at LIMIT 25`,
      [MAX_ATTEMPTS],
    );
    let sent = 0;
    for (const row of due) if (await attempt(row)) sent++;
    const purged = await db.execute<{ id: string }[]>(
      `DELETE FROM website_leads WHERE created_at < now() - (? * interval '1 day') RETURNING id`,
      [await retentionWindowDays("retention.leads.days")],
    );
    if (purged.length) warn("website leads purged unsent", { count: purged.length });
    const [count] = await db.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM website_leads`,
    );
    return { sent, pending: count?.n ?? 0, purged: purged.length };
  },
);

export const _retryWebsiteLeads = new CronJob("marketing-website-leads-retry", {
  title: "Email website form submissions the landing could not deliver (retry + 30-day purge)",
  every: "5m",
  endpoint: retryWebsiteLeads,
});
