import type { ConfigPlatform } from "@academorix/api";
import { withGlobal } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { info } from "encore.dev/log";
import { config, accounts as identity, settings, tenancy } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import {
  OperatorRosterChangeRow,
  OperatorRosterRow,
  OperatorTenantLogRow,
} from "../../../database/entities/entities";
import { capabilitiesOf, operatorWith } from "../../operator_roster/services/authority.service";
import {
  operatorSignInOn,
  reopenEnrolment,
  rosterAdd,
  rosterRemove,
} from "../../support_access/actions/internal.action";
import { rosterOf } from "../../support/actions/operator.action";
import { logOperatorAction, operatorFor } from "../../support/actions/operator-console.action";
import { getOrm } from "../../../database/orm";
import { validReason } from "../../support/functions/policy.function";
import {
  operatorReason,
  operatorReasonRule,
} from "../../support_chat/services/settings-read.service";
import type {
  OperatorChangeSource,
  OperatorChangeWire,
  OperatorReleaseWire,
  OperatorRosterEntryWire,
  OperatorTrailEntryWire,
} from "../../support/functions/wire.function";

/*
 * The ops console's platform modules (ACA-505): releases (minimum / force-update versions per
 * platform, config owns the policy), the operator roster (least-privilege capabilities) and the
 * operator trail (every operator action, academy or platform-wide, plus roster changes).
 * Same gate as every operator route — Operator Flag outside a session + second factor; each
 * module also needs its roster capability, and anyone without it gets `not_found`.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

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
      const a = await operatorWith("releases", { stepUp: true });
      const rule = await operatorReasonRule();
      const reason = validReason(req.reason, rule);
      // Forcing an update above the "update available" line would skip the soft notice.
      if (versionBelow(req.minimumVersion.trim(), req.forceUpdateBelow.trim()))
        throw coded.invalidArgument(
          "support_force_update_version_must",
          "force-update version must not be above the minimum version",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `setOperatorRelease:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await config.setReleasePolicy({
            idempotencyKey: req.idempotencyKey,
            platform: req.platform as ConfigPlatform,
            minimumVersion: req.minimumVersion,
            forceUpdateBelow: req.forceUpdateBelow,
            updateUrl: req.updateUrl?.trim() || null,
            reason,
            reasonRule: rule,
          });
          const p = r.policy;
          await logOperatorAction(
            a,
            null,
            "release.policy_changed",
            `${p.platform}: minimum ${p.minimumVersion}, force below ${p.forceUpdateBelow} — ${reason}`,
            { key: `release.${p.platform}`, before: r.before, after: p },
          );
          info("support: operator changed a release policy", {
            operator: a.userID,
            platform: p.platform,
          });
          return p;
        },
      );
    }),
);

// --- Roster (operator roles) ---------------------------------------------------------------------

export const operatorRoster = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/roster" },
  async (): Promise<{ operators: OperatorRosterEntryWire[] }> =>
    guard(async () => {
      const a = await operatorWith("roster");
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
          invitedUntil:
            r.enrolUntil && r.enrolUntil.getTime() > Date.now() ? r.enrolUntil.toISOString() : null,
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
      const a = await operatorWith("roster", { stepUp: true });
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `setOperatorRoster:${a.userID}`,
          key: req.idempotencyKey,
        },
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

interface RosterInvite extends Idem {
  email: string;
  name: string;
  capabilities: string[];
  reason: string;
}

const INVITE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Invite an operator by email (passwordless Ops): the account is created if the address has none
 * (no password; identity is idempotent on the address) and put on the roster "invited, not yet
 * enrolled": for 7 days they can sign in to Ops with an email link and set up a passkey or
 * two-step verification. Roster `roster`, a fresh second factor, a reason; one
 * `operator_roster_changes` row. Nothing is mailed from here except identity's own
 * address-confirmation mail for a new account; tell the person to open Ops.
 */
export const inviteOperator = api(
  { expose: true, auth: true, method: "POST", path: "/support/operator/roster/invite" },
  async (
    req: RosterInvite,
  ): Promise<{ userId: string; capabilities: string[]; enrolUntil: string | null }> =>
    guard(async () => {
      const a = await operatorWith("roster", { stepUp: true });
      // The invite is the first half of passwordless Ops sign-in (platform flag
      // identity.operatorSignIn, ON by default, a kill switch; ACA-777, ACA-1976): refused while it is off.
      if (!(await operatorSignInOn()))
        throw coded.failedPrecondition(
          "support_operator_invite_is_off",
          "inviting an operator by email is not switched on yet",
        );
      const reason = await operatorReason(req.reason);
      const email = (req.email ?? "").trim().toLowerCase();
      const name = (req.name ?? "").trim();
      if (!INVITE_EMAIL.test(email) || email.length > 254 || !name || name.length > 120)
        throw coded.invalidArgument(
          "support_operator_invite_needs_email_and_name",
          "Enter the operator's work email and their name",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `inviteOperator:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const [givenName = name, ...rest] = name.split(/\s+/);
          const u = await identity.createUser({
            email,
            name,
            password: null,
            givenName,
            familyName: rest.join(" ") || givenName,
          });
          // Already an operator: an invite never rewrites their capabilities (ACA-2432).
          if (await rosterOf(u.userId))
            throw coded.alreadyExists(
              "support_operator_already_on_roster",
              "This person is already an operator. Use Change to edit their capabilities.",
            );
          const r = await rosterAdd(a.userID, {
            userId: u.userId,
            capabilities: req.capabilities,
            reason,
            name,
          });
          const row = await rosterOf(u.userId);
          info("support: operator invited", { operator: a.userID, invited: u.userId });
          return { ...r, enrolUntil: row?.enrolUntil ? row.enrolUntil.toISOString() : null };
        },
      );
    }),
);

export const removeOperatorRoster = api(
  { expose: true, auth: true, method: "PUT", path: "/support/operator/roster/:userId/remove" },
  async (req: Idem & { userId: string; reason: string }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = await operatorWith("roster", { stepUp: true });
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `removeOperatorRoster:${a.userID}`,
          key: req.idempotencyKey,
        },
        () => rosterRemove(a.userID, { userId: req.userId, reason: req.reason }),
      );
    }),
);

/**
 * Recovery for an operator who lost their second factor (backlog D9). An operator holding `roster`
 * clears another roster member's two-step and passkeys, with a reason (`ops.reason.*` length). Never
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
      const a = await operatorWith("roster", { stepUp: true });
      const reason = await operatorReason(req.reason);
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
          actor: idempotencyActor(a),
          op: `resetOperatorFactor:${a.userID}:${req.userId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await identity.resetOperatorFactor({ userId: req.userId });
          // Back to "invited, not yet enrolled": they sign in with an email link and may set up
          // a new factor for 7 days. Without this an account with no factor is refused.
          await reopenEnrolment(req.userId);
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
      const a = await operatorWith("roster");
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

// --- Change history ------------------------------------------------------------------------------

const CHANGE_SOURCES: readonly OperatorChangeSource[] = ["flags", "settings", "platform", "trail"];

interface ChangeHistoryRequest {
  /** flags | settings | platform | trail */
  source: Query<string>;
  /** A key (`ai.engine`, `support.mailbox`, `release.ios`), or a prefix ending in `*`. */
  key?: Query<string>;
  /** `ten_…`: changes made for this academy. */
  tenantId?: Query<string>;
  /** `usr_…`: changes made by this operator. */
  actorId?: Query<string>;
  limit?: Query<number>;
}

const jsonText = (v: unknown): string | null =>
  v === null || v === undefined ? null : JSON.stringify(v);

/** Whether a stored key matches the filter (exact, or a prefix when the filter ends with `*`). */
export function keyMatches(filter: string | undefined, key: string | null): boolean {
  const f = filter?.trim();
  if (!f) return true;
  if (key === null) return false;
  return f.endsWith("*") ? key.startsWith(f.slice(0, -1)) : key === f;
}

/**
 * "Change history": what was changed, by whom, why and when, filterable by key, academy and
 * actor. One reader over the four records that exist:
 *
 *   flags      config's `override_history` — every flag override change, all three layers
 *   settings   settings' `global_history` — platform-scope setting changes (values masked)
 *   platform   config's `platform_change_history` — release policy and platform status
 *   trail      the operator trail — every operator action and roster change (needs `roster`,
 *              as before; the others are open to every operator, like the flag list itself)
 *
 * Read-only. Academy names come from tenancy's directory and operator names from identity;
 * nothing else about a person or an academy is read.
 */
export const operatorChangeHistory = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/change-history" },
  async (
    req: ChangeHistoryRequest,
  ): Promise<{ entries: OperatorChangeWire[]; sources: OperatorChangeSource[] }> =>
    guard(async () => {
      const a = await operatorFor(false);
      const caps = await capabilitiesOf(a.userID);
      const sources = CHANGE_SOURCES.filter((s) => s !== "trail" || caps.includes("roster"));
      const source = req.source as OperatorChangeSource;
      // A source the caller may not read answers like one that does not exist.
      if (!sources.includes(source)) throw coded.notFound("support_not_found", "not found");
      const limit = Math.max(1, Math.min(500, Math.trunc(req.limit ?? 200)));
      const key = req.key?.trim() || undefined;
      const tenantId = req.tenantId?.trim() || undefined;
      const actorId = req.actorId?.trim() || undefined;

      type Raw = Omit<OperatorChangeWire, "tenantName" | "actorName"> & { actorName?: string };
      let raw: Raw[] = [];
      if (source === "flags" || source === "platform") {
        const r = await config.configHistory({ source, key, tenantId, actorId, limit });
        // A user-layer row says which account has which preview: only `platform_config` may see
        // that (the same rule as `GET /support/operator/users/:userId/flags`).
        const mayReadUsers = caps.includes("platform_config");
        raw = r.entries
          .filter((e) => mayReadUsers || e.layer !== "user")
          .map((e) => ({
            id: e.id,
            source,
            action: null,
            key: e.key,
            layer: e.layer,
            tenantId: e.layer === "tenant" ? e.subject : null,
            subjectUserId: e.layer === "user" ? e.subject : null,
            actorId: e.actorId,
            before: e.before,
            after: e.after,
            reason: e.reason,
            at: e.at,
          }));
      } else if (source === "settings") {
        // Platform values belong to no academy: an academy filter matches nothing.
        const r = tenantId
          ? { entries: [] }
          : await settings.platformHistoryInternal({ key, actorId, limit });
        raw = r.entries.map((e) => ({
          id: `${e.key}:${e.version}:${e.at}`,
          source,
          action: null,
          key: e.key,
          layer: null,
          tenantId: null,
          subjectUserId: null,
          actorId: e.actorId,
          before: e.before,
          after: e.after,
          reason: e.reason ?? "",
          at: e.at,
        }));
      } else {
        const [actions, changes] = await withGlobal(await getOrm(), (em) =>
          Promise.all([
            em.find(
              OperatorTenantLogRow,
              {
                kind: "action",
                ...(tenantId ? { tenantId: tenantId as never } : {}),
                ...(actorId ? { operatorUserId: actorId as never } : {}),
                ...(key
                  ? key.endsWith("*")
                    ? { subjectKey: { $like: `${key.slice(0, -1).replace(/[\\%_]/g, "\\$&")}%` } }
                    : { subjectKey: key }
                  : {}),
              },
              { orderBy: { createdAt: "desc" }, limit },
            ),
            // Roster changes have no academy; their key is `roster`.
            tenantId || !keyMatches(key, "roster")
              ? Promise.resolve([])
              : em.find(OperatorRosterChangeRow, actorId ? { changedBy: actorId as never } : {}, {
                  orderBy: { changedAt: "desc" },
                  limit,
                }),
          ]),
        );
        const names = await namesOf(changes.map((c) => c.userId as string));
        raw = [
          ...actions.map((r): Raw => ({
            id: r.id as string,
            source,
            action: r.action ?? "",
            key: r.subjectKey ?? null,
            layer: null,
            tenantId: (r.tenantId as string | null) ?? null,
            subjectUserId: null,
            actorId: r.operatorUserId as string,
            actorName: r.operatorName,
            before: jsonText(r.before),
            after: jsonText(r.after),
            reason: r.body,
            at: r.createdAt.toISOString(),
          })),
          ...changes.map((c): Raw => ({
            id: c.id as string,
            source,
            action: `roster.${c.change}`,
            key: "roster",
            layer: null,
            tenantId: null,
            subjectUserId: c.userId as string,
            actorId: (c.changedBy as string | null) ?? null,
            before: null,
            after: jsonText(c.change === "removed" ? [] : c.capabilities),
            reason: `${names.get(c.userId as string) || (c.userId as string)}: ${c.reason}`,
            at: c.changedAt.toISOString(),
          })),
        ]
          .sort((x, y) => y.at.localeCompare(x.at))
          .slice(0, limit);
      }

      const tenantIds = [...new Set(raw.map((e) => e.tenantId).filter((t): t is string => !!t))];
      const [{ tenants }, actorNames] = await Promise.all([
        tenantIds.length
          ? tenancy
              .operatorDirectory({ ids: tenantIds, limit: tenantIds.length })
              .catch(() => ({ tenants: [] as { id: string; name: string }[] }))
          : Promise.resolve({ tenants: [] as { id: string; name: string }[] }),
        namesOf(raw.filter((e) => !e.actorName).map((e) => e.actorId ?? "")),
      ]);
      const tenantName = new Map(tenants.map((t) => [t.id, t.name]));
      info("support: operator read the change history", {
        operator: a.userID,
        source,
        count: raw.length,
      });
      return {
        sources,
        entries: raw.map((e) => ({
          ...e,
          tenantName: e.tenantId ? (tenantName.get(e.tenantId) ?? null) : null,
          actorName: e.actorName || (e.actorId ? actorNames.get(e.actorId) || "" : ""),
        })),
      };
    }),
);
