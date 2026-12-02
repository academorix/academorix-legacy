import type { AssistantLocale } from "../../capabilities/functions/capabilities.function";
import { sectionOf, type ToolPage } from "../../chat/functions/tool-cap.function";

/*
 * Planner advice in the Assistant (ACA-1310, planner row P6): the pure rules of the read-only tool
 * `planner_advise_options` (agent/functions/planner.function.ts). Pure.
 *
 * - Offered only on a planner page: the record on screen is a venue plan, or the route is the Planner's section
 *   (`isPlannerPage`). No other page, no MCP client and no chat channel is offered it.
 * - Who may read advice is the planner's own server answer (`planner.canPlanNow`: `canView`, from `planning.view` or
 *   `planning.plan`). The Assistant never works it out; without it nothing is read and the person gets one stable sentence
 *   in their language (`NO_PLANNER_ACCESS`).
 * - The figures are the planner's: it loads the plan and runs `adviseOptions` on its stored figures (`planner.planAdvice`).
 *   The model sends only the plan's handle, never a figure, a size or an id.
 * - The model reads an allow-list (`adviceFacts`): the option, the rule, every reason with its source and date, the concept
 *   line. No plan id, no user id, no plan name, no version.
 * - Advice changes nothing. There is no write and no approval card; a change is made by hand in the Planner.
 */

/** Record kinds that are a venue plan on screen. */
export const PLANNER_PAGE_KINDS: readonly string[] = ["plan", "venue_plan"];

/** The Planner's own section (the first segment of the route). */
export const PLANNER_SECTION = "planner";

/** A planner page: a venue plan on screen, or the Planner's section. */
export function isPlannerPage(page: ToolPage | null | undefined): boolean {
  if (!page) return false;
  const kind = page.kind?.trim().toLowerCase() ?? "";
  return PLANNER_PAGE_KINDS.includes(kind) || sectionOf(page.route) === PLANNER_SECTION;
}

/** The refusal for a caller the planner does not let read plans. The ar / ru lines are DRAFT for native read. */
export const NO_PLANNER_ACCESS: Record<AssistantLocale, string> = {
  en: "You can't see the academy's plans: advice on a plan needs the Planning view permission.",
  // DRAFT for native read
  ar: "لا يمكنك الاطلاع على مخططات الأكاديمية: تحتاج النصيحة بشأن مخطط إلى صلاحية عرض التخطيط.",
  // DRAFT for native read
  ru: "Вы не можете видеть планы академии: для совета по плану нужно право на просмотр планирования.",
};

/** The refusal when the handle is not the plan on screen. The ar / ru lines are DRAFT for native read. */
export const NO_PLAN_ON_SCREEN: Record<AssistantLocale, string> = {
  en: "Open the plan in the Planner first, then ask again: advice is given on the plan on screen only.",
  // DRAFT for native read
  ar: "افتح المخطط في أداة التخطيط أولاً ثم اسأل مرة أخرى: تُقدَّم النصيحة على المخطط المعروض فقط.",
  // DRAFT for native read
  ru: "Сначала откройте план в Планировщике, затем спросите снова: совет даётся только по плану на экране.",
};

/**
 * The line every advice answer carries for the model: read-only, never approved. Worded so it holds no claim the output
 * check (capabilities/functions/checks.function.ts `layoutClaims`) would let a copied phrase through. The ar / ru lines are
 * DRAFT for native read.
 */
export const ADVICE_READ_ONLY: Record<AssistantLocale, string> = {
  en: "Advice only: nothing was changed. A planning concept is never called approved, certified or safe; the person changes it by hand in the Planner.",
  // DRAFT for native read
  ar: "نصيحة فقط: لم يتغير شيء، وهذه فكرة تخطيطية لا توصف أبداً بأنها معتمدة أو مصدّقة أو آمنة. يغيّر الشخص المخطط بنفسه في أداة التخطيط.",
  // DRAFT for native read
  ru: "Только совет: ничего не изменено. Это концепция, её никогда не называют одобренной, сертифицированной или безопасной; человек меняет план сам в Планировщике.",
};

const localeOf = (locale: string): AssistantLocale =>
  locale === "ar" || locale === "ru" ? locale : "en";

/** The planner's answer to "may I read plans" (`planner.canPlanNow`). */
export interface PlannerAccessLike {
  canView: boolean;
}

/** The refusal sentence for this caller, or null when the planner lets them read plans. */
export function plannerAccessRefusal(
  access: PlannerAccessLike | null,
  locale: string,
): string | null {
  return access?.canView === true ? null : NO_PLANNER_ACCESS[localeOf(locale)];
}

/** The refusal sentence for a handle that is not the plan on screen. */
export const noPlanOnScreen = (locale: string): string => NO_PLAN_ON_SCREEN[localeOf(locale)];

/** The parts of the planner's `PlanAdviceWire` the allow-list reads. */
export interface PlanAdviceLike {
  recommended: string | null;
  recommendedLabel: string | null;
  recommendedWhy: string;
  notRecommended: readonly { key: string; why: string }[];
  refusals: readonly { level: string; message: string; source: string | null; about: string }[];
  warnings: readonly { level: string; message: string; source: string | null; about: string }[];
  lines: readonly string[];
  rule: string;
  sources: readonly { source: string; readOn: string | null }[];
  figuresSource: string | null;
  figuresAsOf: string;
  missingFigures: readonly string[];
  conceptLine: string;
}

/** What the model reads of one plan's advice (fresh objects; ids, names and versions are left out). */
export interface AdviceFacts {
  plan: string;
  recommendedOption: string | null;
  recommendedLabel: string | null;
  why: string;
  notRecommended: { option: string; why: string }[];
  refusals: { about: string; message: string; source: string | null }[];
  warnings: { about: string; message: string; source: string | null }[];
  lines: string[];
  rule: string;
  sources: { source: string; readOn: string | null }[];
  figuresSource: string | null;
  figuresAsOf: string;
  missingFigures: string[];
  readOnly: string;
  conceptLine: string;
}

const finding = (f: { message: string; source: string | null; about: string }) => ({
  about: f.about,
  message: f.message,
  source: f.source,
});

/** The allow-list the model reads; `plan` is the plan's handle. */
export function adviceFacts(r: PlanAdviceLike, plan: string, locale: string): AdviceFacts {
  return {
    plan,
    recommendedOption: r.recommended,
    recommendedLabel: r.recommendedLabel,
    why: r.recommendedWhy,
    notRecommended: r.notRecommended.map((n) => ({ option: n.key, why: n.why })),
    refusals: r.refusals.map(finding),
    warnings: r.warnings.map(finding),
    lines: [...r.lines],
    rule: r.rule,
    sources: r.sources.map((s) => ({ source: s.source, readOn: s.readOn })),
    figuresSource: r.figuresSource,
    figuresAsOf: r.figuresAsOf,
    missingFigures: [...r.missingFigures],
    readOnly: ADVICE_READ_ONLY[localeOf(locale)],
    conceptLine: r.conceptLine,
  };
}

/** The tool's description: what the model may say, and what it must never say. */
export const PLANNER_TOOL_DESCRIPTION =
  "Advice on the venue plan on screen (pass its handle as `plan`): which layout option the Planner recommends and why, by its stated rule, the options it does not recommend with the reason, and every refusal with its source and the date that source was read. The figures are the plan's own; never add, change or estimate one. Give the option, the rule, each reason with its source and date, and end with the concept line exactly as given. Never call a layout, option or plan approved, certified, compliant or safe: it is a planning concept. When figures are missing or no option is recommended, say so and what to add. This changes nothing and approves nothing; the person changes the plan by hand in the Planner.";
