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

/** The gate: answers before the session is read. */
export function thingGate(): void {}

/** Runs after the commit; may throw. */
export function finishThing(out: ThingWire): ThingWire {
  return out;
}

export function prepareThingDraft(req: ThingDraftWire): string {
  return req.name.trim();
}

/** A prepare that takes the caller and may call another service (awaited). */
export async function prepareThingForCaller(a: AuthData, req?: { name: string }): Promise<string> {
  return `${a.tenantID}:${req?.name ?? ""}`;
}

/** Runs inside the replay, before the database is opened. */
export async function beforeThing(a: AuthData, _req: ThingDraftWire): Promise<string> {
  return a.tenantID;
}

/** Runs after the commit and before the audit line. */
export async function afterThingCommit(
  _a: AuthData,
  _req: ThingDraftWire,
  _out: ThingWire,
): Promise<void> {}

/** A finish that also takes the caller and the request. */
export function finishThingFor(out: ThingWire, _a: AuthData, _req: unknown): ThingWire {
  return out;
}
