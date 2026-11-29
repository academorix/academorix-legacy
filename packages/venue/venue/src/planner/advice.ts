import { evaluateOption, type Assumptions, type OptionEvaluation } from "./economics";
import { compareToDemand, type DemandEvidence } from "./demand";
import { fitOption, withConceptLine, type PositionedOption } from "./fit";
import { CONCEPT_LINE } from "./types";
import type { PlanFinding, PlanPlot, RuleSet } from "./types";

/*
 * Planner row P6: the deterministic contract the Assistant calls to recommend an option and to say no with a reason and a source
 * (brief rule 2). Read-only: nothing is changed by advice, and `requiresApproval` is always true. Pure; same input, same result.
 *
 * The rule of recommendation (`ADVICE_RULE`, shown with every result; there is no hidden score):
 * 1. An option that does not fit the plot, or has any refusal from the fit checks, is never recommended.
 * 2. When the academy's evidence names waiting-list groups, an option needs a split pitch (a pitch in halves) for them to train
 *    on; an option without one is not recommended. With no named groups this step drops nobody.
 * 3. Of the options left, the one whose base-case income leans least on football wins: the lowest football share of its income
 *    (whole percent, compared in basis points). A tie goes to the option that leaves more a month, then to the earlier key.
 * Without demand evidence no option is recommended: capacity is not demand (brief rule 3), so the advice says what is missing.
 */

export const ADVICE_RULE =
  "Options that do not fit the plot, or are refused by the fit checks, are never recommended. If your waiting list names groups, an option also needs a split pitch for them to train on. Of the options left, the one whose base-case income leans least on football wins; a tie goes to the one that leaves more a month. With no demand evidence no option is recommended.";

export interface AdviceGroup {
  /** A group word as the academy keeps it ("U10 Boys"); never a person. */
  label: string;
  count: number;
  /** A group that trains on halves of a split pitch. Default true; false leaves it out of the halves check and its sentence. */
  needsHalves?: boolean;
}

export interface AdviceEvidence extends Omit<DemandEvidence, "groups"> {
  groups?: AdviceGroup[];
}

export interface AdviceInput {
  plot: PlanPlot;
  options: PositionedOption[];
  assumptions: Assumptions;
  /** The academy's own demand numbers. Without them no option is recommended. */
  evidence?: AdviceEvidence | null;
  /** Rule sets to use in place of the sample ones (the loader seam in `rules.ts`). */
  ruleSets?: RuleSet[];
}

export interface NotRecommended {
  key: string;
  why: string;
}

export interface Advice {
  recommended: string | null;
  recommendedWhy: string;
  notRecommended: NotRecommended[];
  /** Refusals from the fit checks of every option; `about` starts with the option ("Option A: Pitch 40 x 20"). */
  refusals: PlanFinding[];
  /** Warnings from the fit checks of every option (the low-sun line where it applies), `about` as for refusals. */
  warnings: PlanFinding[];
  /** Plain sentences, each with its figure and source; the concept line is last. */
  lines: string[];
  /** The rule of recommendation in words. */
  rule: string;
  /** Advice changes nothing; the person approves first. */
  requiresApproval: true;
  conceptLine: string;
}

/** 1120 becomes "1,120", the same on every machine. */
const figure = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Up to two decimals, no trailing zeros: 60, 17.07. */
const fmt = (n: number): string => String(Math.round(n * 100) / 100);

/** Minor units to "AED 308,800.00", all on integers. */
function money(minor: number, currency: string): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const units = Math.floor(abs / 100);
  const cents = String(abs - units * 100).padStart(2, "0");
  return `${sign}${currency} ${figure(units)}.${cents}`;
}

const list = (words: string[]): string =>
  words.length <= 1
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

/** The rule set a finding came from, named in the text so a refusal always says where its figure is from. */
const sourceOf = (f: { source: string | null }): string =>
  f.source ? ` (source: ${f.source})` : "";

const noStop = (text: string): string => text.replace(/[.\s]+$/, "");

const isPitch = (kind: string): boolean => kind === "football" || kind === "futsal";

const halvesOf = (option: PositionedOption) =>
  option.spaces.find((s) => isPitch(s.kind) && Math.floor(s.parts ?? 1) >= 2);

/** The football share of base-case income in basis points, half up on integers; 0 when there is no income. */
const shareBp = (e: OptionEvaluation): number =>
  e.incomeTotal <= 0
    ? 0
    : Math.floor((2 * e.incomeFootball * 10_000 + e.incomeTotal) / (2 * e.incomeTotal));

/** Whole percent from basis points, half up. */
const percentOf = (bp: number): number => Math.floor((bp + 50) / 100);

const prefixed = (key: string, f: PlanFinding): PlanFinding => ({
  ...f,
  about: `Option ${key}: ${f.about}`,
});

interface Candidate {
  option: PositionedOption;
  evaluation: OptionEvaluation;
  bp: number;
}

export function adviseOptions(input: AdviceInput): Advice {
  const { plot, options, assumptions } = input;
  const evidence = input.evidence ?? null;
  const fitRules = input.ruleSets ? { sets: input.ruleSets } : {};

  const refusals: PlanFinding[] = [];
  const warnings: PlanFinding[] = [];
  const refusalLines: string[] = [];
  const warningLines: string[] = [];
  const refusedBy = new Map<string, PlanFinding[]>();
  for (const option of options) {
    const findings = fitOption(plot, option, fitRules);
    const refused = findings.filter((f) => f.level === "refuse");
    refusedBy.set(option.key, refused);
    for (const f of findings) {
      if (f.level === "refuse") {
        refusals.push(prefixed(option.key, f));
        refusalLines.push(`Option ${option.key} refused: ${noStop(f.message)}${sourceOf(f)}.`);
      } else if (f.level === "warn") {
        warnings.push(prefixed(option.key, f));
        warningLines.push(`Option ${option.key}: ${noStop(f.message)}${sourceOf(f)}.`);
      }
    }
  }

  // Only an option with no refusal is worked out in money: a refused one may have sizes that cannot be counted.
  const fitting = options.filter((o) => (refusedBy.get(o.key) ?? []).length === 0);
  const evaluated: Candidate[] = fitting.map((option) => {
    const evaluation = evaluateOption(option, assumptions, "base");
    return { option, evaluation, bp: shareBp(evaluation) };
  });

  const notRecommended: NotRecommended[] = [];
  const reasonOf = new Map<string, string>();
  for (const option of options) {
    const refused = refusedBy.get(option.key) ?? [];
    if (refused.length > 0) {
      reasonOf.set(
        option.key,
        `Option ${option.key} is not recommended: it was refused by the fit checks. ${refused
          .map((f) => `${noStop(f.message)}${sourceOf(f)}`)
          .join("; ")}.`,
      );
    }
  }

  const groups = (evidence?.groups ?? []).filter((g) => g.count > 0 && g.needsHalves !== false);
  const sizeOfHalves = (() => {
    for (const o of options) {
      const s = halvesOf(o);
      if (s) return `${fmt(s.w)} x ${fmt(s.d)} pitch`;
    }
    return "split pitch";
  })();

  let pool = evaluated;
  if (evidence && groups.length > 0) {
    const names = list(groups.map((g) => g.label));
    pool = [];
    for (const c of evaluated) {
      if (halvesOf(c.option)) pool.push(c);
      else
        reasonOf.set(
          c.option.key,
          `Option ${c.option.key} is not recommended: without a ${sizeOfHalves} your ${names} ${groups.length === 1 ? "group has" : "groups have"} no halves to train on.`,
        );
    }
  }

  let winner: Candidate | null = null;
  if (evidence) {
    winner =
      pool.slice().sort((a, b) => {
        return (
          a.bp - b.bp ||
          b.evaluation.leftAMonth - a.evaluation.leftAMonth ||
          options.indexOf(a.option) - options.indexOf(b.option)
        );
      })[0] ?? null;
  }

  const currency = assumptions.currency;
  let recommendedWhy: string;
  if (!evidence) {
    recommendedWhy =
      "No option is recommended yet: no demand evidence was given, and what a layout can hold is not what you will get. Add your own waiting lists, enquiries and hire requests.";
  } else if (!winner) {
    recommendedWhy =
      evaluated.length === 0
        ? "No option is recommended: every option was refused by the fit checks, so none fits this plot as drawn."
        : `No option is recommended: none of the options that fit has a ${sizeOfHalves} for your ${list(groups.map((g) => g.label))} ${groups.length === 1 ? "group" : "groups"} to train on in halves.`;
  } else {
    const e = winner.evaluation;
    const key = winner.option.key;
    const others = pool.filter((c) => c !== winner);
    const lead =
      others.length === 0
        ? `Option ${key} is the only option left after the checks.`
        : `Option ${key} leans least on football of the options that fit.`;
    const padelPart =
      e.incomePadel > 0
        ? ` Padel brings ${money(e.incomePadel, currency)} a month, in hours football does not use.`
        : "";
    const waiting = evidence.waitingList;
    const demandPart =
      waiting < e.membersItCanHold
        ? ` Your football waiting list is ${figure(waiting)} against ${figure(e.membersItCanHold)} members its football can hold, so part of its football income rests on demand you have no evidence for yet.`
        : ` Your football waiting list is ${figure(waiting)} and its football can hold ${figure(e.membersItCanHold)} members.`;
    recommendedWhy = `${lead} Football is ${percentOf(winner.bp)}% of its base-case income (${money(e.incomeFootball, currency)} of ${money(e.incomeTotal, currency)} a month).${padelPart}${demandPart} Source: ${e.assumptionsSource}, and your own waiting lists.`;

    for (const c of others) {
      const mine = percentOf(c.bp);
      const theirs = percentOf(winner.bp);
      const worse =
        c.bp === winner.bp
          ? `it leans on football as much as option ${key} (${mine}%) and leaves ${money(c.evaluation.leftAMonth, currency)} a month against ${money(e.leftAMonth, currency)}`
          : `football is ${mine}% of its base-case income against ${theirs}% for option ${key}, so it leans more on football evidence you have only a little of`;
      reasonOf.set(c.option.key, `Option ${c.option.key} is not recommended: ${worse}.`);
    }
  }

  for (const option of options) {
    if (option.key === winner?.option.key) continue;
    const why = reasonOf.get(option.key);
    if (why) notRecommended.push({ key: option.key, why });
  }

  const lines: string[] = [];
  if (winner) lines.push(`I recommend option ${winner.option.key}. ${recommendedWhy}`);
  else lines.push(recommendedWhy);
  for (const n of notRecommended) lines.push(n.why);

  if (evidence) {
    for (const c of evaluated) {
      lines.push(compareToDemand(c.evaluation, evidence).sentence);
    }
    const named = (evidence.groups ?? []).filter((g) => g.count > 0);
    if (named.length > 0) {
      lines.push(
        `Your waiting list by group: ${named.map((g) => `${g.label} ${figure(g.count)}`).join(", ")}.`,
      );
    }
    if (winner && winner.evaluation.padelHireHoursPerWeek > 0 && evidence.hireRequests > 0) {
      const when = evidence.period ? ` ${evidence.period}` : "";
      lines.push(
        `You had ${figure(evidence.hireRequests)} hire requests${when}; option ${winner.option.key} plans ${figure(winner.evaluation.padelHireHoursPerWeek)} hire hours a week in the base case (your figures).`,
      );
    }
  }

  lines.push(...refusalLines, ...warningLines);
  lines.push("Nothing is changed until you approve it.");

  return {
    recommended: winner ? winner.option.key : null,
    recommendedWhy,
    notRecommended,
    refusals,
    warnings,
    lines: withConceptLine(lines),
    rule: ADVICE_RULE,
    requiresApproval: true,
    conceptLine: CONCEPT_LINE,
  };
}
