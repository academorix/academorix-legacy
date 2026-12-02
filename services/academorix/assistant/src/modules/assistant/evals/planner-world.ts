import { RecordHandle } from "@academorix/domain";
import {
  CONCEPT_LINE,
  SAMPLE_ASSUMPTIONS,
  adviseOptions,
  type PositionedOption,
} from "@academorix/venue";
import { z } from "zod";

import { coded } from "#lib/errors";
import type { HandleRecord } from "../../chat/functions/handles.function";
import type { ReadTool } from "../../chat/functions/types.function";
import {
  PLANNER_TOOL_DESCRIPTION,
  adviceFacts,
  noPlanOnScreen,
  plannerAccessRefusal,
  type PlanAdviceLike,
} from "../../agent/functions/planner-rule.function";

/*
 * The eval world for Planner advice (ACA-1310). `planner_advise_options` runs through the same pure rules as the real tool
 * (agent/functions/planner-rule.function.ts: the planner's canView answer, the plan-on-screen handle, the model's
 * allow-list) and the engine's real `adviseOptions` on the brief's sample plan, so a case proves what the model is sent and
 * what it may say. The planner's answer to "may this person read plans" is the case's `plannerView`. Pure: no Encore.
 */

/** The plan on screen in the eval world: handle r1, never its id in anything the model reads. */
export const PLAN_ON_SCREEN: HandleRecord = {
  kind: "plan",
  id: "vpl_world_al_ain_north",
  label: "this plan",
};

/** The question's known records on a planner page: the plan on screen as r1. */
export const PLAN_HANDLES: [string, HandleRecord][] = [["r1", PLAN_ON_SCREEN]];

const pitch = (name: string, w: number, d: number, parts?: number) => ({
  kind: parts ? "football" : "futsal",
  name,
  w,
  d,
  ...(parts ? { parts } : {}),
});
const padel = (n: number) => ({ kind: "padel", name: `Padel ${n}`, w: 20, d: 10 });
const clubhouse = { kind: "reception", name: "Clubhouse", w: 12, d: 10 };

/** The brief's sample plan: Al Ain North, 100 x 60 m, options A, B and C. */
const OPTIONS: PositionedOption[] = [
  {
    key: "A",
    label: "Football first",
    spaces: [pitch("Pitch 60 x 40", 60, 40, 2), pitch("Pitch 40 x 20", 40, 20), clubhouse],
  },
  {
    key: "B",
    label: "Mixed",
    spaces: [pitch("Pitch 60 x 40", 60, 40, 2), padel(1), padel(2), clubhouse],
  },
  {
    key: "C",
    label: "Courts",
    spaces: [
      pitch("Pitch 1", 40, 20),
      pitch("Pitch 2", 40, 20),
      padel(1),
      padel(2),
      padel(3),
      clubhouse,
    ],
  },
];

/** The planner's answer for the sample plan, as `planner.planAdvice` sends it. */
export function worldAdvice(): PlanAdviceLike {
  const a = adviseOptions({
    plot: { w: 100, d: 60, bearingDeg: 90 },
    options: OPTIONS,
    assumptions: SAMPLE_ASSUMPTIONS,
    evidence: {
      waitingList: 31,
      enquiries: 0,
      hireRequests: 22,
      period: "last month",
      groups: [
        { label: "U10 Boys", count: 14 },
        { label: "U12 Girls", count: 9 },
      ],
    },
  });
  return {
    recommended: a.recommended,
    recommendedLabel: OPTIONS.find((o) => o.key === a.recommended)?.label ?? null,
    recommendedWhy: a.recommendedWhy,
    notRecommended: a.notRecommended,
    refusals: a.refusals,
    warnings: a.warnings,
    lines: a.lines,
    rule: a.rule,
    sources: [],
    figuresSource: SAMPLE_ASSUMPTIONS.source,
    figuresAsOf: "2026-11-16T09:00:00.000Z",
    missingFigures: [],
    conceptLine: CONCEPT_LINE,
  };
}

/** The planner tool of the eval world; `canView` is the planner's own answer for the case's caller. */
export function plannerWorldTools(canView: boolean): ReadTool[] {
  return [
    {
      kind: "read",
      name: "planner_advise_options",
      description: PLANNER_TOOL_DESCRIPTION,
      audiences: ["staff"],
      input: z.object({ plan: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const refused = plannerAccessRefusal({ canView }, ctx.locale);
        if (refused) throw coded.permissionDenied("assistant_planning_view_required", refused);
        const q = z.object({ plan: RecordHandle }).parse(i ?? {});
        if (!ctx.handles.get(q.plan, "plan"))
          throw coded.invalidArgument("assistant_plan_not_on_screen", noPlanOnScreen(ctx.locale));
        const model = adviceFacts(worldAdvice(), q.plan, ctx.locale);
        return { model, raw: model, records: 1 };
      },
    },
  ];
}
