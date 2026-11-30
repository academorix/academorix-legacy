import type { ActionContext, ActionResult } from "../../../lib/kit/action";
import type { AuthData } from "../../../lib/auth-data";
import type { ListMetasRequest, MetaDraft, MetaWire } from "./wire";

export async function listMetasHandler(
  _ctx: ActionContext,
  _req: ListMetasRequest,
): Promise<{ items: MetaWire[] }> {
  return { items: [] };
}

export async function summariseMetasHandler(_ctx: ActionContext): Promise<{ count: number }> {
  return { count: 0 };
}

export async function plainMetaHandler(
  _ctx: ActionContext,
  req: MetaDraft,
): Promise<ActionResult<MetaWire>> {
  return { out: { id: "met_1", name: req.name }, audit: null };
}

export async function appMetaHandler(
  _ctx: ActionContext,
  req: MetaDraft,
): Promise<ActionResult<MetaWire>> {
  return { out: { id: "met_1", name: req.name }, audit: null };
}

export async function inputMetaHandler(
  _ctx: ActionContext,
  req: MetaDraft,
): Promise<ActionResult<MetaWire>> {
  return { out: { id: "met_1", name: req.name }, audit: null };
}

export async function liveMetaHandler(
  _ctx: ActionContext,
  req: MetaDraft,
): Promise<ActionResult<MetaWire>> {
  return {
    out: { id: "met_1", name: req.name },
    audit: null,
    live: [{ scopePath: "root", id: "met_1", op: "create" }],
  };
}

/** The scope the permission is checked at: the first root of the caller's grants. */
export function metaRoot(a: AuthData): string {
  return a.grantedPaths[0] ?? "";
}

export function prepareFullMeta(req: { id: string; name: string }): string {
  return req.name.trim();
}

export async function fullMetaHandler(
  _ctx: ActionContext,
  req: { id: string; name: string },
  name: string,
): Promise<ActionResult<MetaWire>> {
  return {
    out: { id: "met_1", name: req.name || name },
    audit: null,
    live: [{ scopePath: "root", id: "met_1", op: "update" }],
  };
}

export async function afterFullMeta(
  _a: AuthData,
  _req: { id: string; name: string },
  _out: MetaWire,
): Promise<void> {}

export function finishFullMeta(out: MetaWire): MetaWire {
  return out;
}
