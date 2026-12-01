/*
 * "Sample result" in the assistant (vision engine G-15; apps/academorix/help/src/internal/standards/ui.md "Sample results"):
 * video-analysis marks every read of the demo engine's output `sample`, and the assistant passes
 * that on twice. The model reads it in the facts with a plain instruction to say so (it must never
 * pass demo numbers off as real), and the answer carries a server-built `sample` block whenever a
 * tool it used returned a sample, which the apps show as the same "Sample result" notice as the
 * video screens. Neither depends on what the model writes. Pure: the tests and the eval harness
 * use the same rule.
 *
 * The mark is kept at two levels so it can't be lost: the question (`TurnState.sample`, set by
 * the loop whenever ANY tool result of the question is marked, so a second call to the same tool
 * that replaces the first result keeps it) and the saved conversation (the thread's `sample`
 * column: once one answer used sample facts, every later answer in that thread keeps the block
 * and the model is reminded with SAMPLE_THREAD_LINE).
 */

/** What the model is told, in the facts themselves, when the numbers are the demo engine's. */
export const SAMPLE_FACTS_NOTE =
  "These are sample numbers made by the demo engine, not measured from the match video. Say so plainly before giving any of them, and never present them as real.";

/** The facts' sample fields: present only for a sample, so a real result's facts are unchanged. */
export function sampleFacts(sample: boolean): { sample?: true; sampleNote?: string } {
  return sample ? { sample: true, sampleNote: SAMPLE_FACTS_NOTE } : {};
}

/** A tool result the server marked a sample (its top-level `sample`, never a nested field). */
export function isSampleToolResult(raw: unknown): boolean {
  return (
    typeof raw === "object" &&
    raw !== null &&
    !Array.isArray(raw) &&
    "sample" in raw &&
    raw.sample === true
  );
}

/**
 * What the model is told on every later question of a saved conversation in which an earlier
 * answer used the demo engine's numbers (the thread's `sample` mark, threads.ts): those answers
 * are still in its history, so it must keep saying they were sample numbers whenever it repeats
 * or builds on them.
 */
export const SAMPLE_THREAD_LINE =
  "Earlier answers in this conversation used sample numbers made by the demo engine, not measured from a match video. Whenever you repeat or build on them, say plainly that they are sample numbers, and never present them as real.";
