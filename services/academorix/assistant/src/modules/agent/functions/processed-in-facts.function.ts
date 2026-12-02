/*
 * "Analysed on secure servers in the EU" in the assistant (ADR 0073 EU GPU addendum, owner 27 Nov
 * 2026: always disclosed; apps/academorix/docs/src/internal/standards/ui.md "Processing location"). video-analysis says on every
 * read of its output whether the result it shows was processed outside Qatar (Doha): `processedIn`
 * "eu" or "us", null otherwise. An assistant answer built from that output is video analysis output
 * too, so the tools that read it (`video_match_stats`, `video_match_events`) carry the place in
 * their `raw` result (kept on the server; the model's facts are unchanged) and the answer gets a
 * server-built `processed_in` block, which the apps show as the same `ProcessedInNotice` as the
 * video screens, beside the "Sample result" notice. Neither depends on what the model writes. Pure:
 * the tests use the same rule.
 */

/** A place the apps disclose: the EU or the US. Doha, the demo engine and no run are null. */
export type ProcessedAbroad = "eu" | "us";

/** The server's `processedIn` as a disclosed place, or null (anything but "eu" or "us"). */
export function processedAbroad(p: unknown): ProcessedAbroad | null {
  return p === "eu" || p === "us" ? p : null;
}

/** One place for several results: the US when any was processed there, else the EU, else null. */
export function farthestAbroad(places: readonly unknown[]): ProcessedAbroad | null {
  let out: ProcessedAbroad | null = null;
  for (const p of places) {
    const a = processedAbroad(p);
    if (a === "us") return "us";
    if (a) out = a;
  }
  return out;
}

/** A video tool's facts, with the place its read was processed in (null: nothing to disclose). */
export interface PlacedFacts {
  facts: Record<string, unknown>;
  records: number;
  processedIn: ProcessedAbroad | null;
}

/**
 * The tool result of a video read: the model gets the facts as they are; the server's `raw` copy
 * carries `processedIn` at its top level when the read was processed abroad.
 */
export function placedToolResult(f: PlacedFacts): {
  model: Record<string, unknown>;
  raw: Record<string, unknown>;
  records: number;
} {
  return {
    model: f.facts,
    raw: f.processedIn ? { ...f.facts, processedIn: f.processedIn } : f.facts,
    records: f.records,
  };
}

/** The place a tool result discloses (its top-level `processedIn`, never a nested field). */
export function toolProcessedIn(raw: unknown): ProcessedAbroad | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return processedAbroad((raw as { processedIn?: unknown }).processedIn);
}

/** The place an answer discloses: the farthest of the tool results it used. */
export function answerProcessedIn(raws: Readonly<Record<string, unknown>>): ProcessedAbroad | null {
  return farthestAbroad(Object.values(raws).map(toolProcessedIn));
}
