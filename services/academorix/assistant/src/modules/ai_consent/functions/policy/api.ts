import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  AI_POLICY_TRANSCRIPT_MAX_DAYS,
  AI_POLICY_TRANSCRIPT_MIN_DAYS,
  aiPolicyPatchEmpty,
  applyAiPolicyPatch,
  diffAiPolicy,
  diffAiPolicyCeiling,
  parseAiPolicyCeiling,
  validateAiPolicyCeiling,
  type AiPolicyChange,
} from "@academorix/domain";
import { randomUUID } from "node:crypto";
import { api, type Header } from "encore.dev/api";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { requirePermission, tenantCaller } from "../../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../../platform/service-kit/errors";
import {
  idempotent,
  idempotencyActor,
} from "../../../../../../../platform/service-kit/idempotency";
import { requireFreshSecondFactor } from "../../../../../../../platform/service-kit/step-up";
import { recordAudit } from "../../../assistant/functions/audit-publish.function";
import { idempotencyStore } from "../../../../infra/cache";
import {
  AssistantAiPolicyCeilingRow,
  AssistantAiPolicyRow,
} from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import { requireOrgPermission } from "./org-guard";
import {
  CEILING_INVALID,
  POLICY_ABOVE_CEILING,
  POLICY_CHANGED_ELSEWHERE,
  POLICY_INVALID,
  POLICY_NOTHING_TO_CHANGE,
  POLICY_UNAVAILABLE,
  ceilingWire,
  effectivePolicy,
  generatedToolsWire,
  policyLocks,
  policyWire,
  type AiPolicyCeilingInputWire,
  type AiPolicyCeilingWire,
  type AiPolicyChannelsPatchWire,
  type AiPolicyRoleToolsInputWire,
  type AiPolicyWire,
  type GeneratedToolWire,
} from "./rules";
import {
  organizationOf,
  policyFlagOn,
  policyFlagOnInAny,
  storedCeiling,
  storedPolicy,
  type StoredCeiling,
} from "./store";

/*
 * The academy's AI policy (ACA-2744, flag `ai.policies`, off in production):
 *
 *   GET /assistant/ai/policy                          the academy's choice, the policy in effect,
 *                                                     its organization's ceiling, what the ceiling
 *                                                     locks, the generated tools that can be
 *                                                     switched on, the transcript range
 *   PUT /assistant/ai/policy                          change it (owners / admins, a fresh second
 *                                                     factor, the version they loaded)
 *   GET /assistant/ai/organizations/:accountId/ceiling     an organization's ceiling (its members)
 *   PUT /assistant/ai/organizations/:accountId/ceiling     set it (owners, and admins reaching every
 *                                                          academy; a fresh second factor)
 *
 * The academy is always the session's and the organization's membership is tenancy's answer; no
 * tenant or role in a body is read. Every change is audited (field, before, after: channel and role
 * words, tool names, numbers) and applies to the next call: the server reads the policy on every
 * use (store.ts), the client never decides. A save above the ceiling is refused, never trimmed.
 */

type Caller = AuthData & { tenantID: string };

const scopePath = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

export interface AiPolicyView {
  /** `ai.policies` is on for this academy (the page shows nothing to change otherwise). */
  available: boolean;
  /** 0 = never saved (the default policy). Send it back with a change. */
  version: number;
  updatedAt: string | null;
  /** What the academy chose. */
  policy: AiPolicyWire;
  /** What applies now: the choice inside the organization's ceiling. */
  effective: AiPolicyWire;
  /** The organization's ceiling, or null when the academy has none. */
  ceiling: AiPolicyCeilingWire | null;
  /** The parts of the choice the ceiling does not allow (channels.whatsapp, approvalMode …). */
  locks: string[];
  /** The generated tools the catalogue lets through (each off until picked for a role). */
  tools: GeneratedToolWire[];
  transcriptDaysMin: number;
  transcriptDaysMax: number;
}

/** Owners and admins: whoever may edit the academy's settings. */
function manager(): Caller {
  const a = tenantCaller();
  requirePermission(a, "settings.tenant.edit", null);
  return a;
}

async function ceilingOfAcademy(tenantId: string): Promise<StoredCeiling> {
  return storedCeiling(await organizationOf(tenantId));
}

async function viewFor(a: Caller): Promise<AiPolicyView> {
  const [available, stored, ceiling] = await Promise.all([
    policyFlagOn(a),
    storedPolicy(a.tenantID),
    ceilingOfAcademy(a.tenantID),
  ]);
  return {
    available,
    version: stored.version,
    updatedAt: stored.updatedAt,
    policy: policyWire(stored.policy),
    effective: policyWire(effectivePolicy(stored.policy, ceiling.ceiling)),
    ceiling: ceiling.version > 0 ? ceilingWire(ceiling.ceiling) : null,
    locks: policyLocks(stored.policy, ceiling.ceiling),
    tools: generatedToolsWire(),
    transcriptDaysMin: AI_POLICY_TRANSCRIPT_MIN_DAYS,
    transcriptDaysMax: AI_POLICY_TRANSCRIPT_MAX_DAYS,
  };
}

export const aiPolicy = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/ai/policy" },
  async (): Promise<AiPolicyView> =>
    guard(async () => {
      const a = manager();
      return viewFor(a);
    }),
);

/** Only the parts to change. */
export interface AiPolicyPatchWire {
  channels?: AiPolicyChannelsPatchWire;
  connectRoles?: string[];
  tools?: AiPolicyRoleToolsInputWire[];
  approvalMode?: string;
  brief?: { enabled?: boolean; roles?: string[] };
  transcriptDays?: number;
}

interface SetAiPolicyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The version the page loaded (0 when never saved): a stale save is refused. */
  version: number;
  policy: AiPolicyPatchWire;
}

interface AuditChange {
  field: string;
  before: string;
  after: string;
  class: "internal";
}

const auditChanges = (changes: AiPolicyChange[]): AuditChange[] =>
  changes.map((c) => ({ field: c.field, before: c.before, after: c.after, class: "internal" }));

export const setAiPolicy = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/assistant/ai/policy" },
  async (req: SetAiPolicyRequest): Promise<AiPolicyView> =>
    guard(async () => {
      const a = manager();
      if (!(await policyFlagOn(a)))
        throw coded.failedPrecondition("assistant_policy_unavailable", POLICY_UNAVAILABLE);
      if (!Number.isInteger(req.version) || req.version < 0)
        throw coded.invalidArgument("assistant_policy_invalid", "version is a whole number");
      const patch = req.policy ?? {};
      if (aiPolicyPatchEmpty(patch))
        throw coded.invalidArgument("assistant_policy_nothing_to_change", POLICY_NOTHING_TO_CHANGE);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setAiPolicy",
          key: req.idempotencyKey,
        },
        async () => {
          const [stored, ceiling] = await Promise.all([
            storedPolicy(a.tenantID),
            ceilingOfAcademy(a.tenantID),
          ]);
          if (stored.version !== req.version)
            throw coded.aborted("assistant_policy_changed_elsewhere", POLICY_CHANGED_ELSEWHERE);
          const next = applyAiPolicyPatch(stored.policy, patch);
          if (!next.ok)
            throw coded.invalidArgument(
              "assistant_policy_invalid",
              `${POLICY_INVALID}: ${next.problem}`,
            );
          if (policyLocks(next.policy, ceiling.ceiling).length)
            throw coded.failedPrecondition("assistant_policy_above_ceiling", POLICY_ABOVE_CEILING);
          const changes = diffAiPolicy(stored.policy, next.policy);
          if (!changes.length) return viewFor(a);
          // Every change to what the Assistant may do needs a factor proved in the last minutes.
          requireFreshSecondFactor(a);
          await withTenant(await getOrm(), a, async (em) => {
            await em.execute(
              "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
              [fromPublicId("tenant", a.tenantID)],
            );
            const row = await em.findOne(AssistantAiPolicyRow, {});
            // Re-read inside the write: a save that raced this one wins, this one is refused.
            if ((row?.version ?? 0) !== req.version)
              throw coded.aborted("assistant_policy_changed_elsewhere", POLICY_CHANGED_ELSEWHERE);
            const now = new Date();
            if (row)
              em.assign(row, {
                policy: next.policy,
                version: row.version + 1,
                updatedBy: a.userID ?? null,
                updatedAt: now,
              });
            else
              em.create(AssistantAiPolicyRow, {
                id: randomUUID(),
                tenantId: a.tenantID,
                policy: next.policy,
                version: 1,
                updatedBy: a.userID ?? null,
                createdAt: now,
                updatedAt: now,
              });
            await em.flush();
          });
          await recordAudit(a, a.tenantID, {
            action: "assistant.ai_policy_changed",
            scopePath: scopePath(a),
            target: { type: "ai_settings", id: a.tenantID, label: "AI policy" },
            changes: auditChanges(changes),
            idempotencyKey: req.idempotencyKey,
          });
          return viewFor(a);
        },
      );
    }),
);

// --- an organization's ceiling ---------------------------------------------------------------------

export interface AiPolicyCeilingView {
  /** `ai.policies` is on in at least one academy of the organization the caller reaches. */
  available: boolean;
  /** 0 = never saved (no ceiling). */
  version: number;
  updatedAt: string | null;
  ceiling: AiPolicyCeilingWire;
  /** The academies of the organization the caller reaches (ids). */
  academies: string[];
  transcriptDaysMin: number;
  transcriptDaysMax: number;
}

async function ceilingView(accountId: string, academies: string[]): Promise<AiPolicyCeilingView> {
  const [available, stored] = await Promise.all([
    policyFlagOnInAny(academies),
    storedCeiling(accountId),
  ]);
  return {
    available,
    version: stored.version,
    updatedAt: stored.updatedAt,
    ceiling: ceilingWire(stored.ceiling),
    academies,
    transcriptDaysMin: AI_POLICY_TRANSCRIPT_MIN_DAYS,
    transcriptDaysMax: AI_POLICY_TRANSCRIPT_MAX_DAYS,
  };
}

export const aiPolicyCeiling = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/assistant/ai/organizations/:accountId/ceiling",
  },
  async (req: { accountId: string }): Promise<AiPolicyCeilingView> =>
    guard(async () => {
      const g = await requireOrgPermission(req.accountId, "view");
      return ceilingView(req.accountId, g.reach);
    }),
);

interface SetAiPolicyCeilingRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  accountId: string;
  /** The version the page loaded (0 when never saved). */
  version: number;
  /** The whole ceiling (every part). */
  ceiling: AiPolicyCeilingInputWire;
}

export const setAiPolicyCeiling = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/assistant/ai/organizations/:accountId/ceiling",
  },
  async (req: SetAiPolicyCeilingRequest): Promise<AiPolicyCeilingView> =>
    guard(async () => {
      const g = await requireOrgPermission(req.accountId, "manage_ai_policy");
      const a = g.a;
      if (!(await policyFlagOnInAny(g.reach)))
        throw coded.failedPrecondition("assistant_policy_unavailable", POLICY_UNAVAILABLE);
      if (!Number.isInteger(req.version) || req.version < 0)
        throw coded.invalidArgument("assistant_ceiling_invalid", "version is a whole number");
      const problem = validateAiPolicyCeiling(req.ceiling);
      if (problem)
        throw coded.invalidArgument("assistant_ceiling_invalid", `${CEILING_INVALID}: ${problem}`);
      const next = parseAiPolicyCeiling(req.ceiling);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `setAiPolicyCeiling:${req.accountId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const before = await storedCeiling(req.accountId);
          if (before.version !== req.version)
            throw coded.aborted("assistant_policy_changed_elsewhere", POLICY_CHANGED_ELSEWHERE);
          const changes = diffAiPolicyCeiling(before.ceiling, next);
          if (!changes.length) return ceilingView(req.accountId, g.reach);
          requireFreshSecondFactor(a);
          await withGlobal(await getOrm(), async (em) => {
            const row = await em.findOne(AssistantAiPolicyCeilingRow, {
              accountId: req.accountId,
            });
            if ((row?.version ?? 0) !== req.version)
              throw coded.aborted("assistant_policy_changed_elsewhere", POLICY_CHANGED_ELSEWHERE);
            const now = new Date();
            if (row)
              em.assign(row, {
                ceiling: next,
                version: row.version + 1,
                updatedBy: a.userID ?? null,
                updatedAt: now,
              });
            else
              em.create(AssistantAiPolicyCeilingRow, {
                accountId: req.accountId,
                ceiling: next,
                version: 1,
                updatedBy: a.userID ?? null,
                createdAt: now,
                updatedAt: now,
              });
            await em.flush();
          });
          // Each academy of the organization sees the change in its own audit log.
          for (const tenantId of g.reach)
            await recordAudit(a, tenantId, {
              action: "assistant.ai_policy_ceiling_changed",
              scopePath: "academy",
              target: { type: "ai_settings", id: req.accountId, label: "AI ceiling" },
              changes: auditChanges(changes),
              idempotencyKey: req.idempotencyKey,
            });
          return ceilingView(req.accountId, g.reach);
        },
      );
    }),
);
