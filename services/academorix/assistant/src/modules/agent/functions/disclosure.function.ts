import {
  farthestAbroad,
  type ProcessedAbroad,
  toolProcessedIn,
} from "./processed-in-facts.function";
import { isSampleToolResult } from "./sample-facts.function";

/*
 * What an answer must disclose, folded over EVERY tool call of the question (owner 27 Nov 2026:
 * always disclosed). `TurnState.raws` keeps only the latest raw result per tool name (answer blocks
 * read their figures from it), so a second call to the same video tool in one question replaces the
 * first one's raw. The notices must not be lost with it: each call's raw is folded in here as it
 * arrives (turn.ts), and `resolveBlocks` folds the kept raws in once more. A sample anywhere makes the
 * answer a sample; the place is the farthest abroad (the US over the EU). Pure: the tests use it.
 */
export interface Disclosure {
  /** A tool result this question used was marked a sample (the demo engine's numbers). */
  sample: boolean;
  /** The farthest place abroad a result it used was processed in, or null (Doha or no run). */
  processedIn: ProcessedAbroad | null;
}

/** Nothing to disclose yet. */
export const NO_DISCLOSURE: Disclosure = { sample: false, processedIn: null };

/** The disclosure with one more tool result folded in (its top-level marks only). */
export function foldDisclosure(d: Disclosure | null | undefined, raw: unknown): Disclosure {
  return {
    sample: (d?.sample ?? false) || isSampleToolResult(raw),
    processedIn: farthestAbroad([d?.processedIn ?? null, toolProcessedIn(raw)]),
  };
}

/** The disclosure over several tool results, starting from what earlier calls already folded. */
export function disclosureOf(
  raws: Readonly<Record<string, unknown>>,
  from: Disclosure | null | undefined = NO_DISCLOSURE,
): Disclosure {
  let d = from ?? NO_DISCLOSURE;
  for (const raw of Object.values(raws)) d = foldDisclosure(d, raw);
  return d;
}
