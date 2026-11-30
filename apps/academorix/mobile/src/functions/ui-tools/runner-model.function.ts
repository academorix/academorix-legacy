import {
  checkUiFrame,
  isUiRouteId,
  isUiSheetKind,
  type Persona,
  type UiActionName,
  type UiResult,
} from "@academorix/domain";

import {
  MOBILE_ASK_FIRST,
  mobileRecord,
  mobileRoute,
  mobileSheet,
  type MobileTarget,
} from "./registry.function";

/*
 * Mobile's runner, pure half (ADR 0037; registry.test.ts). A `ui` frame becomes one operation the
 * app performs as the person — or a refusal. The tier is looked up again in the app's own copy of
 * the catalogue (`checkUiFrame`): a mismatch, an action this screen doesn't support or bad
 * arguments run nothing and answer `unavailable`. Mobile has no density, sidebar, list filters or
 * create forms the AI can open; those are always unavailable here.
 */

/** What mobile can run on any screen. */
export const MOBILE_UI_ACTIONS: readonly UiActionName[] = [
  "navigate",
  "open_drawer",
  "close_drawer",
  "open_record",
  "spotlight",
  "set_colour_mode",
  "set_language",
  "switch_academy",
  "switch_scope",
  "start_device_sign_in",
];

export type MobileOp =
  | { kind: "push"; target: MobileTarget; label: string }
  | { kind: "back" }
  | { kind: "spotlight"; anchor: string; labelKey: string }
  | { kind: "mode"; value: "light" | "dark" | "system" }
  | { kind: "language"; value: "en" | "ar" | "ru" }
  | { kind: "refuse"; reason: string };

export interface MobileUiFrame {
  uiId: string;
  action: string;
  tier: string;
  args: {
    route?: string;
    drawer?: string;
    record?: { kind: string; id: string; label: string };
    anchor?: string;
    labelKey?: string;
    mode?: string;
    locale?: string;
  };
}

const no = (reason: string): MobileOp => ({ kind: "refuse", reason });

export function planMobileOp(
  f: MobileUiFrame,
  ctx: { persona: Persona | null; screen?: readonly string[] },
): MobileOp {
  const { labelKey: _label, ...args } = f.args ?? {};
  const bad = checkUiFrame(
    { action: f.action, tier: f.tier, args },
    ctx.screen ?? MOBILE_UI_ACTIONS,
  );
  if (bad) return no(bad);
  const a = f.args;
  switch (f.action as UiActionName) {
    case "navigate": {
      const target = isUiRouteId(a.route) ? mobileRoute(a.route, ctx.persona) : null;
      return target
        ? { kind: "push", target, label: `assistant.ui.route.${a.route}` }
        : no("no_target");
    }
    case "open_drawer": {
      const target = isUiSheetKind(a.drawer)
        ? mobileSheet(a.drawer)
        : a.record
          ? mobileRecord(a.record.kind, a.record.id)
          : null;
      return target
        ? { kind: "push", target, label: `assistant.ui.sheet.${a.record?.kind ?? a.drawer}` }
        : no("no_target");
    }
    case "open_record": {
      const target = a.record ? mobileRecord(a.record.kind, a.record.id) : null;
      return target
        ? { kind: "push", target, label: `assistant.ui.sheet.${a.record!.kind}` }
        : no("no_target");
    }
    case "close_drawer":
      return { kind: "back" };
    case "spotlight":
      return { kind: "spotlight", anchor: String(a.anchor), labelKey: a.labelKey ?? "" };
    case "set_colour_mode":
      return { kind: "mode", value: a.mode as "light" | "dark" | "system" };
    case "set_language":
      return { kind: "language", value: a.locale as "en" | "ar" | "ru" };
    case "switch_academy":
    case "switch_scope":
    case "start_device_sign_in": {
      const pathname = MOBILE_ASK_FIRST[f.action as UiActionName];
      return pathname
        ? {
            kind: "push",
            target: { pathname },
            label: `assistant.ui.sheet.${f.action === "switch_scope" ? "scope" : f.action === "switch_academy" ? "academy" : "account"}`,
          }
        : no("no_target");
    }
    default:
      return no("not_on_mobile");
  }
}

/** The status word for the server. */
export const mobileStatus = (op: MobileOp, ran: boolean): UiResult =>
  op.kind === "refuse" || !ran ? "unavailable" : "done";

/** What VoiceOver / TalkBack hears (`AccessibilityInfo.announceForAccessibility`). */
export function mobileAnnouncement(
  op: MobileOp,
  ran: boolean,
): { key: string; labels?: Record<string, string> } {
  if (op.kind === "refuse" || !ran) return { key: "mobile.ai.ui.unavailable" };
  switch (op.kind) {
    case "push":
      return { key: "mobile.ai.ui.opened", labels: { place: op.label } };
    case "back":
      return { key: "mobile.ai.ui.closed" };
    case "spotlight":
      return { key: "mobile.ai.ui.spotlight", labels: { control: op.labelKey } };
    case "mode":
      return { key: "mobile.ai.ui.mode" };
    case "language":
      return { key: "mobile.ai.ui.language" };
  }
}
