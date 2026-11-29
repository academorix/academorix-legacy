import type { NationalApi, NationalDifference, NationalOffice } from "../contracts/national";
import { ApiError } from "../core/errors";
import { LEAF_OFFICE, LEAVES, OFFICES } from "./base";
import { caseFigures } from "./cases-data";
import { figuresOf, LATE_BY_LEAF, OFFICE_FIGURES } from "./figures";
import type { FixtureRuntime } from "./runtime";

/*
 * NATIONAL on sample data (boards CcNational, CcNationalAr). Only an official whose reach is the
 * whole jurisdiction may call it: a narrower reach is `permission_denied`, never a cut-down view,
 * because "the authority above its offices" is not a thing a single office has.
 */

export function nationalFixture(rt: FixtureRuntime): NationalApi {
  return {
    getNational: () =>
      rt.read("getNational", () => {
        const caller = rt.caller("national");
        const { world, official } = caller;
        if (!official.all)
          throw new ApiError("permission_denied", "Your reach does not include every office.");
        const offices: NationalOffice[] = OFFICES.map((o) => {
          const f = OFFICE_FIGURES[o];
          const leaves = LEAVES.filter((l) => LEAF_OFFICE[l] === o);
          return {
            officeId: world.officeOf[o].id,
            areaIds: leaves.map((l) => world.areaOf[l].id),
            academies: f.academies,
            scored: f.scored,
            median: f.median,
            bands: { ...f.bands, provisional: f.provisional },
            lateReports: leaves.reduce((n, l) => n + (LATE_BY_LEAF[l] ?? 0), 0),
            correctiveOverdue: f.correctiveOverdue,
            openCases: caseFigures(rt.state, leaves).open,
          };
        });
        const all = figuresOf(LEAVES);
        const sum = (pick: (o: NationalOffice) => number) =>
          offices.reduce((n, o) => n + pick(o), 0);
        const most = (pick: (o: NationalOffice) => number) =>
          offices.reduce((best, o) => (pick(o) > pick(best) ? o : best));
        const differences: NationalDifference[] = [];
        const overdueTotal = sum((o) => o.correctiveOverdue);
        const heavy = most((o) => o.correctiveOverdue);
        if (heavy.correctiveOverdue > 0) {
          const oldest = heavy.officeId === world.officeOf.c.id;
          differences.push({
            level: "warning",
            kind: "overdue_concentrated",
            officeId: heavy.officeId,
            count: heavy.correctiveOverdue,
            total: overdueTotal,
            ...(oldest
              ? { oldest: { due: "2026-10-21", academy: world.academyRef("falcons") } }
              : {}),
          });
        }
        const top = most((o) => o.median);
        differences.push({
          level: "info",
          kind: "highest_median",
          officeId: top.officeId,
          median: top.median,
          scored: top.scored,
          academies: top.academies,
        });
        const unscored = most((o) => o.academies - o.scored);
        differences.push({
          level: "info",
          kind: "not_scored",
          officeId: unscored.officeId,
          count: unscored.academies - unscored.scored,
        });
        return {
          workedOutAt: world.workedOutAt,
          offices,
          total: {
            academies: all.academies,
            scored: all.scored,
            median: all.median,
            bands: { ...all.bands, provisional: all.provisional },
            lateReports: sum((o) => o.lateReports),
            correctiveOverdue: overdueTotal,
            openCases: sum((o) => o.openCases),
          },
          differences,
          organisation: {
            leaders: world.officials
              .filter((o) => o.all && (o.role === "chairman" || o.role === "head_of_licensing"))
              .map((o) => world.officialRef(o.key)),
            federations: world.def.federations,
          },
        };
      }),
  };
}
