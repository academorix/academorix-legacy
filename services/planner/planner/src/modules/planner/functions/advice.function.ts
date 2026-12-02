import {
  ADVICE_RULE,
  CONCEPT_LINE,
  RULE_SETS,
  RUN_OFFS,
  adviseOptions,
  fitOption,
  withConceptLine,
  type Advice,
  type AdviceEvidence,
  type Assumptions,
  type DemandEvidence,
  type PlanFinding,
  type PlannedSpace,
  type PlanPlot,
} from "@academorix/venue";

/*
 * Planner row P6 on the server (ACA-1310): the advice for one stored plan, worked out here from the plan's own stored figures
 * and nothing else. The Assistant's `planner_advise_options` tool reads this through `planAdvice` (plans.action.ts) as the
 * caller; it never sends a figure of its own, and the model never sends one either. Pure: no I/O, no clock.
 *
 * What holds:
 * - The engine's `adviseOptions` decides: the option, the rule of recommendation (`ADVICE_RULE`), the refusals with their
 *   source, and the concept line last. Nothing here re-scores an option.
 * - A plan holds ANY SUBSET of the engine's assumptions. Advice needs every figure, so a plan missing one recommends nothing and
 *   names what is missing; a sample figure is never put in its place (`SAMPLE_ASSUMPTIONS` is for tests and demos only). The fit
 *   checks still run, so a refusal is always shown.
 * - No demand evidence (the stored default: every count 0, no group) is passed as none, so the engine says capacity is not demand.
 * - Every source a finding names is listed with the date its figures were read (the rule sets and run-offs of `rules.ts`).
 * - Advice changes nothing: `requiresApproval` is always true and the last line says so before the concept line.
 */

/** Every figure of the engine's `Assumptions` that advice needs, in the engine's order. */
export const ADVICE_FIGURES = [
  "source",
  "currency",
  "bookableHours",
  "sessionMinutes",
  "placesPerSession",
  "sessionsPerMemberPerWeek",
  "padelLessonSharePercent",
  "membershipPerMonth",
  "lessonPricePerPlace",
  "hirePricePerHour",
  "coachHoursPerWeek",
  "weeksPerMonth",
  "costs",
  "scenarios",
  "setUp",
] as const satisfies readonly (keyof Assumptions)[];

/** The figures the stored assumptions do not hold, in `ADVICE_FIGURES` order. */
export function missingFigures(assumptions: unknown): string[] {
  const o =
    typeof assumptions === "object" && assumptions !== null && !Array.isArray(assumptions)
      ? (assumptions as Record<string, unknown>)
      : {};
  return ADVICE_FIGURES.filter((k) => o[k] === undefined || o[k] === null);
}

/** Stored evidence with no count and no group is no evidence at all (the plan's default). */
export function evidenceOrNone(e: DemandEvidence | null | undefined): AdviceEvidence | null {
  if (!e) return null;
  const groups = (e.groups ?? []).filter((g) => g.count > 0);
  if (e.waitingList <= 0 && e.enquiries <= 0 && e.hireRequests <= 0 && groups.length === 0)
    return null;
  return e;
}

/** A source a finding names, with the date its figures were read (null when no rule set holds it). */
export interface AdviceSource {
  source: string;
  readOn: string | null;
}

/** The date each source's figures were read, from the rule sets and the run-offs. */
function readOnOf(source: string): string | null {
  const set = RULE_SETS.find((s) => s.source === source);
  if (set) return set.readOn;
  const runOff = Object.values(RUN_OFFS).find((r) => r.source === source);
  return runOff ? runOff.readOn : null;
}

/** Every distinct source the findings name, in the order they first appear. */
export function sourcesOf(findings: readonly PlanFinding[]): AdviceSource[] {
  const seen = new Set<string>();
  const out: AdviceSource[] = [];
  for (const f of findings) {
    if (!f.source || seen.has(f.source)) continue;
    seen.add(f.source);
    out.push({ source: f.source, readOn: readOnOf(f.source) });
  }
  return out;
}

export interface StoredOption {
  key: string;
  label: string;
  spaces: PlannedSpace[];
}

export interface PlanAdviceInput {
  plot: PlanPlot;
  options: readonly StoredOption[];
  /** The plan's stored assumptions: any subset of the engine's. */
  assumptions: unknown;
  evidence: DemandEvidence | null;
}

export interface PlanAdvice extends Advice {
  /** The figures the plan is missing; empty when advice could be worked out. */
  missingFigures: string[];
  /** Each source a refusal or warning names, with its date. */
  sources: AdviceSource[];
  /** Where the plan's own figures come from, as the academy labelled them; null when not set. */
  figuresSource: string | null;
}

const list = (words: readonly string[]): string =>
  words.length <= 1
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

const noStop = (text: string): string => text.replace(/[.\s]+$/, "");

/** The advice for one plan, from its stored figures only. Same input, same result. */
export function planAdvice(input: PlanAdviceInput): PlanAdvice {
  const options = [...input.options].sort((x, y) => x.key.localeCompare(y.key));
  const missing = missingFigures(input.assumptions);
  const stored = (input.assumptions ?? {}) as Partial<Assumptions>;
  const figuresSource = typeof stored.source === "string" ? stored.source : null;

  if (missing.length === 0) {
    const advice = adviseOptions({
      plot: input.plot,
      options,
      assumptions: stored as Assumptions,
      evidence: evidenceOrNone(input.evidence),
    });
    return {
      ...advice,
      missingFigures: [],
      sources: sourcesOf([...advice.refusals, ...advice.warnings]),
      figuresSource,
    };
  }

  // Missing figures: no money is worked out and nothing is recommended; the fit checks still say what does not fit.
  const refusals: PlanFinding[] = [];
  const warnings: PlanFinding[] = [];
  const findingLines: string[] = [];
  for (const o of options)
    for (const f of fitOption(input.plot, o)) {
      if (f.level === "ok") continue;
      const about = { ...f, about: `Option ${o.key}: ${f.about}` };
      (f.level === "refuse" ? refusals : warnings).push(about);
      const where = f.source ? ` (source: ${f.source})` : "";
      findingLines.push(
        f.level === "refuse"
          ? `Option ${o.key} refused: ${noStop(f.message)}${where}.`
          : `Option ${o.key}: ${noStop(f.message)}${where}.`,
      );
    }
  const recommendedWhy = `No option is recommended yet: the plan does not have your own figures for ${list(missing)}. Add them to the plan's assumptions; a sample figure is never used in their place.`;
  return {
    recommended: null,
    recommendedWhy,
    notRecommended: [],
    refusals,
    warnings,
    lines: withConceptLine([
      recommendedWhy,
      ...findingLines,
      "Nothing is changed until you approve it.",
    ]),
    rule: ADVICE_RULE,
    requiresApproval: true,
    conceptLine: CONCEPT_LINE,
    missingFigures: missing,
    sources: sourcesOf([...refusals, ...warnings]),
    figuresSource,
  };
}
