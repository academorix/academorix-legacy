import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";
import { coded } from "#lib/errors";
import { error as logError, warn } from "encore.dev/log";
import { ai, config, identity, notifications } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs } from "#lib/synthetic-auth";
import { profileOf } from "../../chat/functions/profile.function";
import {
  capabilityDef,
  systemPrompt,
  userPrompt,
  type AssistantLocale,
} from "../../capabilities/functions/capabilities.function";
import { checkDraft } from "../../capabilities/functions/checks.function";
import {
  coachDayContext,
  familyWeekContext,
  type BuiltContext,
} from "../../assistant/functions/context.function";
import { saveDraft } from "../../drafts/actions/drafts.action";
import {
  AssistantWorkflowOptInRow,
  AssistantWorkflowRunRow,
} from "../../../database/entities/entities";
import { callerIsMinorAthlete } from "../../ai_consent/functions/minors.function";
import { getOrm } from "../../../database/orm";
import { aiPermits } from "../../sidekick/actions/permissions.action";
import { residencyRefusal } from "../../ai_consent/functions/policy/residency-api";
import {
  eligible,
  hasSomethingToSay,
  isWorkflowKind,
  periodKey,
  WORKFLOW_CAPABILITY,
  WORKFLOW_FLAG,
  WORKFLOW_PURPOSE,
  workflowIntents,
  type SkipReason,
  type WorkflowKind,
} from "../functions/rules.function";

/*
 * The scheduled AI workflow runner (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 9). For one
 * workflow: every academy with someone opted in → only if that academy's `ai.workflows.*` flag is
 * on (off everywhere by default: no row, no read, no model call) → each opted-in member:
 *
 *   1. claim the period's run row (unique per academy × workflow × member × period): a second
 *      run in the same period finds it taken and sends nothing;
 *   2. the member's real AuthData from identity (C10; null → `not_member`);
 *   3. still eligible by their own grants (staff for the brief, guardian for the weekly summary),
 *      never an athlete under 18 (`minor`), AI on for the academy (`ai_off`);
 *   4. the allow-listed facts as the member (context.ts: consented children only); nothing to
 *      say → no model call;
 *   5. one engine call as the member (kill switch, academy switch, cap, redaction, metering as
 *      `workflow.<kind>`), the output checks (regenerated once, then held: nothing sent);
 *   6. the checked text kept as the member's AI draft and delivered: the inbox row holds it, the
 *      push only says it is ready (rules.ts `workflowIntents`, no child named).
 */

type Caller = AuthData & { tenantID: string; userID: string };

const SYSTEM = "Academorix AI workflows";

const BUILD: Record<WorkflowKind, (now: Date, a: Caller) => Promise<BuiltContext>> = {
  coach_brief: (now, a) => coachDayContext(now, a),
  family_weekly: (now, a) => familyWeekContext(now, a),
};

const TASK: Record<WorkflowKind, "coach.brief" | "family.week"> = {
  coach_brief: "coach.brief",
  family_weekly: "family.week",
};

const asLocale = (v: string): AssistantLocale => (v === "ar" || v === "ru" ? v : "en");

/** The academy's flag for this workflow (tenant-overridable; read as the academy, no user). */
async function academyFlagOn(tenantId: string, kind: WorkflowKind): Promise<boolean> {
  try {
    const r = await config.capabilityFlag(
      { key: WORKFLOW_FLAG[kind] },
      { authData: authAs({ tenantID: tenantId, name: SYSTEM }) },
    );
    return r.on;
  } catch {
    return false; // fail closed
  }
}

/** Claim the period's run; null when it was already claimed (a re-run sends nothing). */
async function claim(
  tenantId: string,
  kind: WorkflowKind,
  userId: string,
  period: string,
): Promise<string | null> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const id = newPublicId("aiWorkflowRun");
    const now = new Date();
    const res = await em.execute<{ id: string }[]>(
      `INSERT INTO assistant_workflow_runs
         (id, tenant_id, kind, subject_id, period_key, status, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?, ?::uuid, ?, 'pending', ?, ?)
       ON CONFLICT (tenant_id, kind, subject_id, period_key) DO NOTHING
       RETURNING id::text AS id`,
      [
        fromPublicId("aiWorkflowRun", id),
        fromPublicId("tenant", tenantId),
        kind,
        fromPublicId("user", userId),
        period,
        now,
        now,
      ],
    );
    return res.length ? id : null;
  });
}

async function settle(
  tenantId: string,
  runId: string,
  o: {
    status: "sent" | "skipped" | "failed";
    reason?: SkipReason | "error" | null;
    draftId?: string | null;
    callId?: string | null;
  },
) {
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const r = await em.findOne(AssistantWorkflowRunRow, { id: runId });
    if (!r) return;
    em.assign(r, {
      status: o.status,
      reason: o.reason ?? null,
      draftId: o.draftId ?? null,
      callId: o.callId ?? null,
      updatedAt: new Date(),
    });
    await em.flush();
  });
}

/** The engine's refusals that mean "AI is off / out of credit here": skipped, not failed. */
const aiUnavailable = (e: unknown) =>
  e instanceof APIError && (e.code === "failed_precondition" || e.code === "resource_exhausted");

export interface RunOutcome {
  status: "sent" | "skipped" | "failed" | "already";
  reason?: string | null;
}

/** One opted-in member for one period. Never throws (a failure is recorded on the run). */
export async function runForMember(
  kind: WorkflowKind,
  tenantId: string,
  optIn: { userId: string; locale: string },
  now: Date,
): Promise<RunOutcome> {
  const period = periodKey(kind, now);
  const runId = await claim(tenantId, kind, optIn.userId, period);
  if (!runId) return { status: "already" };
  const skip = async (reason: SkipReason): Promise<RunOutcome> => {
    await settle(tenantId, runId, { status: "skipped", reason });
    return { status: "skipped", reason };
  };
  try {
    // ACA-2747: the academy's data region before any read or model call (aiResidencyVerdict).
    // The region is the academy's, so the check needs no member identity.
    if (await residencyRefusal(authAs({ tenantID: tenantId, name: SYSTEM }), "workflow"))
      return await skip("residency");
    const { authData } = await identity.memberAuthData({
      tenantId,
      userId: optIn.userId,
      purpose: WORKFLOW_PURPOSE[kind],
    });
    if (!authData?.tenantID) return await skip("not_member");
    const a = authData as Caller;
    if (!eligible(kind, profileOf(a))) return await skip("not_eligible");
    // AI permissions (plan §14; flag off = allowed): the same check as every other AI surface.
    if (!(await aiPermits(a, "briefs.scheduled"))) return await skip("not_permitted");
    if (await callerIsMinorAthlete(a)) return await skip("minor");
    if (!(await ai.availability({ authData: a })).on) return await skip("ai_off");
    const ctx = await BUILD[kind](now, a);
    if (!hasSomethingToSay(kind, ctx.facts)) return await skip("nothing_to_say");
    const locale = asLocale(optIn.locale);
    const def = capabilityDef(TASK[kind]);
    const prompt = userPrompt(def.task, ctx, null);
    const generate = () =>
      ai.generate(
        {
          capability: WORKFLOW_CAPABILITY[kind],
          system: systemPrompt(locale),
          prompt,
          maxOutputTokens: def.maxOutputTokens,
          contextRecords: ctx.records,
        },
        { authData: a },
      );
    let res = await generate();
    let checks = checkDraft(res.text, prompt, locale, 1);
    if (!checks.pass) {
      res = await generate();
      checks = checkDraft(res.text, prompt, locale, 2);
    }
    const draftId = await saveDraft(a, {
      capability: WORKFLOW_CAPABILITY[kind],
      subjectKind: null,
      subjectId: null,
      locale,
      status: checks.pass ? "generated" : "held",
      content: checks.pass ? res.text : "",
      checks,
      model: res.model,
      callId: res.id,
    });
    if (!checks.pass) {
      await settle(tenantId, runId, {
        status: "skipped",
        reason: "held",
        draftId,
        callId: res.id,
      });
      return { status: "skipped", reason: "held" };
    }
    await notifications.emitIntents(
      {
        intents: workflowIntents({
          kind,
          recipientUserId: a.userID,
          locale,
          periodKey: period,
          draftId,
          text: res.text,
        }),
      },
      { authData: authAs({ tenantID: tenantId, name: SYSTEM }) },
    );
    await settle(tenantId, runId, { status: "sent", draftId, callId: res.id });
    return { status: "sent" };
  } catch (e) {
    if (aiUnavailable(e)) return skip("ai_off");
    warn("ai workflow run failed", {
      kind,
      error: e instanceof APIError ? e.code : e instanceof Error ? e.name : "error",
    });
    await settle(tenantId, runId, { status: "failed", reason: "error" }).catch(() => undefined);
    return { status: "failed", reason: "error" };
  }
}

/** One workflow across every academy that has someone opted in (flag checked per academy). */
export async function runWorkflowAt(
  kind: WorkflowKind,
  now: Date,
): Promise<{ academies: number; sent: number; skipped: number; failed: number }> {
  const orm = await getOrm();
  // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
  const tenants = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  const out = { academies: 0, sent: 0, skipped: 0, failed: 0 };
  for (const t of tenants) {
    const tenantId = toPublicId("tenant", t.tenant_id);
    try {
      const optIns = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.find(AssistantWorkflowOptInRow, { kind }, { orderBy: { createdAt: "asc" } }),
      );
      // Off (the default): nothing is read and no model is called for this academy.
      if (!optIns.length || !(await academyFlagOn(tenantId, kind))) continue;
      out.academies++;
      for (const o of optIns) {
        const r = await runForMember(kind, tenantId, { userId: o.userId, locale: o.locale }, now);
        if (r.status === "sent") out.sent++;
        else if (r.status === "skipped") out.skipped++;
        else if (r.status === "failed") out.failed++;
      }
    } catch (e) {
      logError("ai workflow failed for an academy", {
        kind,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  return out;
}

/** Internal: run one workflow now (operators and tests; the crons call the daily / weekly ones). */
export const runAssistantWorkflow = api(
  { expose: false, method: "POST", path: "/internal/assistant/workflows/run" },
  async (req: {
    kind: string;
    at?: string;
  }): Promise<{ academies: number; sent: number; skipped: number; failed: number }> => {
    if (!isWorkflowKind(req.kind))
      throw coded.invalidArgument("assistant_unknown_workflow", "unknown workflow");
    const now = req.at ? new Date(req.at) : new Date();
    if (Number.isNaN(now.getTime()))
      throw coded.invalidArgument("assistant_at_must_be_date", "at must be a date");
    return runWorkflowAt(req.kind, now);
  },
);

/** Cron: the coach morning brief (opted-in coaches in academies with the flag on). */
export const runCoachBriefDaily = api(
  { expose: false, method: "POST", path: "/internal/assistant/workflows/coach-brief-daily" },
  async () => runWorkflowAt("coach_brief", new Date()),
);

/** Cron: the family weekly summary (opted-in guardians in academies with the flag on). */
export const runFamilyWeekly = api(
  { expose: false, method: "POST", path: "/internal/assistant/workflows/family-weekly" },
  async () => runWorkflowAt("family_weekly", new Date()),
);
