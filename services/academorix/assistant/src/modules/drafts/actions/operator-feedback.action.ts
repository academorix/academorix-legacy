import { toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { getAuthData } from "~encore/auth";
import { ai } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { guard, coded } from "#lib/errors";
import { OPERATOR_FACTOR_REQUIRED, operatorFactorSatisfied } from "#lib/support-access";
import { recordAudit } from "../../assistant/functions/audit-publish.function";
import type {
  FeedbackGroupWire,
  OperatorFeedbackWire,
} from "../functions/operator-feedback-wire.function";
import { AiDraftRow, AiFeedbackRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

export type {
  FeedbackGroupWire,
  FeedbackSampleWire,
  FeedbackVerdict,
  OperatorFeedbackWire,
} from "../functions/operator-feedback-wire.function";

/*
 * Operator feedback review (plan ai-full-scope §11, runbook apps/academorix/docs/src/internal/runbooks/ai-operator.md):
 * `ai.operatorFeedback` (internal, served to the operator app by support as
 * `GET /support/operator/ai/feedback`) and `GET /assistant/operator/feedback` (support sessions).
 *
 * A platform operator (roster flag + a second factor, outside a support session) sees counts only,
 * across every academy: per capability, model and price version, how many answers were rated
 * useful (thumbs up) and how many were rated down, by reason (wrong · not needed · tone), and how
 * many drafts the output checks held. No draft text, no note, no academy, no person.
 *
 * Inside an active spec-046 support session the same call answers for that one academy, and also
 * returns the most recent rated-down drafts with their text and the asker's note, so the operator
 * can see what went wrong. Each such read is audited (`ai_feedback.reviewed`, counts only).
 */

const MAX_SAMPLES = 50;

/** Pure: draft rows + their feedback → one group per (capability, model, price version). */
export function groupFeedback(
  drafts: readonly {
    id: string;
    capability: string;
    model: string;
    status: string;
    callId?: string | null;
  }[],
  feedback: readonly { draftId: string; verdict: string }[],
  priceVersions: ReadonlyMap<string, string | null>,
): FeedbackGroupWire[] {
  const verdicts = new Map<string, string[]>();
  for (const f of feedback)
    verdicts.set(f.draftId, [...(verdicts.get(f.draftId) ?? []), f.verdict]);
  const groups = new Map<string, FeedbackGroupWire>();
  for (const d of drafts) {
    const priceVersion = d.callId ? (priceVersions.get(d.callId) ?? null) : null;
    const key = `${d.capability}\u0000${d.model}\u0000${priceVersion ?? ""}`;
    const g = groups.get(key) ?? {
      capability: d.capability,
      model: d.model,
      priceVersion,
      drafts: 0,
      held: 0,
      up: 0,
      down: 0,
      reasons: { wrong: 0, notNeeded: 0, tone: 0 },
    };
    g.drafts += 1;
    if (d.status === "held") g.held += 1;
    for (const v of verdicts.get(d.id) ?? []) {
      if (v === "useful") g.up += 1;
      else {
        g.down += 1;
        if (v === "wrong") g.reasons.wrong += 1;
        else if (v === "not_needed") g.reasons.notNeeded += 1;
        else if (v === "tone") g.reasons.tone += 1;
      }
    }
    groups.set(key, g);
  }
  return [...groups.values()].sort(
    (x, y) =>
      y.down - x.down ||
      y.drafts - x.drafts ||
      x.capability.localeCompare(y.capability) ||
      x.model.localeCompare(y.model),
  );
}

/** Merge groups of several academies (same key → summed). */
function mergeGroups(all: readonly FeedbackGroupWire[]): FeedbackGroupWire[] {
  const out = new Map<string, FeedbackGroupWire>();
  for (const g of all) {
    const key = `${g.capability}\u0000${g.model}\u0000${g.priceVersion ?? ""}`;
    const m = out.get(key);
    if (!m) {
      out.set(key, { ...g, reasons: { ...g.reasons } });
      continue;
    }
    m.drafts += g.drafts;
    m.held += g.held;
    m.up += g.up;
    m.down += g.down;
    m.reasons.wrong += g.reasons.wrong;
    m.reasons.notNeeded += g.reasons.notNeeded;
    m.reasons.tone += g.reasons.tone;
  }
  return [...out.values()].sort(
    (x, y) => y.down - x.down || y.drafts - x.drafts || x.capability.localeCompare(y.capability),
  );
}

/** One academy's drafts and feedback in the window, with each call's price version. */
async function academyFeedback(tenantID: string, since: Date) {
  const { drafts, feedback } = await withTenant(await getOrm(), { tenantID }, async (em) => ({
    drafts: await em.find(AiDraftRow, { createdAt: { $gte: since } }),
    feedback: await em.find(AiFeedbackRow, { createdAt: { $gte: since } }),
  }));
  const callIds = drafts.map((d) => d.callId).filter((id): id is string => !!id);
  const versions = new Map<string, string | null>();
  if (callIds.length) {
    const { calls } = await ai
      .callPriceVersions({ tenantId: tenantID, callIds })
      .catch(() => ({ calls: [] as { id: string; priceVersion: string | null }[] }));
    for (const c of calls) versions.set(c.id, c.priceVersion);
  }
  return { drafts, feedback, versions };
}

/** Inside an active support session: the academy's groups and rated-down samples, audited. */
export async function sessionFeedback(a: AuthData, days: number): Promise<OperatorFeedbackWire> {
  const tenantID = a.tenantID!;
  const since = new Date(Date.now() - days * 86_400_000);
  const { drafts, feedback, versions } = await academyFeedback(tenantID, since);
  const byId = new Map(drafts.map((d) => [d.id, d]));
  const samples = feedback
    .filter((f) => f.verdict !== "useful" && byId.has(f.draftId))
    .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime())
    .slice(0, MAX_SAMPLES)
    .map((f) => {
      const d = byId.get(f.draftId)!;
      return {
        draftId: d.id,
        capability: d.capability,
        model: d.model,
        verdict: f.verdict,
        note: f.note,
        text: d.content,
        createdAt: f.createdAt.toISOString(),
      };
    });
  await recordAudit(a, tenantID, {
    action: "ai_feedback.reviewed",
    scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
    target: { type: "ai_call", id: tenantID, label: "AI feedback" },
    changes: [
      { field: "samples", after: samples.length, class: "internal" },
      { field: "days", after: days, class: "internal" },
    ],
  });
  return { days, view: "session", groups: groupFeedback(drafts, feedback, versions), samples };
}

/** Across academies: counts only (operators, through support). */
export async function operatorFeedbackCounts(days: number): Promise<OperatorFeedbackWire> {
  const since = new Date(Date.now() - days * 86_400_000);
  const orm = await getOrm();
  // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
  const tenants = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  const all: FeedbackGroupWire[] = [];
  for (const t of tenants) {
    const tenantID = toPublicId("tenant", t.tenant_id);
    try {
      const { drafts, feedback, versions } = await academyFeedback(tenantID, since);
      all.push(...groupFeedback(drafts, feedback, versions));
    } catch (e) {
      logError("AI feedback review failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  return { days, view: "operator", groups: mergeGroups(all), samples: [] };
}

const daysOf = (v: unknown) => Math.min(90, Math.max(1, Math.trunc(Number(v ?? 30)) || 30));

/**
 * `GET /assistant/operator/feedback` — inside a spec-046 support session only (the session's
 * academy; the impersonation middleware records the request). An operator outside a session gets
 * `not_found` from the middleware; anyone else `permission_denied`.
 */
export const assistantOperatorFeedback = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/assistant/operator/feedback",
  },
  async (req: { days?: number }): Promise<OperatorFeedbackWire> =>
    guard(async () => {
      const a = getAuthData() as AuthData | null;
      const inSession =
        !!a?.actingFor && !!a.tenantID && new Date(a.actingFor.expiresAt).getTime() > Date.now();
      if (!a || !inSession)
        throw coded.permissionDenied("assistant_support_sessions_only", "support sessions only");
      return sessionFeedback(a, daysOf(req.days));
    }),
);

/**
 * Internal (support's `GET /support/operator/ai/feedback`): counts across academies for a platform
 * operator (roster flag + a second factor, outside a session). Never text, a note or a person.
 */
export const operatorFeedback = api(
  { expose: false, auth: true, method: "POST", path: "/internal/assistant/operator-feedback" },
  async (req: { days?: number }): Promise<OperatorFeedbackWire> =>
    guard(async () => {
      const a = getAuthData() as AuthData | null;
      if (!a?.operator || a.actingFor)
        throw coded.permissionDenied(
          "assistant_platform_operators_only",
          "platform operators only",
        );
      if (!operatorFactorSatisfied(a))
        throw coded.permissionDenied(
          "assistant_operator_factor_required",
          OPERATOR_FACTOR_REQUIRED,
        );
      return operatorFeedbackCounts(daysOf(req.days));
    }),
);
