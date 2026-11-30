import type { InspectionKind } from "../../contracts/common";
import { VISIT_KIND_RULES, type VisitKind } from "../../contracts/visit-kinds";

/*
 * The nine kinds of visit and the older `InspectionKind`. The older vocabulary mixed two things (a
 * kind and whether the academy was told): the kind is `VisitKind`, the notice is the kind's rule.
 */

/** How an older kind reads as a kind of visit. `unannounced` was a routine visit with no notice. */
export function visitKindOf(kind: InspectionKind): VisitKind {
  switch (kind) {
    case "planned":
    case "unannounced":
      return "routine";
    case "follow_up":
      return "follow_up";
    case "renewal":
      return "renewal";
    case "thematic":
      return "thematic";
  }
}

/**
 * The older kind a kind of visit is stored under, for what still reads it. A kind with no older
 * counterpart takes the closest: a first licence is a renewal's visit, an unannounced kind is
 * `unannounced` (a complaint, a closure day), a measure in force (announced, one working day) is a planned one.
 * `mystery` is never listed, so its value is not shown.
 */
export function legacyKindOf(kind: VisitKind): InspectionKind {
  switch (kind) {
    case "routine":
    case "measure_in_force":
      return "planned";
    case "first_licence":
    case "renewal":
      return "renewal";
    case "follow_up":
      return "follow_up";
    case "thematic":
      return "thematic";
    case "complaint":
    case "closure_day":
    case "mystery":
      return "unannounced";
  }
}

/** Whether the academy is told before a visit of this kind (an `either` kind is announced unless planned otherwise). */
export function noticeToAcademyOf(kind: VisitKind): boolean {
  return VISIT_KIND_RULES[kind].notice !== "unannounced";
}

/** Whether a supervisor can plan the kind with `planInspection` (a restricted kind has its own call). */
export const isPlannableKind = (kind: VisitKind): boolean => !VISIT_KIND_RULES[kind].restricted;
