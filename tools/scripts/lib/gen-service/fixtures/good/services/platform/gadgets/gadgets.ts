import type { ActionContext, ActionResult } from "../../lib/kit/action";

export async function removeGadgetHandler(
  _ctx: ActionContext,
  _req: { id: string },
): Promise<ActionResult<{ removed: boolean }>> {
  return { out: { removed: true }, audit: null };
}
