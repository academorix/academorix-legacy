import type { CompareApi, CompareColumn, CompareSportStandard } from "../../contracts/compare";
import { COMPARE_MAX } from "../../contracts/compare";
import { ApiError } from "../errors";
import { LICENCE_CONDITIONS, PACK, SURVEY } from "./academies-data";
import { ratioOf } from "./academy-record";
import { lastInspectionNow, standingNow } from "./field-standing";
import { nextInspectionOf } from "./inspections-data";
import { privacyFor } from "./privacy";
import { academyInitials, academyInReach, sumFindings } from "./reach";
import type { FixtureRuntime } from "./runtime";
import { pillarsOf, staffMembers } from "./academies";
import type { WorldAcademy } from "./world";

/*
 * COMPARE on sample data (board CcCompare). Every academy is found through `academyInReach`
 * first, so one outside the caller's reach is `not_found` like one that does not exist.
 */

const FAMILY_NEEDED = 20;

export function compareFixture(rt: FixtureRuntime): CompareApi {
  return {
    getCompare: ({ academyIds }) =>
      rt.read("getCompare", () => {
        const caller = rt.caller("academies");
        const { world } = caller;
        const ids = [...new Set(academyIds)];
        if (ids.length < 1 || ids.length > COMPARE_MAX)
          throw new ApiError("invalid_argument", `Compare 1 to ${COMPARE_MAX} academies.`, [
            { field: "academyIds", message: `1 to ${COMPARE_MAX}` },
          ]);
        // Every one is checked before any is read: a single outside reach refuses the call.
        const academies: WorldAcademy[] = ids.map((id) => academyInReach(caller, id));
        const p = privacyFor(world.profile);
        const columns: CompareColumn[] = academies.map((a) => {
          const standing = standingNow(rt.state, a.key);
          const last = lastInspectionNow(rt.state, a.key);
          const next = nextInspectionOf(rt.state, a.key, caller.official.can.planInspections);
          const members = staffMembers(world, a);
          const ratio = ratioOf(a);
          const survey = SURVEY[a.key];
          const pillars = pillarsOf(a);
          const incidents = standing.incidents12Months;
          const tooFewFamily = Boolean(survey && survey.answers < FAMILY_NEEDED);
          const scored = pillars?.filter((x) => !(tooFewFamily && x.key === "family"));
          const points = scored?.reduce((n, x) => n + x.points, 0) ?? 0;
          const weight = scored?.reduce((n, x) => n + x.weight, 0) ?? 0;
          return {
            academy: { id: a.id, name: a.name },
            initials: academyInitials(a.name.en),
            areaIds: [...new Set([a.areaId, ...a.branches.map((b) => b.areaId)])],
            sports: a.sports,
            athletes: a.athletes === null ? null : p.count(a.athletes),
            band: a.band,
            score: a.score,
            pillars: pillars
              ? pillars.map((x) => (tooFewFamily && x.key === "family" ? { ...x, points: 0 } : x))
              : null,
            ...(tooFewFamily && scored && weight
              ? {
                  spread: {
                    pillar: "family" as const,
                    points,
                    of: weight,
                    score: Math.round((points / weight) * 100),
                  },
                }
              : {}),
            licence: {
              status: a.licence.status,
              validTo: a.licence.validTo,
              conditions: (LICENCE_CONDITIONS[a.key] ?? []).map((c) => ({
                key: c.key,
                params: c.params,
              })),
            },
            staff: standing.staff
              ? {
                  verified: standing.staff.fullyVerified,
                  of: standing.staff.total,
                  rate: p.rate(standing.staff.fullyVerified, standing.staff.total),
                  inReview: members.filter((m) =>
                    Object.values(m.credentials).some((c) => c.status === "in_review"),
                  ).length,
                }
              : null,
            safety: {
              ratio: ratio
                ? {
                    rate: p.rate(ratio.within, ratio.sessions, 1),
                    sessions: ratio.sessions,
                    alertOpen: ratio.within / ratio.sessions < 0.95,
                  }
                : null,
              signedOff: p.rate(Math.round(incidents * 0.94), incidents),
            },
            findings: {
              open: standing.findings,
              openTotal: sumFindings(standing.findings),
              correctiveOverdue: standing.correctiveOverdue ?? 0,
            },
            lastInspection: last
              ? { date: last.date, kind: last.kind, findings: sumFindings(last.findings ?? {}) }
              : null,
            nextInspection: next ? { date: next.date, time: next.time, kind: next.kind } : null,
            family: survey ? { ...survey, needed: FAMILY_NEEDED } : null,
          };
        });
        const standards: CompareSportStandard[] = [];
        for (const [key, sport] of [
          ["pool_checks", "swimming"],
          ["apparatus_checks", "gymnastics"],
        ] as const) {
          if (!academies.some((a) => a.sports.includes(sport))) continue;
          standards.push({
            key,
            sport,
            status: Object.fromEntries(
              academies.map((a) => [
                a.id,
                a.sports.includes(sport)
                  ? { status: "met" as const }
                  : { status: "not_applicable" as const },
              ]),
            ),
          });
        }
        return {
          pack: { version: PACK.version },
          workedOutAt: world.workedOutAt,
          columns,
          sportStandards: standards,
          room: COMPARE_MAX - columns.length,
        };
      }),
  };
}
