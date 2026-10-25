import { appMeta } from "encore.dev";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { warn } from "encore.dev/log";

import { hitIp, type RateLimitRule } from "../../lib/rate-limit";
import { readAppSecret } from "../../lib/secrets";
import { opsKeyMatches } from "../../lib/seed/ops-key";
import { seedAllowed, type SeedEnvironment } from "../../lib/seed/policy";
import { opsCounters } from "./cache";
import type { EmailInput } from "./channels";
import { getOrm } from "./orm";

/*
 * Staging QA outbox (owner decision 2026-10-25, FINDINGS O-3 / CON-055): every transactional
 * email to a QA test address is copied into `qa_outbox` so QA scripts can open verification,
 * invite, reset and notification links without a real inbox.
 *
 *   QA addresses   `*@qa.academorix.test` (never deliverable: stored only, not handed to Resend)
 *                  and Resend's test inboxes `*@resend.dev` (stored AND sent as usual).
 *   Where          only where the demo seed is allowed (local, dev, preview, staging) — never in
 *                  production, in code (`seedAllowed`).
 *   GET /ops/outbox?email=…&limit=…  the latest emails to one QA address, newest first. Guarded
 *                  like `/ops/seed-demo`: the seed policy, a per-IP limit, then `X-Seed-Key`
 *                  (constant time); every refusal answers not_found. Rows older than 7 days go.
 *
 * The rows hold sign-in links (credentials for test accounts): nothing here logs a body or a link.
 * Read it with `tools/scripts/qa-outbox.sh <env> <email>`.
 */

const seedKeySecret = secret("SeedKey");

const QA_DOMAIN = "qa.academorix.test";
const RETENTION_DAYS = 7;
const OUTBOX_RULE: RateLimitRule = { bucket: "ops-outbox-ip", max: 120, windowMs: 15 * 60_000 };

const domainOf = (email: string) => email.trim().toLowerCase().split("@").pop() ?? "";

/** A QA test address: `*@qa.academorix.test` or Resend's `*@resend.dev` test inboxes. */
export function isQaAddress(email: string): boolean {
  const d = domainOf(email);
  return d === QA_DOMAIN || d === "resend.dev";
}

/** Never deliverable: stored in the outbox only, never handed to the provider. */
export const isStoreOnlyAddress = (email: string): boolean => domainOf(email) === QA_DOMAIN;

/** The outbox exists exactly where the demo seed may run — never production. */
export const outboxAllowed = (env: SeedEnvironment = appMeta().environment): boolean =>
  seedAllowed(env, "demo");

/** Every `href` of an HTML body, entities decoded, in order, without duplicates. */
export function linksOf(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const url = m[1]!.replace(/&amp;/g, "&").trim();
    if (/^https?:\/\//i.test(url) && !out.includes(url)) out.push(url);
  }
  return out;
}

/** Copy one email into the outbox when it goes to a QA address here. Never throws. */
export async function recordQaEmail(input: EmailInput): Promise<void> {
  if (!isQaAddress(input.to) || !outboxAllowed()) return;
  try {
    const conn = (await getOrm()).em.fork().getConnection();
    await conn.execute(
      `INSERT INTO qa_outbox (recipient, subject, body_text, links) VALUES (?, ?, ?, ?::jsonb)`,
      [
        input.to.trim().toLowerCase(),
        input.subject,
        input.text,
        JSON.stringify(linksOf(input.html)),
      ],
    );
    await conn.execute(
      `DELETE FROM qa_outbox WHERE sent_at < now() - interval '${RETENTION_DAYS} days'`,
    );
  } catch (e) {
    warn("qa outbox: not stored", { error: e instanceof Error ? e.message : String(e) });
  }
}

interface OutboxRequest {
  email: Query<"email">;
  limit?: Query<"limit">;
  seedKey?: Header<"X-Seed-Key">;
}

export interface QaOutboxEmail {
  to: string;
  subject: string;
  text: string;
  links: string[];
  sentAt: string;
}

export const qaOutbox = api(
  { expose: true, auth: false, method: "GET", path: "/ops/outbox", sensitive: true },
  async (req: OutboxRequest): Promise<{ emails: QaOutboxEmail[] }> => {
    if (!outboxAllowed()) throw APIError.notFound("not found");
    await hitIp(opsCounters, OUTBOX_RULE);
    if (!opsKeyMatches(req.seedKey, readAppSecret(seedKeySecret)))
      throw APIError.notFound("not found");
    const email = (req.email ?? "").trim().toLowerCase();
    if (!isQaAddress(email))
      throw APIError.invalidArgument("only @qa.academorix.test and @resend.dev addresses");
    const limit = Math.min(Math.max(Number(req.limit) || 1, 1), 20);
    const conn = (await getOrm()).em.fork().getConnection();
    const rows = await conn.execute<
      { recipient: string; subject: string; body_text: string; links: string[]; sent_at: Date }[]
    >(
      `SELECT recipient, subject, body_text, links, sent_at FROM qa_outbox
        WHERE recipient = ? ORDER BY sent_at DESC, id DESC LIMIT ?`,
      [email, limit],
    );
    return {
      emails: rows.map((r) => ({
        to: r.recipient,
        subject: r.subject,
        text: r.body_text,
        links: r.links,
        sentAt: new Date(r.sent_at).toISOString(),
      })),
    };
  },
);
