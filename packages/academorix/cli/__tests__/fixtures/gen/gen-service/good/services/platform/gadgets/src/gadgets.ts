import type { ActionContext, ActionResult } from "../../../lib/kit/action";
import type { AuthData } from "../../../lib/auth-data";
import type { GadgetWire, ListGadgetsRequest, RenameGadgetRequest } from "./wire";

export async function removeGadgetHandler(
  _ctx: ActionContext,
  _req: { id: string },
): Promise<ActionResult<{ removed: boolean }>> {
  return { out: { removed: true }, audit: null };
}

/** The scope the view permission is checked at: the first root of the caller's grants. */
export function gadgetRoot(a: AuthData): string {
  return a.grantedPaths[0] ?? "";
}

export function prepareGadgetKey(req: ListGadgetsRequest): string {
  return req.key.trim();
}

export async function listGadgetsHandler(
  _ctx: ActionContext,
  _req: ListGadgetsRequest,
  _key: string,
): Promise<{ items: GadgetWire[] }> {
  return { items: [] };
}

export function prepareRenameGadget(req: RenameGadgetRequest): string {
  return req.name.trim();
}

export async function renameGadgetHandler(
  _ctx: ActionContext,
  req: RenameGadgetRequest,
  name: string,
): Promise<ActionResult<GadgetWire>> {
  return { out: { id: req.id, name }, audit: null };
}
