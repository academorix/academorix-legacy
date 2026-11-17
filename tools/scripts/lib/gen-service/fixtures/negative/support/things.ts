import type { ActionContext, ActionResult } from "../../lib/kit/action";
import type { AuthData } from "../../lib/auth-data";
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

export function thingRoot(a: AuthData): string {
  return a.grantedPaths[0] ?? "";
}

export function prepareThingName(req: { name: string }): string {
  return req.name;
}
