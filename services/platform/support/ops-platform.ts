import type { ConfigPlatform } from "@academorix/api";
import { withGlobal } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { info } from "encore.dev/log";
import { config, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { caller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { OperatorRosterChangeRow, OperatorRosterRow, OperatorTenantLogRow } from "./entities";
import { rosterAdd, rosterRemove } from "./internal";
import { rosterOf } from "./operator";
import { logOperatorAction, operatorFor } from "./operator-console";
import { getOrm } from "./orm";
import { requireOperatorFlag, validReason, type OperatorCapability } from "./policy";
import type { OperatorReleaseWire, OperatorRosterEntryWire, OperatorTrailEntryWire } from "./wire";

/*
 * The ops console's platform modules (ACA-505): releases (minimum / force-update versions per
 * platform, config owns the policy), the operator roster (least-privilege capabilities) and the
 * operator trail (every operator action, academy or platform-wide, plus roster changes).
 * Same gate as every operator route — Operator Flag outside a session + second factor; each
 * module also needs its roster capability, and anyone without it gets `not_found`.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

async function withCapability(cap: OperatorCapability): Promise<AuthData> {
  const a = caller();
  requireOperatorFlag(a);
  const roster = await rosterOf(a.userID);
  if (!roster?.capabilities.includes(cap)) throw coded.notFound("support_not_found", "not found");
  return a;
}

/** Display names for user ids (identity's directory); unknown ids map to "". */
async function namesOf(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const { users } = await identity.userDirectory({ userIds: unique }).catch(() => ({ users: [] }));
  return new Map(users.map((u) => [u.userId, u.name]));
}

// --- Releases ------------------------------------------------------------------------------------

export const operatorReleases = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/releases" },
  async (): Promise<{ releases: OperatorReleaseWire[]; canEdit: boolean }> =>
    guard(async () => {
      const a = await operatorFor(false);
      const [{ releases }, roster] = await Promise.all([
        config.opsConfigState(),
        rosterOf(a.userID),
      ]);
      return { releases, canEdit: !!roster?.capabilities.includes("releases") };
    }),
);

interface ReleaseWrite extends Idem {
  platform: string;
  minimumVersion: string;
  forceUpdateBelow: string;
  updateUrl: string | null;
  reason: string;
}

/** Pure: `a` < `b` for dotted version numbers (1.10.0 > 1.9.2). */
export function versionBelow(a: string, b: string): boolean {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d < 0;
  }
  return false;
}

export const setOperatorRelease = api(
  { expose: true, auth: true, method: "PUT", path: "/support/operator/releases/:platform" },
  async (req: ReleaseWrite): Promise<OperatorReleaseWire> =>
    guard(async () => {
      const a = await withCapability("releases");
      const reason = validReason(req.reason);
      // Forcing an update above the "update available" line would skip the soft notice.
      if (versionBelow(req.minimumVersion.trim(), req.forceUpdateBelow.trim()))
        throw coded.invalidArgument(
          "support_force_update_version_must",
          "force-update version must not be above the minimum version",
        );
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `setOperatorRelease:${a.userID}`, key: req.idempotencyKey },
        async () => {
          const r = await config.setReleasePolicy({
            idempotencyKey: req.idempotencyKey,
            platform: req.platform as ConfigPlatform,
            minimumVersion: req.minimumVersion,
            forceUpdateBelow: req.forceUpdateBelow,
            updateUrl: req.updateUrl?.trim() || null,
          });
          await logOperatorAction(
            a,
            null,
            "release.policy_changed",
            `${r.platform}: minimum ${r.minimumVersion}, force below ${r.forceUpdateBelow} — ${reason}`,
          );
          info("support: operator changed a release policy", {
            operator: a.userID,
            platform: r.platform,
          });
          return r;
        },
      );
    }),
);

// --- Roster (operator roles) ---------------------------------------------------------------------

export const operatorRoster = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/roster" },
  async (): Promise<{ operators: OperatorRosterEntryWire[] }> =>
    guard(async () => {
      const a = await withCapability("roster");
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(OperatorRosterRow, {}, { orderBy: { addedAt: "asc" } }),
      );
      const names = await namesOf(rows.map((r) => r.userId as string));
      return {
        operators: rows.map((r) => ({
          userId: r.userId as string,
          name: names.get(r.userId as string) || r.name,
          capabilities: r.capabilities,
          addedAt: r.addedAt.toISOString(),
          you: r.userId === a.userID,
        })),
      };
    }),
);

interface RosterWrite extends Idem {
  userId: string;
  capabilities: string[];
  reason: string;
}

export const setOperatorRoster = api(
  { expose: true, auth: true, method: "PUT", path: "/support/operator/roster/:userId" },
  async (req: RosterWrite): Promise<{ userId: string; capabilities: string[] }> =>
    guard(async () => {
      const a = await withCapability("roster");
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `setOperatorRoster:${a.userID}`, key: req.idempotencyKey },
        async () => {
          const [name] = (await namesOf([req.userId])).values();
          return rosterAdd(a.userID, {
            userId: req.userId,
            capabilities: req.capabilities,
            reason: req.reason,
            ...(name ? { name } : {}),
          });
        },
      );
    }),
);

export const removeOperatorRoster = api(
  { expose: true, auth: true, method: "PUT", path: "/support/operator/roster/:userId/remove" },
  async (req: Idem & { userId: string; reason: string }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = await withCapability("roster");
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `removeOperatorRoster:${a.userID}`, key: req.idempotencyKey },
        () => rosterRemove(a.userID, { userId: req.userId, reason: req.reason }),
      );
    }),
);

/**
 * Recovery for an operator who lost their second factor (backlog D9). An operator holding `roster`
 * clears another roster member's two-step and passkeys, with a reason (10-500 characters). Never
 * for someone off the roster (`not_found`, so a non-operator's account cannot be probed), never
 * for oneself (`failed_precondition`: use the account's own security page or ask a colleague).
 * Identity deletes the factors and ends the target's sessions and tells them by email; the
 * action is written to the operator trail (target name + reason, never an address or a factor).
 */
export const resetOperatorFactor = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/roster/:userId/reset-factor",
  },
  async (
    req: Idem & { userId: string; reason: string },
  ): Promise<{ totpRemoved: boolean; passkeysRemoved: number; sessionsEnded: number }> =>
    guard(async () => {
      const a = await withCapability("roster");
      const reason = validReason(req.reason);
      if (req.userId === a.userID)
        throw coded.failedPrecondition(
          "support_you_cannot_reset_your_own_second",
          "You can't reset your own second factor. Ask another operator with roster access.",
        );
      const target = await rosterOf(req.userId);
      if (!target) throw coded.notFound("support_operator_not_found", "operator not found");
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          op: `resetOperatorFactor:${a.userID}:${req.userId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await identity.resetOperatorFactor({ userId: req.userId });
          const [name] = (await namesOf([req.userId])).values();
          await logOperatorAction(
            a,
            null,
            "operator.factor_reset",
            `${name || target.name || req.userId}: two-step and passkeys cleared — ${reason}`,
          );
          info("support: operator reset another operator's second factor", {
            operator: a.userID,
            target: req.userId,
            totpRemoved: r.totpRemoved,
            passkeysRemoved: r.passkeysRemoved,
          });
          return r;
        },
      );
    }),
);

// --- Operator trail ------------------------------------------------------------------------------

export const operatorTrail = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/trail" },
  async (req: { limit?: Query<number> }): Promise<{ entries: OperatorTrailEntryWire[] }> =>
    guard(async () => {
      const a = await withCapability("roster");
      const limit = Math.max(1, Math.min(500, req.limit ?? 200));
      const [actions, changes] = await withGlobal(await getOrm(), (em) =>
        Promise.all([
          em.find(
            OperatorTenantLogRow,
            { kind: "action" },
            { orderBy: { createdAt: "desc" }, limit },
          ),
          em.find(OperatorRosterChangeRow, {}, { orderBy: { changedAt: "desc" }, limit }),
        ]),
      );
      const tenantIds = [
        ...new Set(actions.map((r) => r.tenantId as string | null).filter(Boolean)),
      ];
      const [{ tenants }, names] = await Promise.all([
        tenantIds.length
          ? tenancy.operatorDirectory({ ids: tenantIds as string[], limit: tenantIds.length })
          : Promise.resolve({ tenants: [] as { id: string; name: string }[] }),
        namesOf(changes.flatMap((c) => [c.userId as string, (c.changedBy as string | null) ?? ""])),
      ]);
      const tenantName = new Map(tenants.map((t) => [t.id, t.name]));
      const entries: OperatorTrailEntryWire[] = [
        ...actions.map((r) => ({
          id: r.id as string,
          source: "action" as const,
          action: r.action ?? "",
          tenantId: (r.tenantId as string | null) ?? null,
          tenantName: r.tenantId ? (tenantName.get(r.tenantId as string) ?? null) : null,
          operatorName: r.operatorName,
          body: r.body,
          at: r.createdAt.toISOString(),
        })),
        ...changes.map((c) => ({
          id: c.id as string,
          source: "roster" as const,
          action: `roster.${c.change}`,
          tenantId: null,
          tenantName: null,
          operatorName: c.changedBy ? names.get(c.changedBy as string) || "" : "",
          body: `${names.get(c.userId as string) || (c.userId as string)}: ${c.capabilities.join(", ")} — ${c.reason}`,
          at: c.changedAt.toISOString(),
        })),
      ]
        .sort((x, y) => y.at.localeCompare(x.at))
        .slice(0, limit);
      info("support: operator read the trail", { operator: a.userID, count: entries.length });
      return { entries };
    }),
);
