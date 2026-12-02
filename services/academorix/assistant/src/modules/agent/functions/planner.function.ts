import { RecordHandle } from "@academorix/domain";
import { planner } from "~encore/clients";
import { z } from "zod";

import type { AuthData } from "#lib/auth-data";
import { coded } from "#lib/errors";
import type { ReadTool } from "../../chat/functions/types.function";
import {
  PLANNER_TOOL_DESCRIPTION,
  adviceFacts,
  noPlanOnScreen,
  plannerAccessRefusal,
} from "./planner-rule.function";

/*
 * Planner advice in the Assistant (ACA-1310, planner row P6): the read-only tool `planner_advise_options`, offered only on
 * a planner page (agent/functions/index.ts `toolsFor` with `page`, planner-rule.function.ts `isPlannerPage`).
 *
 * Every step runs AS THE CALLER, in this order:
 * 1. The planner's own answer to "may this person read plans" (`planner.canPlanNow`); without `canView` nothing is read and
 *    the tool answers one stable sentence in the person's language. Never worked out here (AGENTS rule 5).
 * 2. The plan is the one on screen, by its handle; a made-up handle or another kind of record is refused.
 * 3. The planner loads the plan and runs `adviseOptions` on its stored figures (`planner.planAdvice`, which checks the
 *    caller again and answers `not_found` to anyone else). The model never sends a figure.
 * 4. The model reads the allow-list of planner-rule.function.ts only.
 * Nothing here writes, and there is no approval card: a change is made by hand in the Planner.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export function plannerTools(a: Caller): ReadTool[] {
  return [
    {
      kind: "read",
      name: "planner_advise_options",
      description: PLANNER_TOOL_DESCRIPTION,
      audiences: ["staff"],
      input: z.object({ plan: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const access = await planner.canPlanNow({ authData: a });
        const refused = plannerAccessRefusal(access, ctx.locale);
        if (refused) throw coded.permissionDenied("assistant_planning_view_required", refused);
        const q = z.object({ plan: RecordHandle }).parse(i ?? {});
        const plan = ctx.handles.get(q.plan, "plan");
        if (!plan)
          throw coded.invalidArgument("assistant_plan_not_on_screen", noPlanOnScreen(ctx.locale));
        const r = await planner.planAdvice({ id: plan.id }, { authData: a });
        const model = adviceFacts(r, q.plan, ctx.locale);
        return { model, raw: model, records: 1 };
      },
    },
  ];
}
