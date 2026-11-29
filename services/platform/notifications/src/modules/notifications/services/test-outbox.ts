import {
  fromPublicId,
  toPublicId,
  tryFromPublicId,
  uuidv7,
  withSystem,
  withTenant,
} from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { assertFakesAllowed } from "../../../../../../lib/provider-mode";
import { getOrm } from "../../../database/orm";

/*
 * The recorded inbox of a preview environment (provider-fakes brief §2, row 14.25): every
 * "send" of a fake provider — SMS, WhatsApp, email, push, Twilio Verify codes — lands in
 * `test_outbox` instead of reaching anyone, so a Playwright run reads "the SMS the guardian got"
 * and types the code from it (test-only operator endpoints in support/test-outbox.ts).
 *
 * Per tenant like every other tenant table (RLS ENABLE + FORCE): a send for an academy is stored
 * under that academy and read inside `withTenant`; a send that belongs to no academy (sign-in
 * links, phone codes before an academy is chosen) is a system row (`tenant_id NULL`), visible
 * only inside `withSystem`. Every function here refuses outside `encore test` and previews.
 *
 * Contents are the preview's own fake demo data (fictional addresses and numbers); the table is
 * never written in staging or production.
 */

export type OutboxChannel = "sms" | "whatsapp" | "email" | "push";

export type OutboxMetadata = Record<string, string | number | boolean | null>;

export interface OutboxEntry {
  /** The fake provider that "sent" it: twilio | unifonic | whatsapp_cloud | resend | expo | twilio_verify. */
  provider: string;
  channel: OutboxChannel;
  /** E.164 number, email address, or `push:<hash>` for a device set. */
  recipient: string;
  body: string;
  metadata: OutboxMetadata;
}

export interface OutboxMessage extends OutboxEntry {
  id: string;
  /** The academy (`ten_…`), or null for a message that belongs to no academy. */
  tenantId: string | null;
  createdAt: string;
}

export interface OutboxFilter {
  channel?: OutboxChannel;
  /** Exact recipient (an address is compared lower-cased). */
  recipient?: string;
  /** Newest first; 1–200, default 50. */
  limit?: number;
}

export const OUTBOX_CHANNELS: readonly OutboxChannel[] = ["sms", "whatsapp", "email", "push"];

const MAX_BODY = 20_000;

/** This transaction's own rows: the academy's, or (system run, no tenant set) the no-academy ones. */
const OWN_ROWS = `tenant_id IS NOT DISTINCT FROM NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

/** The academy a send belongs to, from a public tenant id; anything else ⇒ no academy. */
export function outboxTenant(candidate: string | null | undefined): string | null {
  return candidate && tryFromPublicId("tenant", candidate) ? candidate : null;
}

/** Recipients compare case-insensitively for addresses; numbers stay as written. */
export const normalizeRecipient = (r: string) =>
  r.includes("@") ? r.trim().toLowerCase() : r.trim();

/** Runs `fn` as the academy (`withTenant`) or, for a message of no academy, as a system run. */
async function inOutbox<T>(
  tenantId: string | null,
  fn: (em: EntityManager) => Promise<T>,
): Promise<T> {
  const orm = await getOrm();
  return tenantId ? withTenant(orm, { tenantID: tenantId }, fn) : withSystem(orm, fn);
}

/** Store one fake send; returns its id (`evt_…`), which the fake hands back as the provider ref. */
export async function recordOutbox(tenantId: string | null, entry: OutboxEntry): Promise<string> {
  assertFakesAllowed("the recorded inbox");
  const id = uuidv7();
  await inOutbox(tenantId, (em) =>
    em.execute(
      `INSERT INTO test_outbox (id, tenant_id, provider, channel, recipient, body, metadata, created_at)
       VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?::jsonb, now())`,
      [
        id,
        entry.provider.slice(0, 40),
        entry.channel,
        normalizeRecipient(entry.recipient).slice(0, 320),
        entry.body.slice(0, MAX_BODY),
        JSON.stringify(entry.metadata),
      ],
    ),
  );
  return toPublicId("event", id);
}

interface Row {
  id: string;
  tenant_id: string | null;
  provider: string;
  channel: string;
  recipient: string;
  body: string;
  metadata: OutboxMetadata | string;
  created_at: Date | string;
}

/** The academy's (or the no-academy) messages, newest first. */
export async function listOutbox(
  tenantId: string | null,
  filter: OutboxFilter = {},
): Promise<OutboxMessage[]> {
  assertFakesAllowed("the recorded inbox");
  const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 50), 1), 200);
  // RLS already confines the rows; the explicit predicate says the same in the query.
  const where: string[] = [OWN_ROWS];
  const params: (string | number)[] = [];
  if (filter.channel) {
    where.push("channel = ?");
    params.push(filter.channel);
  }
  if (filter.recipient) {
    where.push("recipient = ?");
    params.push(normalizeRecipient(filter.recipient));
  }
  const rows = await inOutbox(tenantId, (em) =>
    em.execute<Row[]>(
      `SELECT id::text AS id, tenant_id::text AS tenant_id, provider, channel, recipient, body,
              metadata, created_at
         FROM test_outbox WHERE ${where.join(" AND ")}
        ORDER BY created_at DESC, id DESC LIMIT ${limit}`,
      params,
    ),
  );
  return rows.map((r) => ({
    id: toPublicId("event", r.id),
    tenantId: r.tenant_id ? toPublicId("tenant", r.tenant_id) : null,
    provider: r.provider,
    channel: r.channel as OutboxChannel,
    recipient: r.recipient,
    body: r.body,
    metadata:
      typeof r.metadata === "string" ? (JSON.parse(r.metadata) as OutboxMetadata) : r.metadata,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** Delete the academy's (or the no-academy) messages; returns how many were removed. */
export async function clearOutbox(tenantId: string | null): Promise<number> {
  assertFakesAllowed("the recorded inbox");
  if (tenantId) fromPublicId("tenant", tenantId);
  const rows = await inOutbox(tenantId, (em) =>
    em.execute<{ id: string }[]>(
      `DELETE FROM test_outbox WHERE ${OWN_ROWS} RETURNING id::text AS id`,
    ),
  );
  return rows.length;
}
