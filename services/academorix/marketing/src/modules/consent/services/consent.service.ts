import {
  effectiveConsent,
  MARKETING_CHANNELS,
  type ConsentRecordLike,
  type ConsentSource,
  type ConsentValue,
  type EffectiveConsentValue,
  type MarketingChannel,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, pgArrayLiteral } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { notifications } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs } from "#lib/synthetic-auth";
import { marketingConsentChanged } from "../../../infra/topics";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The Consent Ledger (6.1, 6.3, 6.7): append-only records (a database trigger refuses UPDATE
 * and DELETE), latest record per (person, channel) wins, opt-out wins a tie. Every append is
 * mirrored to notifications' second consent layer in the same flow (so a send can't race it)
 * and published as `marketing-consent-changed`.
 */

export interface ConsentRecord extends ConsentRecordLike {
  id: string;
  userId: string;
  channel: MarketingChannel;
  textVersion: string | null;
  actorUserId: string | null;
  evidence: string | null;
}

interface Row {
  id: string;
  user_id: string;
  channel: string;
  value: ConsentValue;
  source: ConsentSource;
  text_version: string | null;
  actor_user_id: string | null;
  evidence: string | null;
  at: Date;
}

const toRecord = (r: Row): ConsentRecord => ({
  id: toPublicId("marketingConsent", r.id),
  userId: toPublicId("user", r.user_id),
  channel: r.channel as MarketingChannel,
  value: r.value,
  source: r.source,
  textVersion: r.text_version,
  actorUserId: r.actor_user_id ? toPublicId("user", r.actor_user_id) : null,
  evidence: r.evidence,
  at: new Date(r.at).toISOString(),
});

/** A Postgres uuid[] literal of these public user ids. */
const uuids = (ids: readonly string[]) => pgArrayLiteral(ids.map((u) => fromPublicId("user", u)));

/** Every record of these users, oldest first (inside `withTenant`). */
export async function ledgerOf(
  em: EntityManager,
  userIds: readonly string[],
): Promise<Map<string, ConsentRecord[]>> {
  const out = new Map<string, ConsentRecord[]>();
  if (userIds.length === 0) return out;
  const rows = await em.execute<Row[]>(
    `SELECT id::text AS id, user_id::text AS user_id, channel, value, source, text_version,
            actor_user_id::text AS actor_user_id, evidence, at
       FROM consent_records WHERE tenant_id = ?::uuid AND user_id = ANY(?::uuid[])
      ORDER BY at ASC, id ASC`,
    [tid(em), uuids(userIds)],
  );
  for (const r of rows) {
    const rec = toRecord(r);
    const list = out.get(rec.userId) ?? [];
    list.push(rec);
    out.set(rec.userId, list);
  }
  return out;
}

/** Effective consent per user per channel. */
export async function effectiveFor(
  em: EntityManager,
  userIds: readonly string[],
): Promise<Map<string, Record<MarketingChannel, EffectiveConsentValue>>> {
  const ledger = await ledgerOf(em, userIds);
  const out = new Map<string, Record<MarketingChannel, EffectiveConsentValue>>();
  for (const u of userIds) {
    const recs = ledger.get(u) ?? [];
    out.set(
      u,
      Object.fromEntries(MARKETING_CHANNELS.map((c) => [c, effectiveConsent(recs, c)])) as Record<
        MarketingChannel,
        EffectiveConsentValue
      >,
    );
  }
  return out;
}

export interface ConsentAppend {
  userId: string;
  channel: MarketingChannel;
  value: ConsentValue;
  source: ConsentSource;
  textVersion: string | null;
  evidence?: string | null;
}

/**
 * Append records (inside `withTenant`), then mirror them to notifications and publish. The
 * mirror runs with the caller's auth (the tenant comes from it). A failed mirror is logged:
 * for an opt-out it changes nothing (marketing excludes the person itself, first layer), for
 * an opt-in the person simply isn't reachable until the next sync (fail closed).
 */
export async function appendConsent(
  em: EntityManager,
  tenantId: string,
  actor: Pick<AuthData, "userID"> | null,
  records: readonly ConsentAppend[],
  at = new Date(),
): Promise<ConsentRecord[]> {
  const out: ConsentRecord[] = [];
  for (const r of records) {
    const id = newPublicId("marketingConsent");
    await em.execute(
      `INSERT INTO consent_records (id, tenant_id, user_id, channel, value, source, text_version, actor_user_id, evidence, at)
       VALUES (?, ?::uuid, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        fromPublicId("marketingConsent", id),
        tid(em),
        fromPublicId("user", r.userId),
        r.channel,
        r.value,
        r.source,
        r.textVersion,
        actor ? fromPublicId("user", actor.userID) : null,
        r.evidence ?? null,
        at.toISOString(),
      ],
    );
    out.push({
      id,
      userId: r.userId,
      channel: r.channel,
      value: r.value,
      source: r.source,
      textVersion: r.textVersion,
      actorUserId: actor?.userID ?? null,
      evidence: r.evidence ?? null,
      at: at.toISOString(),
    });
  }
  await mirror(tenantId, em, out);
  return out;
}

/** Sync the effective values of the touched (user, channel) pairs to notifications. */
async function mirror(tenantId: string, em: EntityManager, recs: readonly ConsentRecord[]) {
  if (recs.length === 0) return;
  const users = [...new Set(recs.map((r) => r.userId))];
  const eff = await effectiveFor(em, users);
  const records = recs.map((r) => ({
    userId: r.userId,
    channel: r.channel,
    value: eff.get(r.userId)?.[r.channel] ?? "none",
    at: r.at,
  }));
  try {
    await notifications.syncMarketingConsent(
      { records },
      { authData: authAs({ tenantID: tenantId, name: "Marketing" }) },
    );
  } catch (e) {
    warn("marketing consent mirror failed", {
      error: e instanceof Error ? e.message : "error",
    });
  }
  for (const r of recs)
    await marketingConsentChanged
      .publish({
        version: 1,
        tenantId,
        consentId: r.id,
        userId: r.userId,
        channel: r.channel,
        value: r.value,
        source: r.source,
        at: r.at,
      })
      .catch(() => undefined);
}
