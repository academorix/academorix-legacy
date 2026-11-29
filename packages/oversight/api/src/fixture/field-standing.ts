import { ACADEMY_STANDING, type AcademyKey, type AcademyStanding } from "./base";
import { openFindingsOf, type FieldState } from "./field-data";
import { allInspections, type InspectionRecord, type StoredInspection } from "./inspections-data";

/*
 * How an academy stands once the demo's visits and decisions are counted: a report sent from a
 * visit closes the findings it found met and opens the ones it recorded, an accepted corrective
 * action closes its finding, and the visit becomes the academy's last inspection.
 */

type State = FieldState & {
  plannedInspections: readonly StoredInspection[];
  shows?: { firstRun: boolean };
};

/** The academy's standing with its open findings as they are now. */
export function standingNow(state: State, academy: AcademyKey): AcademyStanding {
  return {
    ...ACADEMY_STANDING[academy],
    findings: openFindingsOf(state, allInspections(state), academy),
  };
}

/** The last visit made to an academy, the demo's included, or `null`. */
export function lastInspectionNow(state: State, academy: AcademyKey): InspectionRecord | null {
  const done = allInspections(state).filter((i) => i.academy === academy && i.status === "done");
  return done[done.length - 1] ?? null;
}
