import type {
  AcademyRef,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
} from "./common";
import type { ItemAnswer } from "./checklist-packs";

/*
 * INSPECTIONS domain, the mystery visit (INSPECTION-END-TO-END.md section 10; OVERSIGHT-INSPECTION-IMPACT.md
 * section 3.8). A restricted capability: a supervisor with `can.planMysteryVisits` (not implied by
 * `planInspections`) assigns a scenario to an inspector the academy has not met.
 *
 * - **Restricted until the reveal.** A mystery visit is in no list of visits, no calendar, no route,
 *   no academy page and never on the academy's side; only an official with the capability (and the
 *   inspector it is assigned to) can read it. Everyone else gets `not_found`. Its audit line names no
 *   academy and no inspection. A push about it never says "inspection".
 * - The phone takes the proof of place and time silently (`stampVisit` with `silent: true`): no
 *   handshake and nothing on screen that looks like an inspection. The short checklist is answered
 *   within `VisitRules.mysteryChecklistMinutes` of leaving (`failed_precondition` `window_closed` after,
 *   unless a supervisor extends it).
 * - **No hidden recording** of sound or picture of any person, ever; no contact with a child. A
 *   scenario's items are yes or no and outcome items: no photo, no video, no voice (counsel confirms the rule).
 * - **Fairness.** Findings of a mystery visit do not become corrective actions until the reveal and,
 *   by default, lead to an announced follow-up, not straight to a penalty. The academy is told within
 *   `VisitRules.mysteryRevealDays` of what was found.
 */

export interface MysteryScenario {
  key: string;
  title: LocalizedText;
  /** What the inspector plays, in the authority's words: never a real person's name. */
  brief: LocalizedText;
  items: number;
  /** The scenario's pack, from the checklist engine (`getChecklistPack`). */
  packId: string;
  version: number;
  /** How long it usually takes, in minutes. */
  minutes: number;
}

export type MysteryState =
  | "planned"
  | "on_site"
  | "checklist_due"
  | "submitted"
  | "window_closed"
  | "revealed";

export interface MysteryVisit {
  id: string;
  academy: AcademyRef;
  branch: { id: string; name: LocalizedText };
  scenario: { key: string; title: LocalizedText };
  window: { from: IsoDateTime; to: IsoDateTime };
  inspector: OfficialRef;
  plannedBy: OfficialRef;
  state: MysteryState;
  stampedAt?: IsoDateTime;
  leftAt?: IsoDateTime;
  /** The checklist must be answered by this time. */
  checklistDueBy?: IsoDateTime;
  submittedAt?: IsoDateTime;
  /** Items answered not met. They are findings only once revealed. */
  findings: number;
  revealDueBy?: IsoDate;
  revealedAt?: IsoDateTime;
}

export interface PlanMysteryVisitInput extends Idempotent {
  academyId: string;
  branchId: string;
  scenarioKey: string;
  window: { from: IsoDateTime; to: IsoDateTime };
  inspectorId: string;
}

export interface SubmitMysteryChecklistInput extends Idempotent {
  visitId: string;
  answers: readonly { itemKey: string; value: ItemAnswer }[];
}

export interface ExtendMysteryChecklistInput extends Idempotent {
  visitId: string;
  minutes: number;
  /** Why more time is given (10 to 500 characters, never a person): kept with the extension. */
  reason: string;
}

export interface MysteryReveal {
  visitId: string;
  date: IsoDate;
  scenario: { key: string; title: LocalizedText };
  revealedAt: IsoDateTime;
  /** Items of the scenario answered not met: what was found. */
  findings: number;
  /** What happens by default: an announced follow-up, not a penalty. */
  next: "announced_follow_up" | "none";
}

export interface MysteryReveals {
  reveals: readonly MysteryReveal[];
}

export interface MysteryApi {
  /** The scenarios a mystery visit can play. Needs `can.planMysteryVisits`. */
  listMysteryScenarios(): Promise<readonly MysteryScenario[]>;
  /** Mystery visits, for those who may know of them. Needs `can.planMysteryVisits`; for anyone else `permission_denied` says nothing more. */
  listMysteryVisits(): Promise<readonly MysteryVisit[]>;
  /**
   * Assigns a scenario to an inspector. Needs `can.planMysteryVisits` and a step-up (`approval`). The
   * inspector is not one the academy has met in this authority's number of recent visits
   * (`failed_precondition` `inspector_known`), and is not on leave or busy.
   */
  planMysteryVisit(input: PlanMysteryVisitInput): Promise<MysteryVisit>;
  /**
   * The assigned inspector's short checklist, after leaving. `failed_precondition` `window_closed`
   * after the checklist minutes unless a supervisor extended them; `not_started` before the silent start.
   */
  submitMysteryChecklist(input: SubmitMysteryChecklistInput): Promise<MysteryVisit>;
  /** A supervisor gives more time to answer. Needs `can.planMysteryVisits`. */
  extendMysteryChecklist(input: ExtendMysteryChecklistInput): Promise<MysteryVisit>;
  /** A supervisor tells the academy. Needs `can.planMysteryVisits`; `failed_precondition` `not_submitted` before the checklist. */
  revealMystery(input: { visitId: string } & Idempotent): Promise<MysteryVisit>;
  /** The academy's side: the mystery visits revealed to it, and only those. */
  getMysteryReveal(): Promise<MysteryReveals>;
}
