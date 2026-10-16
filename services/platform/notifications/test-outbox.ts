import { randomUUID } from "node:crypto";

import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";

import { assertFakesAllowed, fakeProvidersSelected, fakesAllowed } from "../../lib/fakes";
import { getOrm } from "./orm";

/*
 * The recorded inbox of a PR preview (docs/plans/provider-fakes.md): every message a `fake`
 * provider "sends" lands here — email, SMS, WhatsApp, push — so a Playwright run can read "the SMS
 * the guardian got" and type the code from it. Per academy (RLS ENABLE + FORCE like every
 * tenant table); mail sent before any academy exists (sign-in codes, magic links) is filed under
 * the nil tenant. Written and read only where fakes may run (`encore test`, previews): the
 * functions refuse elsewhere, and the endpoints (test-inbox.ts) answer not_found.
 * Fake data only; capped per academy so a long-lived preview doesn't grow without bound.
 */

export type OutboxChannel = "email" | "sms" | "whatsapp" | "push";
export const OUTBOX_CHANNELS: readonly OutboxChannel[] = ["email", "sms", "whatsapp", "push"];

const NIL_UUID = "00000000-0000-0000-0000-000000000000";
/** The public id of the nil tenant: the inbox bucket of mail that has no academy yet. */
export const PLATFORM_TENANT = toPublicId("tenant", NIL_UUID);

/** Newest rows kept per academy. */
export const OUTBOX_CAP = 500;
const BODY_MAX = 20_000;

/** Every academy this service has seen (`known_tenants`, ids only) — the cross-academy read of the inbox. */
async function forEachTenantId(fn: (tenantId: string) => Promise<void>): Promise<void> {
  const rows = await (
    await getOrm()
  ).em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>(`SELECT tenant_id::text AS tenant_id FROM known_tenants`);
  for (const r of rows) await fn(toPublicId("tenant", r.tenant_id));
}

export interface OutboxMessage {
  /** Public tenant id; null = no academy yet (filed under the nil tenant). */
  tenantId: string | null;
  channel: OutboxChannel;
  /** Which fake took it (`resend`, `twilio`, `unifonic`, `whatsapp_cloud`, `expo`, `seed`). */
  provider: string;
  to: string;
  subject?: string | null;
  body: string;
  /** Ids and flags only. */
  metadata?: Record<string, string | number | boolean | null>;
}

export interface OutboxRecord {
  id: string;
  /** Public tenant id, or `null` for the nil tenant. */
  tenantId: string | null;
  channel: OutboxChannel;
  provider: string;
  to: string;
  subject: string | null;
  body: string;
  metadata: Record<string, string | number | boolean | null>;
  recordedAt: string;
}

interface Row {
  id: string;
  tenant_id: string;
  channel: OutboxChannel;
  provider: string;
  recipient: string;
  subject: string | null;
  body: string;
  metadata: Record<string, string | number | boolean | null>;
  recorded_at: Date;
}

/** Store one message. @throws FakesRefusedError outside `encore test` / previews. */
export async function recordOutbox(m: OutboxMessage): Promise<void> {
  assertFakesAllowed("the recorded inbox");
  const tenantID = m.tenantId ?? PLATFORM_TENANT;
  const uuid = fromPublicId("tenant", tenantID);
  await withTenant(await getOrm(), { tenantID }, async (em) => {
    await em.execute(
      `INSERT INTO test_outbox (id, tenant_id, channel, provider, recipient, subject, body, metadata, recorded_at)
       VALUES (?, ?::uuid, ?, ?, ?, ?, ?, ?::jsonb, now())`,
      [
        randomUUID(),
        uuid,
        m.channel,
        m.provider,
        m.to.slice(0, 320),
        m.subject?.slice(0, 500) ?? null,
        m.body.slice(0, BODY_MAX),
        JSON.stringify(m.metadata ?? {}),
      ],
    );
    await em.execute(
      `DELETE FROM test_outbox
        WHERE tenant_id = ?::uuid
          AND id IN (SELECT id FROM test_outbox WHERE tenant_id = ?::uuid
                      ORDER BY recorded_at DESC, id DESC OFFSET ?)`,
      [uuid, uuid, OUTBOX_CAP],
    );
  });
}

/**
 * `recordOutbox` for a send path: a failure to record never fails the send (the inbox is a
 * convenience), it is logged. Only records where fakes may run; a no-op elsewhere.
 */
export async function recordOutboxQuietly(m: OutboxMessage): Promise<void> {
  if (!fakesAllowed()) return;
  try {
    await recordOutbox(m);
  } catch (e) {
    warn("test inbox: message not recorded", {
      channel: m.channel,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

export interface OutboxFilter {
  /** Public tenant id; omitted = every academy plus the nil tenant. */
  tenantId?: string | null;
  channel?: OutboxChannel;
  /** Exact recipient. */
  to?: string;
  limit?: number;
}

const wire = (r: Row): OutboxRecord => {
  const tenantId = toPublicId("tenant", r.tenant_id);
  return {
    id: r.id,
    tenantId: tenantId === PLATFORM_TENANT ? null : tenantId,
    channel: r.channel,
    provider: r.provider,
    to: r.recipient,
    subject: r.subject,
    body: r.body,
    metadata: r.metadata ?? {},
    recordedAt: new Date(r.recorded_at).toISOString(),
  };
};

/** Newest first. Each academy is read inside its own `withTenant` (RLS applies). */
export async function listOutbox(f: OutboxFilter = {}): Promise<OutboxRecord[]> {
  assertFakesAllowed("the recorded inbox");
  const limit = Math.min(Math.max(f.limit ?? 50, 1), OUTBOX_CAP);
  const orm = await getOrm();
  const out: OutboxRecord[] = [];
  const read = (tenantID: string) =>
    withTenant(orm, { tenantID }, async (em) => {
      const rows = await em.execute<Row[]>(
        `SELECT id::text AS id, tenant_id::text AS tenant_id, channel, provider, recipient, subject,
                body, metadata, recorded_at
           FROM test_outbox
          WHERE (?::text IS NULL OR channel = ?)
            AND (?::text IS NULL OR recipient = ?)
          ORDER BY recorded_at DESC, id DESC LIMIT ?`,
        [f.channel ?? null, f.channel ?? null, f.to ?? null, f.to ?? null, limit],
      );
      out.push(...rows.map(wire));
    });
  if (f.tenantId) await read(f.tenantId);
  else {
    await read(PLATFORM_TENANT);
    await forEachTenantId(read);
  }
  return out
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt) || b.id.localeCompare(a.id))
    .slice(0, limit);
}

/** Delete recorded messages: one academy's, or everything (every academy plus the nil tenant). */
export async function clearOutbox(tenantId?: string | null): Promise<number> {
  assertFakesAllowed("the recorded inbox");
  const orm = await getOrm();
  let n = 0;
  const clear = (tenantID: string) =>
    withTenant(orm, { tenantID }, async (em) => {
      const rows = await em.execute<{ id: string }[]>(
        `DELETE FROM test_outbox WHERE tenant_id = ?::uuid RETURNING id`,
        [fromPublicId("tenant", tenantID)],
      );
      n += rows.length;
    });
  if (tenantId) await clear(tenantId);
  else {
    await clear(PLATFORM_TENANT);
    await forEachTenantId(clear);
  }
  return n;
}

/**
 * The demo world's one row in this table per academy (provider `seed`): the demo-world coverage
 * check requires every tenant-owned table to hold rows, and the inbox exists in every environment
 * even though only `encore test` and previews ever fill it. Idempotent; not guarded by
 * `fakesAllowed` because the demo world also loads in dev and staging. Fixed text, no person.
 */
export async function ensureSeedMarker(tenantId: string): Promise<void> {
  const uuid = fromPublicId("tenant", tenantId);
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO test_outbox (id, tenant_id, channel, provider, recipient, subject, body, metadata, recorded_at)
       SELECT ?, ?::uuid, 'email', 'seed', 'inbox@preview.invalid', 'Recorded inbox ready',
              'In a pull-request preview, every email, SMS, WhatsApp and push message the fake providers send is listed here. This row marks the seeded demo academy.',
              '{}'::jsonb, now()
        WHERE NOT EXISTS (SELECT 1 FROM test_outbox WHERE tenant_id = ?::uuid AND provider = 'seed')`,
      [randomUUID(), uuid, uuid],
    ),
  );
}

/**
 * A PR preview's seeded academy sends SMS through the managed `fake` Twilio account, already
 * verified, so "the SMS the guardian got" shows up in the inbox without a setup step. Only where
 * the preview's `fake` providers are selected; never overwrites an academy's own configuration.
 */
export async function seedPreviewSmsConfig(tenantId: string): Promise<boolean> {
  if (!fakeProvidersSelected()) return false;
  const uuid = fromPublicId("tenant", tenantId);
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<{ tenant_id: string }[]>(
      `INSERT INTO provider_configs (tenant_id, channel, provider, account_model, sender, status,
                                     paused_reason, verified_at, version, updated_by, updated_at)
       VALUES (?::uuid, 'sms', 'twilio', 'managed', 'ACADEMY', 'verified', NULL, now(), 1, NULL, now())
       ON CONFLICT (tenant_id, channel) DO NOTHING RETURNING tenant_id::text AS tenant_id`,
      [uuid],
    );
    return rows.length > 0;
  });
}
