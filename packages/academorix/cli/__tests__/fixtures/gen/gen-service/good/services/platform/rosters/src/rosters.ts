import type { ActionContext, ActionResult } from "../../../lib/kit/action";
import type { RegisterRosterRequest, RosterWire } from "./wire";

/** Answers before the session is read: the service is switched off. */
export function rosterGate(): void {}

export async function rosterLinksHandler(_ctx: ActionContext): Promise<{ items: RosterWire[] }> {
  return { items: [] };
}

export function prepareRegisterRoster(req: RegisterRosterRequest): string {
  return req.name.trim();
}

export async function registerRosterHandler(
  _ctx: ActionContext,
  _req: RegisterRosterRequest,
  name: string,
): Promise<ActionResult<{ id: string; created: boolean }>> {
  return { out: { id: name, created: true }, audit: null };
}

export function prepareNoteRoster(req: { id: string; note: string }): string {
  return req.note.trim();
}

export async function noteRosterHandler(
  _ctx: ActionContext,
  req: { id: string },
  note: string,
): Promise<RosterWire> {
  return { id: req.id, note };
}

export function finishNoteRoster(out: RosterWire): RosterWire {
  return out;
}

export async function touchRosterHandler(
  _ctx: ActionContext,
  req: { id: string },
): Promise<RosterWire> {
  return { id: req.id, note: null };
}

export async function onRosterNoted(_msg: { id: string }): Promise<void> {}
