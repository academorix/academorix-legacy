import {
  CONTACT_IMPORT_MAX_ROWS,
  parseContactCsv,
  type MarketingChannel,
  type MarketingLocale,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { randomToken, sha256Hex } from "@academorix/backend-kit/token-crypto";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { identity, notifications, people } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { envConfig } from "../../../../../../lib/env-config";
import { requirePermission } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { hit, hitIp, retryAfterOf } from "../../../../../../lib/rate-limit";
import { authAs } from "../../../../../../lib/synthetic-auth";
import {
  recordAudit,
  recordSystemAudit,
  rootPathOf,
} from "../../marketing/functions/audit-publish";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { academyName } from "../../campaigns/services/campaigns";
import { appendConsent, effectiveFor, ledgerOf } from "../services/consent";
import { gate } from "../../marketing/functions/gate";
import { getOrm } from "../../../database/orm";
import { readSettings } from "../../campaigns/services/settings";
import { inTenant, me, namesOf, rootOf } from "../../campaigns/services/shared";
import { tid } from "../../campaigns/services/tenant-sql";

/*
 * CSV contact import with double opt-in (spec 048 Phase 2, row 2.75).
 *
 * Staff upload a list of addresses the academy says agreed to hear from it. Only the email
 * column is read; each address is matched to a member of THIS academy (identity), then kept only
 * if people says they are a Recipient — a guardian or an athlete aged 18+, never a minor. For
 * every channel still without a decision the ledger gets `pending_double_opt_in` /
 * `import_declared`, which never counts as an opt-in. The dispatcher then emails each person a
 * confirmation link; only their click appends the opt-in (source `link`). Anyone who opted out
 * (or is CRM-blocked) is never asked again. No address, name or row content is stored: the
 * import keeps counts, the confirmations keep user ids and a hashed token.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** 10 imports per academy per hour; a confirmation link is tried at most 30 times per IP / 10 min. */
const IMPORT_LIMIT = { bucket: "contact-import", max: 10, windowMs: 3_600_000 };
const CONFIRM_LIMIT = { bucket: "consent-confirm", max: 30, windowMs: 600_000 };
/** Confirmation emails per academy per dispatcher run (one per minute). */
export const CONFIRM_PER_TICK = 100;
const MAX_CSV_CHARS = 1_000_000;

export interface ContactImportWire {
  id: string;
  channels: string[];
  evidence: string;
  rows: number;
  invalid: number;
  unmatched: number;
  notEligible: number;
  already: number;
  optedOut: number;
  invited: number;
  /** Confirmation emails sent so far / people who confirmed. */
  sent: number;
  confirmed: number;
  createdByName: string;
  createdAt: string;
}

interface ImportRow {
  id: string;
  channels: string[];
  evidence: string;
  total_rows: number;
  invalid: number;
  unmatched: number;
  not_eligible: number;
  already: number;
  opted_out: number;
  invited: number;
  created_by: string;
  created_at: Date;
  sent: number;
  confirmed: number;
}

async function listImports(em: EntityManager, limit: number): Promise<ContactImportWire[]> {
  const rows = await em.execute<ImportRow[]>(
    `SELECT i.id::text AS id, i.channels, i.evidence, i.total_rows, i.invalid, i.unmatched,
            i.not_eligible, i.already, i.opted_out, i.invited, i.created_by::text AS created_by,
            i.created_at,
            count(c.user_id) FILTER (WHERE c.status IN ('sent','confirmed'))::int AS sent,
            count(c.user_id) FILTER (WHERE c.status = 'confirmed')::int AS confirmed
       FROM contact_imports i
       LEFT JOIN consent_confirmations c ON c.tenant_id = i.tenant_id AND c.import_id = i.id
      WHERE i.tenant_id = ?::uuid
      GROUP BY i.id ORDER BY i.created_at DESC, i.id DESC LIMIT ${limit}`,
    [tid(em)],
  );
  const names = await namesOf(rows.map((r) => toPublicId("user", r.created_by)));
  return rows.map((r) => ({
    id: toPublicId("contactImport", r.id),
    channels: r.channels,
    evidence: r.evidence,
    rows: r.total_rows,
    invalid: r.invalid,
    unmatched: r.unmatched,
    notEligible: r.not_eligible,
    already: r.already,
    optedOut: r.opted_out,
    invited: r.invited,
    sent: r.sent,
    confirmed: r.confirmed,
    createdByName: names.get(toPublicId("user", r.created_by)) ?? "A member",
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** `GET /marketing/imports` — the latest 50 imports with their confirmation counts. */
export const contactImports = api(
  { expose: true, auth: true, method: "GET", path: "/marketing/imports" },
  async (): Promise<{ items: ContactImportWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.view", null);
      return inTenant(a, async (em) => ({ items: await listImports(em, 50) }));
    }),
);

interface ImportInputWire extends Idem {
  /** The file's text (UTF-8). Only the email column is read. */
  csv: string;
  channels: string[];
  /** Where and how the academy collected the consent (no personal details). */
  evidence: string;
}

const chunks = <T>(xs: readonly T[], n: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Members of this academy with these addresses (identity, 500 per call). */
async function matchMembers(emails: readonly string[], a: AuthData): Promise<Set<string>> {
  const out = new Set<string>();
  for (const part of chunks(emails, 500)) {
    const r = await identity.membersByEmail({ emails: part }, { authData: a });
    for (const m of r.members) out.add(m.userId);
  }
  return out;
}

/** The Recipients among these users (guardians / adults; minors never), with their blocker. */
async function recipientsAmong(
  userIds: readonly string[],
  a: AuthData,
): Promise<Map<string, { blocker: string | null; language: string | null }>> {
  const out = new Map<string, { blocker: string | null; language: string | null }>();
  for (const part of chunks(userIds, 500)) {
    const r = await people.marketingRecipients(
      { scopeIds: [], teamIds: [], sportKeys: [], personas: [], userIds: part },
      { authData: a },
    );
    for (const x of r.recipients)
      out.set(x.userId, { blocker: x.marketingBlocker, language: x.language });
  }
  return out;
}

/** What one import does with each person (pure, exported for tests). */
export function planImport(
  people_: ReadonlyMap<string, { blocker: string | null }>,
  consent: ReadonlyMap<string, Partial<Record<MarketingChannel, string>>>,
  pending: ReadonlySet<string>,
  channels: readonly MarketingChannel[],
): {
  invite: { userId: string; channels: MarketingChannel[] }[];
  already: number;
  optedOut: number;
} {
  const invite: { userId: string; channels: MarketingChannel[] }[] = [];
  let already = 0;
  let optedOut = 0;
  for (const [userId, p] of people_) {
    const c = consent.get(userId) ?? {};
    // The confirmation goes by email, so an email opt-out blocks whatever channels are asked
    // (a consent request is itself marketing email under PECR); so does any asked-channel or CRM opt-out.
    if (p.blocker || c.email === "opt_out" || channels.some((ch) => c[ch] === "opt_out")) {
      optedOut++;
      continue;
    }
    const ask = channels.filter((ch) => c[ch] !== "opt_in");
    if (ask.length === 0 || pending.has(userId)) {
      already++;
      continue;
    }
    invite.push({ userId, channels: ask });
  }
  return { invite, already, optedOut };
}

/**
 * `POST /marketing/imports` — import a contact list as declared consent and queue a double
 * opt-in email for each new person. Counts only come back (and are kept); nobody is named.
 */
export const importContacts = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/marketing/imports",
    // The body is a CSV of email addresses: no payload in traces.
    sensitive: true,
  },
  async (req: ImportInputWire): Promise<ContactImportWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.manage", null);
      const channels = [...new Set(req.channels)].filter(
        (c): c is MarketingChannel =>
          c === "email" || c === "push" || c === "in_app" || c === "sms",
      );
      if (channels.length === 0 || channels.length !== new Set(req.channels).size)
        throw coded.invalidArgument(
          "marketing_pick_at_least_one_channel_email_push",
          "Pick at least one channel: email, push, in-app or SMS",
        );
      const evidence = req.evidence.trim();
      if (evidence.length < 5 || evidence.length > 200)
        throw coded.invalidArgument(
          "marketing_import_evidence_5_to_200_characters",
          "Say where these people agreed (5 to 200 characters, no personal details)",
        );
      if (req.csv.length > MAX_CSV_CHARS)
        throw coded.invalidArgument("marketing_import_file_too_large", "The file is too large");
      const parsed = parseContactCsv(req.csv);
      if (parsed.rows === 0)
        throw coded.invalidArgument("marketing_import_file_has_no_rows", "The file has no rows");
      if (parsed.rows > CONTACT_IMPORT_MAX_ROWS)
        throw coded.invalidArgument(
          "marketing_import_too_many_rows",
          `Import at most ${CONTACT_IMPORT_MAX_ROWS} rows at a time — split the file`,
        );
      await hit(sendLimits, IMPORT_LIMIT, a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          op: "importContacts",
          actor: idempotencyActor(a),
          key: req.idempotencyKey,
        },
        async () => {
          const members = await matchMembers(parsed.emails, a);
          const recipients = await recipientsAmong([...members], a);
          return inTenant(a, async (em) => {
            const settings = await readSettings(em);
            const ids = [...recipients.keys()];
            const consent = await effectiveFor(em, ids);
            const open = await em.execute<{ user_id: string }[]>(
              `SELECT DISTINCT user_id::text AS user_id FROM consent_confirmations
                WHERE tenant_id = ?::uuid AND user_id = ANY(?::uuid[])
                  AND (status = 'pending' OR (status = 'sent' AND expires_at > now()))`,
              [tid(em), `{${ids.map((u) => fromPublicId("user", u)).join(",")}}`],
            );
            const plan = planImport(
              recipients,
              consent,
              new Set(open.map((r) => toPublicId("user", r.user_id))),
              channels,
            );
            const id = newPublicId("contactImport");
            const importUuid = fromPublicId("contactImport", id);
            await appendConsent(
              em,
              a.tenantID,
              a,
              plan.invite.flatMap((p) =>
                p.channels.map((channel) => ({
                  userId: p.userId,
                  channel,
                  value: "pending_double_opt_in" as const,
                  source: "import_declared" as const,
                  textVersion: settings.consentTextVersion,
                  evidence: `import ${id}: ${evidence}`.slice(0, 200),
                })),
              ),
            );
            for (const p of plan.invite)
              await em.execute(
                `INSERT INTO consent_confirmations (tenant_id, import_id, user_id, channels, status, created_at)
                 VALUES (?::uuid, ?, ?, ?::text[], 'pending', now())
                 ON CONFLICT DO NOTHING`,
                [tid(em), importUuid, fromPublicId("user", p.userId), `{${p.channels.join(",")}}`],
              );
            const counts = {
              rows: parsed.rows,
              invalid: parsed.invalid,
              unmatched: parsed.emails.length - members.size,
              notEligible: members.size - recipients.size,
              already: plan.already,
              optedOut: plan.optedOut,
              invited: plan.invite.length,
            };
            await em.execute(
              `INSERT INTO contact_imports (id, tenant_id, channels, evidence, text_version, total_rows,
                                            invalid, unmatched, not_eligible, already, opted_out,
                                            invited, created_by, created_at)
               VALUES (?, ?::uuid, ?::text[], ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, now())`,
              [
                importUuid,
                tid(em),
                `{${channels.join(",")}}`,
                evidence,
                settings.consentTextVersion,
                counts.rows,
                counts.invalid,
                counts.unmatched,
                counts.notEligible,
                counts.already,
                counts.optedOut,
                counts.invited,
                fromPublicId("user", a.userID),
              ],
            );
            await recordAudit(a, a.tenantID, {
              action: "marketing_import.created",
              scopePath: rootOf(a),
              target: { type: "contact_import", id, label: "Contact import" },
              changes: [
                { field: "channels", after: channels, class: "public" },
                ...Object.entries(counts).map(([field, after]) => ({
                  field,
                  after,
                  class: "public" as const,
                })),
              ],
              idempotencyKey: req.idempotencyKey,
            });
            const [view] = (await listImports(em, 50)).filter((x) => x.id === id);
            return view!;
          });
        },
      );
    }),
);

// --- confirmation emails (dispatcher) ------------------------------------------------------------

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

const CHANNEL_WORDS: Record<MarketingLocale, Record<MarketingChannel, string>> = {
  en: { email: "email", push: "app notifications", in_app: "in-app messages", sms: "SMS" },
  ar: {
    email: "البريد الإلكتروني",
    push: "إشعارات التطبيق",
    in_app: "رسائل التطبيق",
    sms: "الرسائل النصية",
  },
  ru: {
    email: "электронная почта",
    push: "уведомления приложения",
    in_app: "сообщения в приложении",
    sms: "SMS",
  },
};

/** The confirmation email in the person's language (exported for tests). */
export function confirmationEmail(
  locale: MarketingLocale,
  academy: string,
  channels: readonly MarketingChannel[],
  consentText: string,
  url: string,
  days: number,
): { subject: string; text: string; html: string } {
  const list = channels.map((c) => CHANNEL_WORDS[locale][c]).join(", ");
  const t =
    locale === "ar"
      ? {
          subject: `أكّد رغبتك في تلقي أخبار ${academy}`,
          intro: `أضافتك ${academy} إلى قائمة من وافقوا على تلقي الأخبار والعروض (${list}). لن نرسل إليك أي رسالة تسويقية قبل أن تؤكد.`,
          button: "نعم، أرسلوا لي الأخبار",
          ignore: `إذا لم توافق، تجاهل هذه الرسالة. ينتهي الرابط بعد ${days} يومًا.`,
        }
      : locale === "ru"
        ? {
            subject: `Подтвердите подписку на новости ${academy}`,
            intro: `${academy} добавила вас в список согласившихся получать новости и предложения (${list}). Мы ничего не отправим, пока вы не подтвердите.`,
            button: "Да, присылайте новости",
            ignore: `Если вы не давали согласия, просто проигнорируйте это письмо. Ссылка действует ${days} дн.`,
          }
        : {
            subject: `Confirm you'd like news from ${academy}`,
            intro: `${academy} added you to the list of people who agreed to hear about news and offers (${list}). Nothing promotional is sent until you confirm.`,
            button: "Yes, send me news",
            ignore: `If you didn't agree, ignore this email. The link works for ${days} days.`,
          };
  const dir = locale === "ar" ? "rtl" : "ltr";
  return {
    subject: t.subject,
    text: `${t.intro}\n\n${consentText}\n\n${t.button}: ${url}\n\n${t.ignore}`,
    html: `<div dir="${dir}" style="font-family:system-ui,sans-serif;max-width:32rem"><p>${esc(t.intro)}</p><p style="color:#57606a">${esc(consentText)}</p><p><a href="${esc(url)}" style="display:inline-block;padding:.6rem 1.2rem;border-radius:.5rem;background:#1f6feb;color:#fff;text-decoration:none">${esc(t.button)}</a></p><p style="color:#57606a">${esc(t.ignore)}</p></div>`,
  };
}

/**
 * Email pending confirmations (≤ CONFIRM_PER_TICK per academy per run). The address is read
 * from identity now and never stored; someone who stopped being a Recipient (e.g. no longer a
 * member) is marked `failed` and not emailed.
 */
export async function sendConfirmations(tenantId: string, now = new Date()): Promise<number> {
  const orm = await getOrm();
  const auth = authAs({ tenantID: tenantId, name: "Marketing" });
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const due = await em.execute<{ import_id: string; user_id: string; channels: string[] }[]>(
      `SELECT import_id::text AS import_id, user_id::text AS user_id, channels
         FROM consent_confirmations WHERE tenant_id = ?::uuid AND status = 'pending'
        ORDER BY created_at LIMIT ${CONFIRM_PER_TICK}`,
      [tid(em)],
    );
    if (due.length === 0) return 0;
    const userIds = [...new Set(due.map((d) => toPublicId("user", d.user_id)))];
    const recipients = await recipientsAmong(userIds, auth);
    // Re-read the ledger at send time: an opt-out made after the import still wins.
    const consent = await effectiveFor(em, userIds);
    const contacts = new Map(
      (await identity.contacts({ userIds }, { authData: auth })).contacts.map((c) => [c.userId, c]),
    );
    const settings = await readSettings(em);
    const academy = await academyName(tenantId);
    const expires = new Date(now.getTime() + settings.importConfirmDays * 86_400_000);
    let sent = 0;
    for (const d of due) {
      const userId = toPublicId("user", d.user_id);
      const r = recipients.get(userId);
      const contact = contacts.get(userId);
      const key = [tid(em), d.import_id, d.user_id];
      const c = consent.get(userId);
      const optedOut =
        c?.email === "opt_out" ||
        d.channels.some((ch) => c?.[ch as MarketingChannel] === "opt_out");
      if (!r || r.blocker || !contact || optedOut) {
        await em.execute(
          `UPDATE consent_confirmations SET status = 'failed'
            WHERE tenant_id = ?::uuid AND import_id = ? AND user_id = ?`,
          key,
        );
        continue;
      }
      const lang = r.language ?? contact.locale;
      const locale: MarketingLocale = lang === "ar" ? "ar" : lang === "ru" ? "ru" : "en";
      const token = `${tenantId}.${randomToken(24)}`;
      // The hash exists before the email does: a fast click must find it.
      await em.execute(
        `UPDATE consent_confirmations SET status = 'sent', token_hash = ?, text_version = ?,
                expires_at = ?, sent_at = ?
          WHERE tenant_id = ?::uuid AND import_id = ? AND user_id = ? AND status = 'pending'`,
        [
          sha256Hex(token),
          settings.consentTextVersion,
          expires.toISOString(),
          now.toISOString(),
          ...key,
        ],
      );
      const mail = confirmationEmail(
        locale,
        academy,
        d.channels as MarketingChannel[],
        locale === "ar" ? settings.consentText.ar : settings.consentText.en,
        `${envConfig().apiBaseUrl}/marketing/confirm/${encodeURIComponent(token)}`,
        settings.importConfirmDays,
      );
      try {
        const out = await notifications.sendTransactionalEmail({
          to: contact.email,
          ...mail,
          idempotencyKey: `mkt-confirm:${d.import_id}:${d.user_id}`,
          ...(settings.emailReplyTo ? { replyTo: settings.emailReplyTo } : {}),
        });
        if (out.status === "failed" || out.status === "bounced")
          await em.execute(
            `UPDATE consent_confirmations SET status = 'failed'
              WHERE tenant_id = ?::uuid AND import_id = ? AND user_id = ?`,
            key,
          );
        else sent++;
      } catch (e) {
        // Back to pending: the next run tries again (the provider dedupes on the key).
        warn("marketing confirmation email failed", {
          error: e instanceof Error ? e.message : "error",
        });
        await em.execute(
          `UPDATE consent_confirmations SET status = 'pending', token_hash = NULL
            WHERE tenant_id = ?::uuid AND import_id = ? AND user_id = ?`,
          key,
        );
      }
    }
    return sent;
  });
}

// --- the confirmation link (public) ---------------------------------------------------------------

export type ConfirmOutcome = "confirmed" | "expired" | "unknown";

/**
 * Record the opt-in for the token's person (idempotent). Channels they opted out of after the
 * import are left alone (a newer opt-out wins); a person who is no longer a Recipient (a minor,
 * not a member) gets nothing. Exported for tests.
 */
export async function confirmByToken(token: string, now = new Date()): Promise<ConfirmOutcome> {
  const dot = token.indexOf(".");
  const tenantId = dot > 0 ? token.slice(0, dot) : "";
  try {
    fromPublicId("tenant", tenantId);
  } catch {
    return "unknown";
  }
  const auth = authAs({ tenantID: tenantId, name: "Marketing" });
  const orm = await getOrm();
  const out = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [c] = await em.execute<
      {
        import_id: string;
        user_id: string;
        channels: string[];
        status: string;
        text_version: string | null;
        expires_at: Date | null;
        created_at: Date;
      }[]
    >(
      `SELECT import_id::text AS import_id, user_id::text AS user_id, channels, status, text_version,
              expires_at, created_at
         FROM consent_confirmations WHERE tenant_id = ?::uuid AND token_hash = ? LIMIT 1`,
      [tid(em), sha256Hex(token)],
    );
    if (!c) return { outcome: "unknown" as const, audit: null };
    if (c.status === "confirmed") return { outcome: "confirmed" as const, audit: null };
    if (c.status !== "sent") return { outcome: "unknown" as const, audit: null };
    if (!c.expires_at || new Date(c.expires_at).getTime() < now.getTime())
      return { outcome: "expired" as const, audit: null };
    const userId = toPublicId("user", c.user_id);
    const still = await recipientsAmong([userId], auth);
    const r = still.get(userId);
    if (!r || r.blocker) return { outcome: "unknown" as const, audit: null };
    const ledger = (await ledgerOf(em, [userId])).get(userId) ?? [];
    const since = new Date(c.created_at).toISOString();
    const channels = (c.channels as MarketingChannel[]).filter(
      (ch) => !ledger.some((x) => x.channel === ch && x.value === "opt_out" && x.at >= since),
    );
    // Claim the row first: of two simultaneous clicks only one appends the opt-in.
    const claimed = await em.execute<{ user_id: string }[]>(
      `UPDATE consent_confirmations SET status = 'confirmed', confirmed_at = ?
        WHERE tenant_id = ?::uuid AND import_id = ? AND user_id = ? AND status = 'sent'
        RETURNING user_id::text AS user_id`,
      [now.toISOString(), tid(em), c.import_id, c.user_id],
    );
    if (claimed.length === 0) return { outcome: "confirmed" as const, audit: null };
    const importId = toPublicId("contactImport", c.import_id);
    const recs = await appendConsent(
      em,
      tenantId,
      null,
      channels.map((channel) => ({
        userId,
        channel,
        value: "opt_in" as const,
        source: "link" as const,
        textVersion: c.text_version,
        evidence: `double opt-in confirmed · import ${importId}`,
      })),
      now,
    );

    return {
      outcome: "confirmed" as const,
      audit: recs[0] ? { id: recs[0].id, channels, root: await rootPathOf(em) } : null,
    };
  });
  if (out.audit)
    await recordSystemAudit(
      tenantId,
      {
        action: "marketing_consent.recorded",
        target: { type: "marketing_consent", id: out.audit.id, label: "Double opt-in confirmed" },
        changes: [
          { field: "value", after: "opt_in", class: "public" },
          { field: "source", after: "link", class: "public" },
          { field: "channels", after: out.audit.channels, class: "public" },
        ],
      },
      out.audit.root,
    );
  return out.outcome;
}

const page = (title: string, body: string, form: string | null) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#1f2328;background:#fff}
@media (prefers-color-scheme:dark){body{color:#e6edf3;background:#0d1117}}
button{font:inherit;padding:.6rem 1.2rem;border-radius:.5rem;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer}</style>
</head><body><h1>${title}</h1><p>${body}</p>${form ?? ""}</body></html>`;

/**
 * `GET|POST /marketing/confirm/:token` — PUBLIC (the link in the double opt-in email). GET only
 * shows a confirm button (link scanners must not opt anyone in); POST records the opt-in. The
 * token is random, stored hashed, and nothing about the person is shown. Rate-limited per IP.
 */
export const confirmMarketingConsent = api.raw(
  { expose: true, auth: false, method: "*", path: "/marketing/confirm/:token" },
  async (req, resp) => {
    const token = decodeURIComponent((req.url ?? "").split("?")[0]!.split("/").pop() ?? "");
    resp.setHeader("cache-control", "no-store");
    resp.setHeader("content-type", "text/html; charset=utf-8");
    try {
      await hitIp(sendLimits, CONFIRM_LIMIT);
    } catch (e) {
      resp.statusCode = 429;
      resp.setHeader("Retry-After", String(retryAfterOf(e) ?? 60));
      resp.end(page("Try again later", "Too many requests from this network.", null));
      return;
    }
    if (req.method === "GET") {
      resp.statusCode = 200;
      resp.end(
        page(
          "Confirm / تأكيد",
          "Get news and offers from this academy? You can unsubscribe at any time. — هل تريد تلقي الأخبار والعروض من هذه الأكاديمية؟ يمكنك إلغاء الاشتراك في أي وقت.",
          `<form method="post"><button type="submit">Yes, confirm · نعم، أؤكد</button></form>`,
        ),
      );
      return;
    }
    if (req.method !== "POST") {
      resp.statusCode = 405;
      resp.end();
      return;
    }
    let outcome: ConfirmOutcome = "unknown";
    try {
      outcome = await confirmByToken(token);
    } catch (e) {
      error("consent confirmation failed", { error: e instanceof Error ? e.message : "unknown" });
      resp.statusCode = 500;
      resp.end(page("Something went wrong", "Please try the link again in a minute.", null));
      return;
    }
    resp.statusCode = outcome === "confirmed" ? 200 : outcome === "expired" ? 410 : 404;
    resp.end(
      outcome === "confirmed"
        ? page(
            "Thank you / شكرًا",
            "You're subscribed. Every message has a way to unsubscribe. — تم الاشتراك. كل رسالة تتضمن طريقة لإلغاء الاشتراك.",
            null,
          )
        : outcome === "expired"
          ? page(
              "Link expired / انتهت صلاحية الرابط",
              "Ask the academy to send a new one. — اطلب من الأكاديمية رابطًا جديدًا.",
              null,
            )
          : page("Link not recognised", "This confirmation link is not valid.", null),
    );
  },
);
