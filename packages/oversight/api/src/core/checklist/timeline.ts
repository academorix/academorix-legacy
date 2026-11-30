import type { ReviewFlag, VisitEventKind, VisitTimeOutlier } from "../../contracts/visit-mode";
import { VISIT_TIME_OUTLIERS } from "../../contracts/visit-mode";
import { contentHashOf } from "./hash";

/*
 * Time accounting and the flags of a visit, as pure rules. The app takes the time; this reads it:
 * on-site seconds without a pause, time out of the app, answers given too fast to have been read, and
 * the flags a reviewer sees. The inspector only ever sees the time on site; the rest is for the office.
 */

export interface TimedEvent {
  seq: number;
  atMs: number;
  kind: VisitEventKind;
  ref?: string;
}

/** An answer given in less than this many seconds after the one before counts as fast. */
export const FAST_ANSWER_SECONDS = 3;
/** Out of the app longer than this many seconds in all flags a visit. */
export const LONG_OUT_OF_APP_SECONDS = 300;

export interface TimelineAnalysis {
  answers: number;
  fastAnswers: number;
  medianSecondsPerAnswer: number | null;
  outOfAppSeconds: number;
  onSiteSeconds: number;
  pauses: { fromMs: number; toMs?: number }[];
  outOfApp: { fromMs: number; toMs?: number; seconds: number }[];
}

/** Reads the events of a visit, oldest first by `seq`, from its start to `endMs` (or the last event). */
export function analyseEvents(
  events: readonly TimedEvent[],
  startMs: number | undefined,
  endMs: number | undefined,
): TimelineAnalysis {
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  const pauses: TimelineAnalysis["pauses"] = [];
  const outOfApp: TimelineAnalysis["outOfApp"] = [];
  let openPause: { fromMs: number; toMs?: number } | undefined;
  let openAway: { fromMs: number; toMs?: number; seconds: number } | undefined;
  const answerAt: number[] = [];
  for (const e of sorted) {
    if (e.kind === "pause" || e.kind === "help_requested") {
      if (!openPause) {
        openPause = { fromMs: e.atMs };
        pauses.push(openPause);
      }
    } else if (e.kind === "resume" && openPause) {
      openPause.toMs = e.atMs;
      openPause = undefined;
    } else if (e.kind === "app_left" && !openAway) {
      openAway = { fromMs: e.atMs, seconds: 0 };
      outOfApp.push(openAway);
    } else if (e.kind === "app_returned" && openAway) {
      openAway.toMs = e.atMs;
      openAway.seconds = Math.max(0, Math.round((e.atMs - openAway.fromMs) / 1000));
      openAway = undefined;
    } else if (e.kind === "answer_given" || e.kind === "answer_changed") {
      answerAt.push(e.atMs);
    }
  }
  const last = sorted[sorted.length - 1]?.atMs;
  const end = endMs ?? last ?? startMs ?? 0;
  const start = startMs ?? sorted[0]?.atMs ?? end;
  const paused = pauses.reduce((n, p) => n + Math.max(0, (p.toMs ?? end) - p.fromMs), 0);
  const gaps = answerAt.slice(1).map((t, i) => (t - answerAt[i]!) / 1000);
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  const median = sortedGaps.length
    ? sortedGaps.length % 2
      ? sortedGaps[(sortedGaps.length - 1) / 2]!
      : (sortedGaps[sortedGaps.length / 2 - 1]! + sortedGaps[sortedGaps.length / 2]!) / 2
    : null;
  return {
    answers: answerAt.length,
    fastAnswers: gaps.filter((g) => g < FAST_ANSWER_SECONDS).length,
    medianSecondsPerAnswer: median === null ? null : Math.round(median * 10) / 10,
    outOfAppSeconds: outOfApp.reduce((n, o) => n + o.seconds, 0),
    onSiteSeconds: Math.max(0, Math.round((end - start) / 1000 - paused / 1000)),
    pauses,
    outOfApp,
  };
}

export interface FlagInput {
  analysis: Pick<TimelineAnalysis, "answers" | "fastAnswers" | "outOfAppSeconds">;
  offSiteStart: boolean;
  evidenceMissing: boolean;
  tamperSignal: boolean;
}

/** The flags a closed visit carries for the office (never shown to the academy). */
export function reviewFlagsOf(input: FlagInput): ReviewFlag[] {
  const flags: ReviewFlag[] = [];
  if (input.offSiteStart) flags.push("off_site_start");
  if (input.analysis.answers >= 5 && input.analysis.fastAnswers / input.analysis.answers >= 0.5)
    flags.push("fast_answers");
  if (input.evidenceMissing) flags.push("evidence_missing");
  if (input.tamperSignal) flags.push("tamper_signal");
  if (input.analysis.outOfAppSeconds > LONG_OUT_OF_APP_SECONDS) flags.push("long_out_of_app");
  return flags;
}

/**
 * Whether a clean visit is in the random share the office also reviews (owner question 8, assumed:
 * one in ten). Decided by the visit's id, so asking twice gives the same answer and nothing is random at run time.
 */
export function inRandomSample(visitId: string, pct: number): boolean {
  if (pct <= 0) return false;
  const n = Number.parseInt(contentHashOf(visitId).slice(0, 6), 16) % 100;
  return n < pct;
}

/**
 * A visit's time on site over the usual time of its pack: 1 is as usual, `null` while nothing was on site. Never a
 * person's pace: it is a visit against a pack.
 */
export function timeRatioOf(onSiteSeconds: number, packMinutes: number): number | null {
  if (onSiteSeconds <= 0 || packMinutes <= 0) return null;
  return Math.round((onSiteSeconds / (packMinutes * 60)) * 100) / 100;
}

/** An outlier to look at (never a verdict): well under or well over the pack's usual time. */
export function timeOutlierOf(ratio: number | null): VisitTimeOutlier | undefined {
  if (ratio === null) return undefined;
  if (ratio < VISIT_TIME_OUTLIERS.short) return "short";
  if (ratio > VISIT_TIME_OUTLIERS.long) return "long";
  return undefined;
}
