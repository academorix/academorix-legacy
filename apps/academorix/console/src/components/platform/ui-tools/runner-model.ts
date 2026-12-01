import {
  checkUiFrame,
  isUiRouteId,
  isUiSheetKind,
  UI_LISTS,
  type UiActionName,
  type UiCreateFlow,
  type UiListId,
  type UiResult,
  type UiTier,
} from "@academorix/domain";

import { OPEN_ACCOUNT_EVENT } from "../events";
import {
  CONSOLE_CREATE,
  listPath,
  recordPath,
  routePath,
  sheetEvent,
  CONSOLE_ROUTES,
} from "./registry";

/*
 * The console runner's pure half (ADR 0037 §§4–8; `scripts/__tests__/ui-tools.test.mjs`). A `ui` frame from
 * the server becomes one operation the runner performs with the person's own session — or a
 * refusal. The runner looks the tier up again in its own copy of the catalogue (`checkUiFrame`)
 * and refuses a frame whose tier doesn't match, an action the screen didn't register, or bad
 * arguments: the answer is then `unavailable`, and nothing runs. Nothing here presses a control,
 * submits a form or reads the page's content.
 */

/** Ask the shell to open the academy switcher (the person picks). */
export const OPEN_ACADEMY_SWITCHER_EVENT = "academorix:open-academy-switcher";

export type ColourMode = "light" | "dark" | "system";
export type DensityValue = "comfortable" | "compact";
export type SidebarValue = "expanded" | "collapsed";

export type UiOp =
  | { kind: "navigate"; path: string; label: string }
  | { kind: "event"; name: string; label: string; detail?: Record<string, unknown> }
  | { kind: "close" }
  | { kind: "spotlight"; anchor: string; labelKey: string }
  | { kind: "focusAnchor"; anchor: string; label: string }
  | { kind: "colourMode"; value: ColourMode }
  | { kind: "density"; value: DensityValue }
  | { kind: "sidebar"; value: SidebarValue }
  | { kind: "language"; value: "en" | "ar" | "ru" }
  | { kind: "refuse"; reason: string };

export interface UiFrameLike {
  uiId: string;
  action: string;
  tier: string;
  args: {
    route?: string;
    drawer?: string;
    record?: { kind: string; id: string; label: string };
    list?: string;
    filter?: string;
    value?: string;
    text?: string;
    anchor?: string;
    labelKey?: string;
    flow?: string;
    mode?: string;
    density?: string;
    state?: string;
    locale?: string;
  };
}

/** The i18n key of a route's name (also used for the sidebar's nav anchors). */
const routeLabel = (id: string) => `assistant.ui.route.${id}`;
const sheetLabel = (kind: string) => `assistant.ui.sheet.${kind}`;

/** The operation a checked frame becomes on the console, or a refusal. */
export function planUiOp(
  f: UiFrameLike,
  ctx: { pathname: string; search: string; screen: readonly string[] },
): UiOp {
  const bad = checkUiFrame(
    {
      action: f.action,
      tier: f.tier,
      args: Object.fromEntries(Object.entries(f.args ?? {}).filter(([k]) => k !== "labelKey")),
    },
    ctx.screen,
  );
  if (bad) return { kind: "refuse", reason: bad };
  const a = f.args;
  const action = f.action as UiActionName;
  switch (action) {
    case "navigate": {
      const path = isUiRouteId(a.route) ? routePath(a.route) : null;
      return path
        ? { kind: "navigate", path, label: routeLabel(a.route!) }
        : { kind: "refuse", reason: "no_target" };
    }
    case "open_drawer": {
      if (isUiSheetKind(a.drawer)) {
        const name = sheetEvent(a.drawer);
        return name
          ? { kind: "event", name, label: sheetLabel(a.drawer) }
          : { kind: "refuse", reason: "no_target" };
      }
      const path = a.record ? recordPath(a.record.kind, a.record.id) : null;
      return path
        ? { kind: "navigate", path, label: sheetLabel(a.record!.kind) }
        : { kind: "refuse", reason: "no_target" };
    }
    case "open_record": {
      const path = a.record ? recordPath(a.record.kind, a.record.id) : null;
      return path
        ? { kind: "navigate", path, label: sheetLabel(a.record!.kind) }
        : { kind: "refuse", reason: "no_target" };
    }
    case "close_drawer":
      return { kind: "close" };
    case "set_filter":
    case "set_search": {
      const list = a.list as UiListId;
      const path = listPath(
        list,
        action === "set_filter"
          ? { filter: a.filter ?? "", value: a.value ?? "" }
          : { search: a.text ?? "" },
        ctx,
      );
      return path
        ? { kind: "navigate", path, label: routeLabel(UI_LISTS[list].route) }
        : { kind: "refuse", reason: "no_target" };
    }
    case "spotlight":
      return { kind: "spotlight", anchor: a.anchor!, labelKey: a.labelKey ?? "" };
    case "open_create": {
      const path = CONSOLE_CREATE[a.flow as UiCreateFlow];
      return path
        ? { kind: "navigate", path, label: `assistant.ui.create.${a.flow}` }
        : { kind: "refuse", reason: "no_target" };
    }
    case "set_colour_mode":
      return { kind: "colourMode", value: a.mode as ColourMode };
    case "set_density":
      return { kind: "density", value: a.density as DensityValue };
    case "set_sidebar":
      return { kind: "sidebar", value: a.state as SidebarValue };
    case "set_language":
      return { kind: "language", value: a.locale as "en" | "ar" | "ru" };
    case "switch_academy":
      return { kind: "event", name: OPEN_ACADEMY_SWITCHER_EVENT, label: sheetLabel("academy") };
    case "switch_scope":
      return { kind: "focusAnchor", anchor: "header.scopeSwitcher", label: sheetLabel("scope") };
    case "start_device_sign_in":
      return {
        kind: "event",
        name: OPEN_ACCOUNT_EVENT,
        label: sheetLabel("account"),
        detail: { view: "root" },
      };
  }
}

/** A value an undo-tier action replaced, so Undo can put it back. */
export type UndoValue =
  | { kind: "colourMode"; value: ColourMode }
  | { kind: "density"; value: string }
  | { kind: "sidebar"; value: string };

/** The operation Undo runs: the same setting, set back to what it was. */
export function undoOp(previous: UndoValue): UiOp {
  switch (previous.kind) {
    case "colourMode":
      return { kind: "colourMode", value: previous.value };
    case "density":
      return { kind: "density", value: previous.value as DensityValue };
    case "sidebar":
      return { kind: "sidebar", value: previous.value as SidebarValue };
  }
}

/** Whether an action of this tier gets an Undo in the reply. */
export const hasUndo = (tier: UiTier | string) => tier === "undo";

/** The status word for the server after running an operation. */
export const statusOf = (op: UiOp, ran: boolean): UiResult =>
  op.kind === "refuse" || !ran ? "unavailable" : "done";

/**
 * The UI actions the console can run on this screen: the ones that work everywhere, plus a list's
 * filter and search while that list's page is open (its table registers them).
 */
export const CONSOLE_GLOBAL_ACTIONS: readonly UiActionName[] = [
  "navigate",
  "open_drawer",
  "close_drawer",
  "open_record",
  "spotlight",
  "open_create",
  "set_colour_mode",
  "set_density",
  "set_sidebar",
  "set_language",
  "switch_academy",
  "switch_scope",
  "start_device_sign_in",
];

/** Whether `pathname` is a list's page (its table may register set_filter / set_search). */
export function listOnPath(pathname: string): UiListId | null {
  const bare = (pathname.split(/[?#]/)[0] ?? pathname).replace(/\/+$/, "") || "/";
  for (const [id, l] of Object.entries(UI_LISTS))
    if ((CONSOLE_ROUTES as Record<string, string>)[l.route] === bare) return id as UiListId;
  return null;
}

/**
 * What a screen reader hears after an AI change (ADR 0037 §8): a catalogue key and the label keys
 * it names (the runner translates both). Every operation is announced, a refusal too.
 */
export function announcementFor(
  op: UiOp,
  ran: boolean,
): { key: string; labels?: Record<string, string> } {
  if (op.kind === "refuse" || !ran) return { key: "console.assistant.ui.unavailable" };
  switch (op.kind) {
    case "navigate":
    case "event":
    case "focusAnchor":
      return { key: "console.assistant.ui.announce.opened", labels: { place: op.label } };
    case "close":
      return { key: "console.assistant.ui.announce.closed" };
    case "spotlight":
      return { key: "console.assistant.ui.announce.spotlight", labels: { control: op.labelKey } };
    case "colourMode":
      return {
        key: "console.assistant.ui.announce.mode",
        labels: { mode: `console.assistant.ui.mode.${op.value}` },
      };
    case "density":
      return { key: "console.assistant.ui.announce.density" };
    case "sidebar":
      return { key: "console.assistant.ui.announce.sidebar" };
    case "language":
      return { key: "console.assistant.ui.announce.language" };
  }
}
