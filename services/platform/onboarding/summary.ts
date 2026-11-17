// Academorix file contract:
// Purpose: summary, part of this unit.
// Boundary: what summary declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { shouldAutoOpen, JOURNEY_STEPS, type JourneyId } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { can, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { getOrm } from "./orm";
import {
  arrivalStepsOf,
  findRun,
  toState,
} from "./src/modules/onboarding/services/journey-runs.service";
import { sampleState, type SampleStateWire } from "./sample";

/*
 * `GET /onboarding/summary`: the journeys and the sample state, for gates. Written by hand,
 * listed under `handWritten` in service.declaration.ts: it composes four independent reads, each
 * in its own transaction, run concurrently; a generated query would hold one transaction around
 * all of them. `journeySummary` is also read by internal.ts.
 */

export interface JourneySummaryWire {
  journey: JourneyId;
  runId: string | null;
  status: "not_started" | "in_progress" | "complete";
  nextStep: string | null;
  /** Open the journey before the home screen (a new account's run, not deferred). */
  autoOpen: boolean;
  /**
   * Steps finished, INCLUDING skipped ones (`completed + skipped`). Kept for the mobile cards;
   * new callers read `completed` and `skipped`, because a skipped step is not done.
   */
  done: number;
  /** Steps completed (not skipped). */
  completed: number;
  /** Steps skipped ("later"). */
  skipped: number;
  total: number;
  /** Personal / academy: security was put off ("I'll do it later") — show the reminder item. */
  securityReminder: boolean;
}

export interface OnboardingSummaryWire {
  personal: JourneySummaryWire;
  /** Null unless the caller may set the academy up (`settings.tenant.edit`). */
  academy: JourneySummaryWire | null;
  /**
   * Spec 057 §6.3, the app's per-persona first run. `steps` are the ones the caller's roles call
   * for; `done` / `total` count those only. Auto-opens for a member who has never seen it.
   */
  arrival: ArrivalSummaryWire;
  sample: SampleStateWire;
}

export interface ArrivalSummaryWire extends JourneySummaryWire {
  steps: string[];
}

export async function arrivalSummary(
  a: AuthData & { tenantID: string },
): Promise<ArrivalSummaryWire> {
  const steps = arrivalStepsOf(a);
  const row = await withTenant(await getOrm(), a, (em) => findRun(em, a, "arrival"));
  const s = row ? toState(row) : null;
  const finished = s ? [...s.completed, ...s.skipped] : [];
  return {
    journey: "arrival",
    runId: row?.id ?? null,
    status: s?.status ?? "not_started",
    nextStep: s ? s.currentStep : (steps[0] ?? null),
    autoOpen: !s || shouldAutoOpen(s),
    done: steps.filter((x) => finished.includes(x)).length,
    completed: s ? steps.filter((x) => s.completed.includes(x)).length : 0,
    skipped: s ? steps.filter((x) => s.skipped.includes(x)).length : 0,
    total: steps.length,
    securityReminder: false,
    steps,
  };
}

export async function journeySummary(
  a: { tenantID: string; userID: string },
  journey: JourneyId,
): Promise<JourneySummaryWire> {
  const row = await withTenant(await getOrm(), a, (em) => findRun(em, a, journey));
  const total = JOURNEY_STEPS[journey].length;
  if (!row)
    return {
      journey,
      runId: null,
      status: "not_started",
      nextStep: JOURNEY_STEPS[journey][0] ?? null,
      autoOpen: false,
      done: 0,
      completed: 0,
      skipped: 0,
      total,
      securityReminder: false,
    };
  const s = toState(row);
  const security = s.answers.security;
  return {
    journey,
    runId: row.id,
    status: s.status,
    nextStep: s.currentStep,
    autoOpen: shouldAutoOpen(s),
    done: s.completed.length + s.skipped.length,
    completed: s.completed.length,
    skipped: s.skipped.length,
    total,
    securityReminder:
      // The founder's one journey (academy) carries the security step too.
      journey !== "arrival" && (s.skipped.includes("security") || security?.later === true),
  };
}

export async function summaryFor(
  a: AuthData & { tenantID: string },
): Promise<OnboardingSummaryWire> {
  const [personal, academy, arrival, sample] = await Promise.all([
    journeySummary(a, "personal"),
    can(a, "settings.tenant.edit", null) ? journeySummary(a, "academy") : Promise.resolve(null),
    arrivalSummary(a),
    sampleState(a),
  ]);
  return { personal, academy, arrival, sample };
}

export const onboardingSummary = api(
  { expose: true, auth: true, method: "GET", path: "/onboarding/summary" },
  async (): Promise<OnboardingSummaryWire> => guard(async () => summaryFor(tenantCaller())),
);
