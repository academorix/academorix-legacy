/*
 * Which card suggestions may be offered in one open assessment (HIGH RISK: a rating written into
 * the wrong card). A test-result suggestion belongs to one enrolment (one athlete in one sport and
 * team); the queue reads them per athlete, so an athlete enrolled in two sports also gets the other
 * sport's. Approving one puts its rating into the open assessment, so only the suggestions of the
 * assessment's own enrolment are kept: a rating from another sport is dropped. No React or native
 * import here.
 */

/** The part of a suggestion the filter reads. */
export interface EnrolmentSuggestion {
  enrollmentId: string;
}

/**
 * The suggestions of the open assessment's enrolment. With no enrolment (the team list, which is
 * already narrowed to a team) every row stays.
 */
export function suggestionsForEnrollment<T extends EnrolmentSuggestion>(
  rows: readonly T[],
  enrollmentId: string | null | undefined,
): readonly T[] {
  if (!enrollmentId) return rows;
  return rows.filter((s) => s.enrollmentId === enrollmentId);
}
