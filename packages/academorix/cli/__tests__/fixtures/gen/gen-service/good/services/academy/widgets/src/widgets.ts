import type { ActionContext, ActionResult } from "../../../lib/kit/action";
import type { WidgetDraftWire, WidgetWire } from "./wire";

export async function listWidgetsHandler(
  _ctx: ActionContext,
  _req: { includeArchived?: boolean },
): Promise<{ items: WidgetWire[] }> {
  return { items: [] };
}

export async function widgetSummaryHandler(_ctx: ActionContext): Promise<{ total: number }> {
  return { total: 0 };
}

export function prepareCreateWidget(req: WidgetDraftWire): WidgetDraftWire {
  return { name: req.name.trim() };
}

export async function createWidgetHandler(
  _ctx: ActionContext,
  _req: WidgetDraftWire,
  draft: WidgetDraftWire,
): Promise<ActionResult<WidgetWire>> {
  return { out: { id: "wid_1", name: draft.name }, audit: null };
}

export async function renameWidgetHandler(
  _ctx: ActionContext,
  req: { id: string; name: string },
): Promise<ActionResult<WidgetWire>> {
  return { out: { id: req.id, name: req.name }, audit: null };
}
