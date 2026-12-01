import { fromPublicId, newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { ai, config, development, identity, notifications, people, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs } from "#lib/synthetic-auth";
import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent.function";
import { logAiAccess } from "../../assistant/services/ai-access-log.service";
import { profileOf } from "../../chat/functions/profile.function";
import { progressFacts } from "../../agent/functions/family-rule.function";
import {
  systemPrompt,
  userPrompt,
  type AssistantLocale,
} from "../../capabilities/functions/capabilities.function";
import { checkDraft } from "../../capabilities/functions/checks.function";
import { athleteContext, type BuiltContext } from "../../assistant/functions/context.function";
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
  coachesOf,
  isTermKey,
  TERM_REPORT_CAPABILITY,
  TERM_REPORT_KIND,
  TERM_REPORT_PURPOSE,
  TERM_REPORT_TASK,
  TERM_REPORTS_FLAG,
  termIntents,
  termPeriod,
} from "../functions/term-reports-rule.function";
import { coded } from "#lib/errors";

/*
 * Term report drafts (plan ai-full-scope §11, phases plan item 9; pure rules in
 * term-reports-rule.ts). Operator-triggered for one academy and term — no cron — and only while
 * the academy's `ai.workflows.termReports` flag is on (off everywhere: the run reads nothing and
 * calls no model).
 *
 * For each coach of an active team (team snapshots from tenancy) who opted in to term report
 * drafts (an `assistant_workflow_optins` row of kind `term_report`, default off — DPIA addendum
 * row 6; a coach without one gets nothing: no read, no model call, no credit):
 *   1. the coach's real AuthData from identity (C10, purpose `ai.workflow.term_report`, read-only);
 *      still staff, not an athlete under 18, AI on for the academy, their AI permissions allow
 *      athlete drafts;
 *   2. the rosters of the teams they coach, AS THE COACH; only athletes with AI consent (C9);
 *   3. per athlete: claim the run row (academy × term report × athlete × term + coach — a re-run
 *      writes nothing), the allow-listed facts as the coach (context.ts `athleteContext` +
 *      goals' kinds and pace), one engine call as the coach (`workflow.term-report`: kill switch,
 *      academy switch, credits, redaction, metering), the output checks (regenerated once, then
 *      held), the family access-log line;
 *   4. the text kept as the COACH's AI draft (subject = the athlete) — never sent to a family;
 *   5. one "ready to review" notification to the coach: the push names no child.
 */

type Caller = AuthData & { tenantID: string; userID: string };

const SYSTEM = "Academorix AI workflows";
const MAX_TERM_ATHLETES = 120;

const asLocale = (v: string | undefined): AssistantLocale => (v === "ar" || v === "ru" ? v : "en");

export interface TermRunResult {
  /** "off" when the academy's flag is off (nothing read, no model call). */
  status: "ran" | "off";
  coaches: number;
  drafted: number;
  held: number;
  skipped: number;
  already: number;
  failed: number;
}

const empty = (status: TermRunResult["status"]): TermRunResult => ({
  status,
  coaches: 0,
  drafted: 0,
  held: 0,
  skipped: 0,
  already: 0,
  failed: 0,
});

async function flagOn(tenantId: string): Promise<boolean> {
  try {
    return (
      await config.capabilityFlag(
        { key: TERM_REPORTS_FLAG },
        { authData: authAs({ tenantID: tenantId, name: SYSTEM }) },
      )
    ).on;
  } catch {
    return false; // fail closed
  }
}

/** Claim one athlete's draft for this term and coach; null when already claimed. */
async function claim(
  tenantId: string,
  athleteId: string,
  termKey: string,
  coachUserId: string,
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
        TERM_REPORT_KIND,
        fromPublicId("athlete", athleteId),
        termPeriod(termKey, fromPublicId("user", coachUserId)),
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
    reason?: string | null;
    draftId?: string;
    callId?: string;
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

/**
 * One coach's term: drafts for the consented athletes on the teams they coach. `a` is the coach's
 * own AuthData (identity's member AuthData in the run; tests pass the coach directly).
 */
/** Where the roster and the facts come from (the services, as the coach); tests pass stubs. */
export interface TermReportSources {
  roster(a: Caller, teamId: string): Promise<string[]>;
  facts(a: Caller, athleteId: string): Promise<BuiltContext>;
}

const SERVICES: TermReportSources = {
  roster: (a, teamId) =>
    people
      .teamRoster({ teamId }, { authData: a })
      .then((r) => r.roster.map((x) => x.athleteId))
      .catch(() => []),
  facts: async (a, athleteId) => {
    const ctx = await athleteContext(athleteId, a);
    const goals = await development.athleteGoals({ athleteId }, { authData: a }).catch(() => null);
    return {
      ...ctx,
      facts: {
        ...(ctx.facts as Record<string, unknown>),
        goals: goals ? progressFacts({ firstName: "", age: null }, null, goals).goals : [],
      },
    };
  },
};

/** The coach's own term report opt-in here (DPIA addendum row 6), or null. */
async function termOptIn(a: Caller): Promise<{ locale: string } | null> {
  return withTenant(await getOrm(), a, (em) =>
    em.findOne(AssistantWorkflowOptInRow, { userId: a.userID, kind: TERM_REPORT_KIND }),
  );
}

export async function termReportsForCoach(
  a: Caller,
  teamIds: readonly string[],
  termKey: string,
  sources: TermReportSources = SERVICES,
): Promise<Omit<TermRunResult, "status" | "coaches">> {
  const out = { drafted: 0, held: 0, skipped: 0, already: 0, failed: 0 };
  // No opt-in, nothing: no read, no model call, no credit. Drafts use the opt-in's language.
  const optIn = await termOptIn(a);
  if (!optIn) return { ...out, skipped: 1 };
  const locale = asLocale(optIn.locale);
  if (!profileOf(a).staff || (await callerIsMinorAthlete(a))) return { ...out, skipped: 1 };
  if (!(await aiPermits(a, "athletes.drafts"))) return { ...out, skipped: 1 };
  if (!(await ai.availability({ authData: a })).on) return { ...out, skipped: 1 };
  // ACA-2747: the academy's data region before any read or model call (aiResidencyVerdict).
  if (await residencyRefusal(a, "workflow")) return { ...out, skipped: 1 };
  const rosters = await Promise.all(teamIds.map((teamId) => sources.roster(a, teamId)));
  const ids = [...new Set(rosters.flat())].slice(0, MAX_TERM_ATHLETES);
  const allowed = ids.length ? await aiAllowedAthletes(ids, a) : new Set<string>();
  for (const athleteId of ids) {
    if (!allowed.has(athleteId)) continue; // C9: no consent, no read, no draft
    const runId = await claim(a.tenantID, athleteId, termKey, a.userID);
    if (!runId) {
      out.already++;
      continue;
    }
    try {
      const ctx = await sources.facts(a, athleteId);
      const prompt = userPrompt(TERM_REPORT_TASK, ctx, null);
      const generate = () =>
        ai.generate(
          {
            capability: TERM_REPORT_CAPABILITY,
            system: systemPrompt(locale),
            prompt,
            maxOutputTokens: 700,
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
        capability: TERM_REPORT_CAPABILITY,
        subjectKind: "athlete",
        subjectId: athleteId,
        locale,
        status: checks.pass ? "generated" : "held",
        content: checks.pass ? res.text : "",
        checks,
        model: res.model,
        callId: res.id,
      });
      await logAiAccess(a, [athleteId], "term_report");
      await settle(a.tenantID, runId, {
        status: checks.pass ? "sent" : "skipped",
        reason: checks.pass ? null : "held",
        draftId,
        callId: res.id,
      });
      if (checks.pass) out.drafted++;
      else out.held++;
    } catch (e) {
      warn("term report draft failed", {
        error: e instanceof APIError ? e.code : e instanceof Error ? e.name : "error",
      });
      await settle(a.tenantID, runId, { status: "failed", reason: "error" }).catch(() => undefined);
      out.failed++;
    }
  }
  if (out.drafted > 0)
    await notifications.emitIntents(
      { intents: termIntents({ coachUserId: a.userID, termKey, count: out.drafted, locale }) },
      { authData: authAs({ tenantID: a.tenantID, name: SYSTEM }) },
    );
  return out;
}

/**
 * One academy and term: every coach of an active team who opted in (flag checked first); each
 * coach's drafts are written in the language of their own opt-in.
 */
export async function runTermReports(tenantId: string, termKey: string): Promise<TermRunResult> {
  if (!(await flagOn(tenantId))) return empty("off");
  const { teams } = await tenancy.structureTeams({
    authData: authAs({ tenantID: tenantId, name: SYSTEM }),
  });
  const result = empty("ran");
  // The coaches who asked for term report drafts here: nobody else is even looked up
  // (termReportsForCoach checks the coach's own opt-in again).
  const optedIn = new Set(
    (
      await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.find(AssistantWorkflowOptInRow, { kind: TERM_REPORT_KIND }),
      )
    ).map((o) => o.userId as string),
  );
  for (const [userId, teamIds] of coachesOf(teams)) {
    result.coaches++;
    if (!optedIn.has(userId)) {
      result.skipped++; // no opt-in: nothing read, no model call
      continue;
    }
    try {
      const { authData } = await identity.memberAuthData({
        tenantId,
        userId,
        purpose: TERM_REPORT_PURPOSE,
      });
      if (!authData?.tenantID) {
        result.skipped++;
        continue;
      }
      const r = await termReportsForCoach(authData as Caller, teamIds, termKey);
      result.drafted += r.drafted;
      result.held += r.held;
      result.skipped += r.skipped;
      result.already += r.already;
      result.failed += r.failed;
    } catch (e) {
      warn("term reports failed for a coach", { error: e instanceof Error ? e.name : "error" });
      result.failed++;
    }
  }
  return result;
}

/**
 * Internal, operator-triggered (no cron): draft one academy's term reports for its coaches.
 * Off unless the academy's `ai.workflows.termReports` flag is on; only coaches who opted in.
 */
export const runAssistantTermReports = api(
  { expose: false, method: "POST", path: "/internal/assistant/workflows/term-reports" },
  async (req: { tenantId: string; termKey: string }): Promise<TermRunResult> => {
    if (!tryFromPublicId("tenant", req.tenantId))
      throw coded.invalidArgument("assistant_unknown_academy", "unknown academy");
    if (!isTermKey(req.termKey))
      throw coded.invalidArgument(
        "assistant_termkey_looks_like_2026_t1_or_2026",
        "termKey looks like 2026-T1 or 2026-autumn",
      );
    return runTermReports(req.tenantId, req.termKey);
  },
);
