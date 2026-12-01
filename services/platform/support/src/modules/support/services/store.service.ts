import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import {
  AccountGrantRow,
  ImpersonationSessionRow,
  SupportGrantRow,
  type AccountGrantEntity,
  type ImpersonationSessionEntity,
  type SupportGrantEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { effectiveStatus, type GrantScope } from "../functions/policy.function";
import type { SupportGrantWire } from "../functions/wire.function";

/*
 * Data access for grants and sessions. Academy grants are tenant-owned: a caller's reads go
 * through `withTenant(AuthData)`. Exactly two paths read them across academies — the expiry sweep
 * and the Operator Console's open-grants list — and both go through `withPrivileged`, which sets
 * the migration-bypass clause for one transaction. The API request log's 90-day retention sweep
 * (api-key-requests.ts, ACA-949) uses it too, and so do the app requests' team mail retry and
 * 90-day retention sweep (app-requests.ts, ACA-2607); nothing else in the service does.
 */

/** Cross-academy access for the sweep and the operator list only (see header). */
export async function withPrivileged<T>(fn: (em: EntityManager) => Promise<T>): Promise<T> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return fn(em);
  });
}

/** A grant of either scope, normalised. */
export interface AnyGrant {
  scope: GrantScope;
  id: string;
  tenantId: string | null;
  rootPath: string | null;
  grantorUserId: string;
  grantorName: string;
  impersonatedUserId: string;
  impersonatedName: string;
  reason: string;
  special: boolean;
  hours: number;
  status: string;
  createdAt: Date;
  expiresAt: Date;
  endedAt: Date | null;
}

export function fromAcademy(r: SupportGrantEntity): AnyGrant {
  return {
    scope: "academy",
    id: r.id as string,
    tenantId: r.tenantId as string,
    rootPath: r.rootPath,
    grantorUserId: r.grantorUserId as string,
    grantorName: r.grantorName,
    impersonatedUserId: r.impersonatedUserId as string,
    impersonatedName: r.impersonatedName,
    reason: r.reason,
    special: r.special,
    hours: r.hours,
    status: r.status,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    endedAt: r.endedAt ?? null,
  };
}

export function fromAccount(r: AccountGrantEntity): AnyGrant {
  return {
    scope: "account",
    id: r.id as string,
    tenantId: (r.originTenantId as string | null) ?? null,
    rootPath: r.originRootPath ?? null,
    grantorUserId: r.grantorUserId as string,
    grantorName: r.grantorName,
    impersonatedUserId: r.grantorUserId as string,
    impersonatedName: r.grantorName,
    reason: r.reason,
    special: r.special,
    hours: r.hours,
    status: r.status,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    endedAt: r.endedAt ?? null,
  };
}

/** The tenant an academy grant belongs to; null for account grants (origin is only a hint). */
export function academyOf(g: AnyGrant): string | null {
  return g.scope === "academy" ? g.tenantId : null;
}

/** An account grant by id (global). */
export async function accountGrant(id: string): Promise<AnyGrant | null> {
  const row = await withGlobal(await getOrm(), (em) =>
    em.findOne(AccountGrantRow, { id: id as never }),
  );
  return row ? fromAccount(row) : null;
}

/** An academy grant by id inside one academy (RLS + filter). */
export async function academyGrant(tenantId: string, id: string): Promise<AnyGrant | null> {
  const row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOne(SupportGrantRow, { id: id as never }),
  );
  return row ? fromAcademy(row) : null;
}

/** A grant by id in any academy — the operator's "enter" only. */
export async function anyGrantPrivileged(id: string): Promise<AnyGrant | null> {
  const acc = await accountGrant(id);
  if (acc) return acc;
  const row = await withPrivileged((em) =>
    em.findOne(SupportGrantRow, { id: id as never }, { filters: { tenant: false } }),
  );
  return row ? fromAcademy(row) : null;
}

/** Forward-only status change (active → revoked | expired). Returns false if already ended. */
export async function endGrantRow(
  g: AnyGrant,
  status: "revoked" | "expired",
  by: string | null,
): Promise<boolean> {
  const now = new Date();
  const set = { status, endedAt: now, endedBy: (by ?? null) as never };
  if (g.scope === "account") {
    const n = await withGlobal(await getOrm(), (em) =>
      em.nativeUpdate(AccountGrantRow, { id: g.id as never, status: "active" }, set),
    );
    return n > 0;
  }
  const n = await withTenant(await getOrm(), { tenantID: g.tenantId }, (em) =>
    em.nativeUpdate(SupportGrantRow, { id: g.id as never, status: "active" }, set),
  );
  return n > 0;
}

/** Active sessions under a grant. */
export async function activeSessionsOf(grantId: string): Promise<ImpersonationSessionEntity[]> {
  return withGlobal(await getOrm(), (em) =>
    em.find(ImpersonationSessionRow, { grantId: grantId as never, status: "active" }),
  );
}

/** Mark sessions ended (once). */
export async function endSessionRows(ids: string[], reason: string): Promise<void> {
  if (ids.length === 0) return;
  await withGlobal(await getOrm(), (em) =>
    em.nativeUpdate(
      ImpersonationSessionRow,
      { id: { $in: ids as never[] }, status: "active" },
      { status: "ended", endedAt: new Date(), endReason: reason },
    ),
  );
}

/** Per-grant operator activity: sessions entered and the latest action (criterion 2.2). */
export async function activityOf(
  grantIds: string[],
): Promise<Map<string, SupportGrantWire["activity"]>> {
  const out = new Map<string, SupportGrantWire["activity"]>();
  if (grantIds.length === 0) return out;
  const orm = await getOrm();
  const [sessions, requests] = await withGlobal(orm, async (em) => [
    await em.find(ImpersonationSessionRow, {
      grantId: { $in: grantIds as never[] },
      status: { $ne: "failed" },
    }),
    await em.execute<{ grant_id: string; last: Date | string }[]>(
      `SELECT grant_id::text AS grant_id, max(started_at) AS last FROM impersonation_requests
        WHERE grant_id = ANY(?::uuid[]) GROUP BY grant_id`,
      [`{${grantIds.map((id) => fromPublicId("supportGrant", id)).join(",")}}`],
    ),
  ]);
  for (const id of grantIds) out.set(id, { sessions: 0, lastEnteredAt: null, lastActionAt: null });
  for (const s of sessions) {
    const a = out.get(s.grantId as string)!;
    a.sessions++;
    const at = s.startedAt.toISOString();
    if (!a.lastEnteredAt || at > a.lastEnteredAt) a.lastEnteredAt = at;
  }
  for (const r of requests as { grant_id: string; last: Date | string }[]) {
    const a = out.get(toPublicId("supportGrant", r.grant_id));
    if (a) a.lastActionAt = new Date(r.last).toISOString();
  }
  return out;
}

/**
 * The wire view of a grant for `viewer`. `revokesAcademy`: the viewer holds the revoke gate for
 * another member's academy grant (`settings.ownership.transfer` at the academy's root); the grantor
 * always revokes their own.
 */
export function grantWire(
  g: AnyGrant,
  viewer: { userID: string; revokesAcademy: boolean },
  activity: SupportGrantWire["activity"],
): SupportGrantWire {
  const status = effectiveStatus(g.status, g.expiresAt);
  const mine = g.grantorUserId === viewer.userID;
  return {
    id: g.id,
    scope: g.scope,
    status,
    reason: g.reason,
    special: g.special,
    hours: g.hours,
    grantor: { userId: g.grantorUserId, name: g.grantorName },
    impersonated: { userId: g.impersonatedUserId, name: g.impersonatedName },
    tenantId: academyOf(g),
    createdAt: g.createdAt.toISOString(),
    expiresAt: g.expiresAt.toISOString(),
    endedAt: g.endedAt?.toISOString() ?? null,
    mine,
    canRevoke: status === "active" && (mine || (g.scope === "academy" && viewer.revokesAcademy)),
    activity,
  };
}
