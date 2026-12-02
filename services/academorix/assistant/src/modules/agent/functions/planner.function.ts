import { RecordHandle } from "@academorix/domain";
import { z } from "zod";

import type { AuthData } from "#lib/auth-data";
import { coded } from "#lib/errors";
import {
  planAdviceContext,
  plannerAccessContext,
} from "../../assistant/functions/context.function";
import type { ReadTool } from "../../chat/functions/types.function";
import {
  PLANNER_TOOL_DESCRIPTION,
  adviceFacts,
  noPlanOnScreen,
  plannerAccessRefusal,
} from "./planner-rule.function";

/*
 * Planner advice in the Assistant (ACA-1310, planner row P6): the read-only tool `planner_advise_options`, offered only on
 * a planner page (agent/functions/index.ts `toolsFor` with `page`, planner-rule.function.ts `isPlannerPage`). Its name is
 * declared beside it (planner-names.function.ts) and only registered by the agent's closed set (names.function.ts).
 *
 * Every step runs AS THE CALLER, in this order. The planner is called only through the Assistant's context builders
 * (assistant/functions/context.function.ts), never from this file (ADR 0084 section 7, `assistant-imports-domain`):
 * 1. The planner's own answer to "may this person read plans" (`plannerAccessContext`, `planner.canPlanNow`); without
 *    `canView` nothing is read and the tool answers one stable sentence in the person's language. Never worked out here
 *    (AGENTS rule 5).
 * 2. The plan is the one on screen, by its handle; a made-up handle or another kind of record is refused.
 * 3. The planner loads the plan and runs `adviseOptions` on its stored figures (`planAdviceContext`, `planner.planAdvice`,
 *    which checks the caller again and answers `not_found` to anyone else). The model never sends a figure.
 * 4. The model reads the allow-list of planner-rule.function.ts only.
 * Nothing here writes, and there is no approval card: a change is made by hand in the Planner.
 */

type Caller = AuthData & { tenantID: string; userID: string };

/**
 * The planner's Assistant tools for this caller: `planner_advise_options` only.
 *
 * @param a - the signed-in caller; every planner call runs as them.
 * @returns the read tool (index.ts offers it only on a planner page).
 */
export function plannerTools(a: Caller): ReadTool[] {
  return [
    {
      kind: "read",
      name: "planner_advise_options",
      description: PLANNER_TOOL_DESCRIPTION,
      audiences: ["staff"],
      input: z.object({ plan: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const access = await plannerAccessContext(a);
        const refused = plannerAccessRefusal(access, ctx.locale);
        if (refused) throw coded.permissionDenied("assistant_planning_view_required", refused);
        const q = z.object({ plan: RecordHandle }).parse(i ?? {});
        const plan = ctx.handles.get(q.plan, "plan");
        if (!plan)
          throw coded.invalidArgument("assistant_plan_not_on_screen", noPlanOnScreen(ctx.locale));
        const r = await planAdviceContext(plan.id, a);
        const model = adviceFacts(r, q.plan, ctx.locale);
        return { model, raw: model, records: 1 };
      },
    },
  ];
}
