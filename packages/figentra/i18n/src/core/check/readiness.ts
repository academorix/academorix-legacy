// Production readiness per language (ACA-2331): a language may leave "Beta" only when every key is approved
// in the tracker, a native reader is named, and the script checks that apply to it were done.
import type { Row } from "./tracker.ts";

export interface ReadinessConfig {
  /** Languages that still wear the Beta badge. */
  beta: string[];
  /** Native reader per language (a name), set when the reader finished. */
  readers: Record<string, string>;
  /** Right-to-left languages whose mirrored layouts, numbers and arrows were checked. */
  rtlChecked: string[];
  /** Right-to-left languages queued for the next visual sweep, each with the day it was added and why. */
  rtlSweepNext?: { lang: string; added: string; note: string }[];
  /** Languages whose font and line height were checked in the shipped screens. */
  fontsChecked: string[];
}

export const RTL = ["ar", "ur", "fa"] as const;
export const SCRIPT_FONTS = ["ar", "ur", "fa", "hi", "bn", "ml", "zh-Hans", "ru"] as const;

export interface LangReadiness {
  lang: string;
  keys: number;
  approved: number;
  gates: { allApproved: boolean; reader: boolean; rtl: boolean; fonts: boolean };
  ready: boolean;
  beta: boolean;
}

export function readiness(
  lang: string,
  rows: readonly Row[],
  sourceKeys: number,
  config: ReadinessConfig,
): LangReadiness {
  const approved = rows.filter((r) => r.status === "approved").length;
  const gates = {
    allApproved: rows.length === sourceKeys && approved === sourceKeys,
    reader: Boolean(config.readers[lang]),
    rtl: !(RTL as readonly string[]).includes(lang) || config.rtlChecked.includes(lang),
    fonts:
      !(SCRIPT_FONTS as readonly string[]).includes(lang) || config.fontsChecked.includes(lang),
  };
  return {
    lang,
    keys: rows.length,
    approved,
    gates,
    ready: Object.values(gates).every(Boolean),
    beta: config.beta.includes(lang),
  };
}

/** The badge rule: a language that no longer wears Beta must be ready. Returns the offenders. */
export const badgeViolations = (all: readonly LangReadiness[]): string[] =>
  all.filter((l) => !l.beta && !l.ready).map((l) => l.lang);
