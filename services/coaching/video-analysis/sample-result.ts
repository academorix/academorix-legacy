/*
 * "Sample result": the server's answer to "was this made from the video?" (G-15 of the vision
 * engine phase 1 report). Every read that returns analysis output (a match's identities, stats,
 * events and moments, the family summary, highlight reels, skills scores and trial-day results)
 * carries `sample`, set here from the runner (and detector) that produced it. The apps show a
 * "Sample result" label when it is true and never work it out from a runner name themselves
 * (AGENTS.md rule 5), so an academy whose flag override points at the demo engine can never show
 * its fixed numbers as real ones.
 *
 * No imports on purpose: the rule is a pure function the unit tests run without Encore.
 */

/** The runner whose output is the demo engine's fixed result (it never reads the video). */
export const SAMPLE_RUNNER = "fake";

/** The detector that returns the worker's scripted output whatever the runner. */
export const SAMPLE_DETECTOR = "fake";

/**
 * True when a result was made by the demo engine: the fake runner (match analysis, highlight
 * clips, skills scoring) or the fake detector (trial day always asks for it today). A row with no
 * runner yet has no result, so it is not a sample.
 */
export function isSampleResult(
  runner: string | null | undefined,
  detector?: string | null,
): boolean {
  if (!runner) return false;
  return runner === SAMPLE_RUNNER || detector === SAMPLE_DETECTOR;
}

/**
 * Whether a result may be copied into another service's records: development (metric readings,
 * PlayerCard suggestions, skills progress) or a Coach Studio board. Those copies outlive the
 * analysis and show nowhere that the "Sample result" label goes, so a demo-engine result never
 * leaves video-analysis: it is shown, labelled, and nothing more (G-15 follow-up, 27 Nov 2026).
 */
export function mayLeaveVideoAnalysis(sample: boolean): boolean {
  return !sample;
}

/** Why a sample moment can't become a Coach Studio board (the open answers this). */
export const SAMPLE_MOMENT_REFUSED =
  "This is a sample result made by the demo engine, not from your video, so it can't be opened as a Coach Studio board";

/**
 * The run whose output a match shows: the newest run that succeeded (a retry replaces every
 * result), else the newest run. `runs` may come in any order.
 */
export function resultRun<T extends { status: string; createdAt: Date }>(
  runs: readonly T[],
): T | null {
  const newest = [...runs].sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
  return newest.find((r) => r.status === "succeeded") ?? newest[0] ?? null;
}
