import type { ActionContext, ActionResult } from "../../lib/kit/action";
import type { ThingDraftWire, ThingWire } from "./wire";

export async function listThingsHandler(_ctx: ActionContext): Promise<{ items: ThingWire[] }> {
  return { items: [] };
}

export async function createThingHandler(
  _ctx: ActionContext,
  req: ThingDraftWire,
): Promise<ActionResult<ThingWire>> {
  return { out: { id: req.name }, audit: null };
}
