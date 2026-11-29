import type { ScoreGuide, ScoreGuideApi } from "../contracts/score-guide";
import { ApiError } from "../core/errors";
import {
  GATE_FOUND_ON,
  HISTORY_MONTHS,
  PACK,
  SCORE_HISTORY,
  SELF_DECLARED,
  STANDARDS,
} from "./academies-data";
import { ACADEMY_KEYS, PILLAR_POINTS, PILLARS, type AcademyKey } from "./base";
import { lastInspectionNow } from "./field-standing";
import { figuresOf } from "./figures";
import { academyInReach, inReach, sumFindings } from "./reach";
import type { FixtureRuntime } from "./runtime";

/*
 * SCORE GUIDE on sample data (boards CcScoreMap*). The pillars, weights, gates and bands are the
 * pack's and the sample world's; the worked examples are the boards' own numbers, sent as
 * examples (spec section 5).
 */

export function scoreGuideFixture(rt: FixtureRuntime): ScoreGuideApi {
  return {
    getScoreGuide: ({ academyId } = {}) =>
      rt.read("getScoreGuide", (): ScoreGuide => {
        const caller = rt.caller("academies");
        const { world, official } = caller;
        const a = academyId
          ? academyInReach(caller, academyId)
          : (world.academies.find((x) => x.score !== null && inReach(caller, x)) ??
            (() => {
              throw new ApiError("not_found", "Not found.");
            })());
        const points = PILLAR_POINTS[a.key]?.points ?? null;
        const f = figuresOf(official.leaves);
        const last = lastInspectionNow(rt.state, a.key);
        const gates = STANDARDS.filter((s) => s.gate).map((s) => s.key);
        const failedKey = ACADEMY_KEYS.find(
          (k) => PILLAR_POINTS[k]?.gate && inReach(caller, world.academy(k)),
        ) as AcademyKey | undefined;
        const failed = failedKey ? world.academy(failedKey) : null;
        const portal = world.academy("football_portal");
        const falcons = world.academy("falcons");
        const swim = world.academy("swim_new");
        return {
          pack: {
            version: PACK.version,
            inForceFrom: PACK.inForceFrom,
            name: world.def.law.pack,
            standards: STANDARDS.length,
            gates: gates.length,
          },
          academy: {
            ref: { id: a.id, name: a.name },
            band: a.band,
            score: a.score,
            licence: {
              status: a.licence.status,
              validTo: a.licence.validTo,
              number: a.licence.number,
            },
            sports: a.sports,
            areaIds: [...new Set([a.areaId, ...a.branches.map((b) => b.areaId)])],
            ...(last
              ? { lastInspection: { date: last.date, findings: sumFindings(last.findings ?? {}) } }
              : {}),
          },
          pillars: PILLARS.map((p, i) => ({
            key: p.key,
            weight: p.weight,
            standards: STANDARDS.filter((s) => s.pillar === p.key).map((s) => ({
              key: s.key,
              gate: s.gate,
            })),
            points: points ? points[i]! : null,
          })),
          gates: {
            standards: gates,
            failed:
              failed && failedKey
                ? {
                    academy: { id: failed.id, name: failed.name },
                    found: GATE_FOUND_ON[failedKey] ?? "2026-10-21",
                    score: failed.score ?? 0,
                    until: failed.licence.date,
                  }
                : null,
          },
          bands: [
            { band: "meets", from: 70, academies: f.bands.meets },
            { band: "improving", from: 50, to: 69, academies: f.bands.improving },
            { band: "below", to: 50, academies: f.bands.below },
            { band: "provisional", academies: f.provisional },
          ],
          computation: {
            rate: {
              standard: "people.first_aid",
              met: 13,
              of: 14,
              pct: 92.9,
              floor: 85,
              target: 100,
              ratio: 0.53,
              weight: 4,
              points: 2.1,
            },
            pillar: {
              key: "people",
              parts: [
                { standard: "people.background_check", points: 6 },
                { standard: "people.coaching_licence", points: 4 },
                { standard: "people.first_aid", points: 2.1 },
                { standard: "people.coach_register", points: 3 },
                { standard: "people.head_coach_level", points: 2 },
              ],
              total: 17.1,
              weight: 20,
            },
            total: { exact: 85.9, shown: 86 },
          },
          history: (SCORE_HISTORY[a.key] ?? []).map((score, i) => ({
            month: HISTORY_MONTHS[i]!,
            score,
            ...(HISTORY_MONTHS[i] === PACK.inForceFrom ? { packChange: PACK.version } : {}),
          })),
          verified: {
            academy: { id: portal.id, name: portal.name },
            selfDeclaredItems: SELF_DECLARED.football_portal?.items ?? 0,
            worth: SELF_DECLARED.football_portal?.points ?? 0,
            examples: [
              {
                standard: "licensing.insurance",
                state: "self_declared",
                points: 0.5,
                on: "2026-10-02",
              },
              {
                standard: "licensing.trade_licence",
                state: "verified",
                points: 1,
                on: "2026-11-13",
              },
            ],
          },
          publication: {
            afterDays: 90,
            reviewDays: 14,
            window: { from: "2027-01-01", to: "2027-01-14", quarterTo: "2026-12-31" },
            publicFrom: "2027-01-15",
            firstScoreExample:
              swim.band === "provisional"
                ? { academy: { id: swim.id, name: swim.name }, on: "2026-12-14" }
                : null,
          },
          hardCases: {
            tooFew: {
              academy: { id: falcons.id, name: falcons.name },
              answers: 12,
              needed: 20,
              pillars: [
                { key: "licensing", points: 11, weight: 15 },
                { key: "people", points: 13, weight: 20 },
                { key: "safeguarding", points: 12, weight: 20 },
                { key: "health_safety", points: 5, weight: 15 },
                { key: "facilities", points: 4, weight: 10 },
                { key: "financial", points: 4, weight: 10 },
                { key: "family", points: null, weight: 10 },
              ],
              points: 49,
              of: 90,
              score: 54,
            },
            gateOverScore: {
              score: 74,
              band: "below",
              lapsedOn: "2026-11-01",
              standard: "licensing.insurance",
            },
          },
        };
      }),
  };
}
