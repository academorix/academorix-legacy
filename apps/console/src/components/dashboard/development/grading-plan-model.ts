/*
 * Which students a new grading offers and starts with ticked. Pure: the plan flow's "Choose students" step
 * feeds it the team's readiness answer. The server still decides at create time (a student must be ready).
 */

export interface ReadinessLike {
  enrollmentId: string;
  readyToGrade: boolean;
  /** Already entered in a planned grading. */
  inSessionId: string | null;
}

/** Ready to grade and not already waiting in another planned grading. */
export function eligibleStudents<T extends ReadinessLike>(students: readonly T[]): T[] {
  return students.filter((s) => s.readyToGrade && !s.inSessionId);
}

/** Everyone eligible starts ticked; the coach unticks. */
export function preselectedIds(students: readonly ReadinessLike[]): string[] {
  return eligibleStudents(students).map((s) => s.enrollmentId);
}

/** Keep only ticks that are still eligible (the list may refresh under the coach). */
export function pruneSelection(
  picked: readonly string[],
  students: readonly ReadinessLike[],
): string[] {
  const ok = new Set(preselectedIds(students));
  return picked.filter((id) => ok.has(id));
}

export function toggleId(picked: readonly string[], id: string, on: boolean): string[] {
  const rest = picked.filter((p) => p !== id);
  return on ? [...rest, id] : rest;
}
