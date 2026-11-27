/*
 * "Sample result" in the assistant (vision engine G-15; docs/standards/ui.md "Sample results"):
 * video-analysis marks every read of the demo engine's output `sample`, and the assistant passes
 * that on twice. The model reads it in the facts with a plain instruction to say so (it must never
 * pass demo numbers off as real), and the answer carries a server-built `sample` block whenever a
 * tool it used returned a sample, which the apps show as the same "Sample result" notice as the
 * video screens. Neither depends on what the model writes. Pure: the tests and the eval harness
 * use the same rule.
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
    !!raw &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    (raw as { sample?: unknown }).sample === true
  );
}
