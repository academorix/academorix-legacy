// Academorix file contract:
// Purpose: assistant-facts, part of this unit.
// Boundary: what assistant-facts declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { safety } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { athleteAccess, requireForAthlete } from "../access/athlete-access.policy";
import { isTest } from "../services/footbar-config.service";
import { ConsentRow, SessionRow } from "../../../database/entities/entities";
import { gate } from "../functions/gate.function";
import { getOrm } from "../../../database/orm";

/*
 * The assistant's wearables facts source (ACA-1514): one athlete's STORED session aggregates, for
 * Academorix AI to quote. Internal (expose: false), called by services/academorix/assistant AS THE
 * CALLER, so the same readers as every wearables read decide (access.ts `wearables.view`: the
 * athlete's coaches, guardians, the athlete, console staff); anyone else gets not_found.
 *
 * Refused with a code, before anything is read, unless ALL hold:
 *   1. the wearables module is on for the academy                 wearables_module_off
 *   2. the caller may read this athlete's wearables data          not_found / permission_denied
 *   3. the guardian's Footbar consent is recorded (connect.ts)    wearables_footbar_consent_missing
 *   4. the athlete has an AI "yes" in the Consent Centre (C9)     wearables_ai_consent_missing
 *
 * Rule 1 is the shared module gate's answer (./gate.ts, makeModuleGate; ACA-2890), never a private
 * read: a stored OFF refuses, a global kill switch refuses over an academy's ON, and while config
 * can't be read the shared rules decide (kill switch last known engaged or not known: refused; else
 * the academy's last-known answer; else the catalogue default).
 *
 * What leaves: per session its date, activity, duration, distance, sprints, top sprint speed,
 * shots and the 5-minute splits — the aggregates readmodel/sessions already store. Never the
 * athlete's name or any profile field (Footbar's DOB, height and weight are dropped at import and
 * never stored), never an EPTS stream or request (epts.ts is not read), never a provider token or
 * user id. Numbers are as stored, with their units in the field names.
 */

export const WEARABLES_MODULE_OFF = "Wearables are not turned on for this academy";
export const FOOTBAR_CONSENT_MISSING =
  "Footbar data is not shared with this academy: a guardian has not given the data-sharing consent";
export const WEARABLES_AI_CONSENT_MISSING =
  "This athlete's wearable data is not used by Academorix AI: there is no AI consent for them";

/** At most this many sessions, newest first (a facts snapshot, not an export). */
export const ASSISTANT_FACTS_MAX_SESSIONS = 20;

export interface WearableSplitFact {
  startsAt: string;
  walkM: number;
  runM: number;
  sprintM: number;
}

export interface WearableSessionFact {
  startsAt: string;
  activity: string;
  durationS: number;
  distanceM: number;
  sprintCount: number;
  topSpeedMps: number | null;
  shotCount: number;
  /** The 5-minute splits as stored (walk / run / sprint metres). */
  splits: WearableSplitFact[];
}

export interface WearableAssistantFactsWire {
  /** Only the handle the assistant asked about; never a name. */
  athleteId: string;
  sessions: WearableSessionFact[];
}

/** Pure: one stored session as an assistant fact (the allow-list; nothing else is copied). */
export function sessionFact(s: {
  startsAt: Date;
  activity: string;
  metrics: {
    durationS: number;
    distanceM: number;
    sprintCount: number;
    maxSprintSpeedMps: number | null;
    shotCount: number;
    splits?: readonly { startsAt: string; walkM: number; runM: number; sprintM: number }[] | null;
  };
}): WearableSessionFact {
  return {
    startsAt: s.startsAt.toISOString(),
    activity: s.activity,
    durationS: s.metrics.durationS,
    distanceM: s.metrics.distanceM,
    sprintCount: s.metrics.sprintCount,
    topSpeedMps: s.metrics.maxSprintSpeedMps,
    shotCount: s.metrics.shotCount,
    splits: (s.metrics.splits ?? []).map((x) => ({
      startsAt: x.startsAt,
      walkM: x.walkM,
      runM: x.runM,
      sprintM: x.sprintM,
    })),
  };
}

/** The module gate (the shared gate, ./gate.ts) and safety's AI consent, read as the caller. */
interface AssistantFactsGates {
  moduleOn(tenantId: string): Promise<boolean>;
  aiConsent(athleteId: string): Promise<boolean>;
}

const REAL_GATES: AssistantFactsGates = {
  moduleOn: (tenantId) => gate.moduleOn("wearables", tenantId),
  aiConsent: async (athleteId) =>
    (await safety.aiConsents({ athleteIds: [athleteId] })).allowed.includes(athleteId),
};

let gatesOverride: Partial<AssistantFactsGates> | null = null;
/** Tests only: answer the module and AI-consent gates without config / safety. */
export function setAssistantFactsGatesForTests(g: Partial<AssistantFactsGates> | null): void {
  if (!isTest()) throw new Error("setAssistantFactsGatesForTests is for tests only");
  gatesOverride = g;
}

export const wearableAssistantFacts = api(
  { expose: false, auth: true, method: "POST", path: "/internal/wearables/assistant-facts" },
  async (req: { athleteId: string; limit?: number }): Promise<WearableAssistantFactsWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("athlete", req.athleteId);
      const g = { ...REAL_GATES, ...gatesOverride };
      // 1. The module: a source that does not exist while it is off. The shared gate never
      // throws; a test's injected answer that throws is off.
      if (!(await g.moduleOn(a.tenantID).catch(() => false)))
        throw coded.failedPrecondition("wearables_module_off", WEARABLES_MODULE_OFF);
      const limit = Math.max(
        1,
        Math.min(
          ASSISTANT_FACTS_MAX_SESSIONS,
          Math.trunc(req.limit ?? ASSISTANT_FACTS_MAX_SESSIONS),
        ),
      );
      const orm = await getOrm();
      await withTenant(orm, a, async (em) => {
        // 2. The readers of every wearables read (an outsider learns nothing, not even consent).
        await requireForAthlete(a, "wearables.view", await athleteAccess(em, req.athleteId));
        // 3. The guardian's "Share Footbar data with <academy>" consent, still standing.
        const consent = await em.findOne(ConsentRow, {
          athleteId: req.athleteId as never,
          provider: "footbar",
          revokedAt: null,
        });
        if (!consent)
          throw coded.failedPrecondition(
            "wearables_footbar_consent_missing",
            FOOTBAR_CONSENT_MISSING,
          );
      });
      // 4. The athlete's AI consent, read from safety on every call (a withdrawal applies to the
      // very next request), before any session is read; a failed read is a "no".
      if (!(await g.aiConsent(req.athleteId).catch(() => false)))
        throw coded.failedPrecondition(
          "wearables_ai_consent_missing",
          WEARABLES_AI_CONSENT_MISSING,
        );
      const sessions = await withTenant(orm, a, (em) =>
        em.find(
          SessionRow,
          { athleteId: req.athleteId as never },
          { orderBy: { startsAt: "desc" }, limit },
        ),
      );
      return { athleteId: req.athleteId, sessions: sessions.map(sessionFact) };
    }),
);
