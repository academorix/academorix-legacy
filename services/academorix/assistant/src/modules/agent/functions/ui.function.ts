import {
  GUIDE_MANIFEST,
  isUiActionName,
  UI_ACTION_NAMES,
  UI_ACTIONS,
  uiTierOf,
  UI_ROUTES,
  type AiPermissionId,
  type GuideManifestEntry,
  type UiActionName,
  type UiApp,
  type UiRouteId,
} from "@academorix/domain";

import type { Handles, HandleKind } from "../../chat/functions/handles.function";
import type { UiArgsWire, UiTool } from "../../chat/functions/types.function";

/*
 * Client UI tools (ADR 0037): Academorix AI moves around the person's app through catalogued
 * actions only. The server offers the model
 *
 *     the catalogue  ∩  what the screen registered (`ask.context.uiActions`)
 *                    ∩  the person's AI permissions (App control: app.navigate / app.appearance /
 *                       app.ask_first)
 *
 * and only while `ai.uiTools` is on for the academy, never in a web turn (rule 4). The tier comes
 * from the catalogue, never from the model; ask-first actions run only after the person's yes in
 * the same turn (turn.ts); at most UI_ACTIONS_PER_TURN per question, one navigate per step. The
 * person's app runs the action with their own session and answers a status word, which reaches
 * the model as a status word only — never as permission or page content. Pure.
 */

const ALL_AUDIENCES = ["staff", "family", "athlete", "coach", "owner", "finance"] as const;

/** The catalogue's tools, as the agent offers them (each its own name, tier and schema). */
export const UI_TOOLS: readonly UiTool[] = UI_ACTION_NAMES.map((action) => ({
  kind: "ui",
  name: action,
  action,
  tier: uiTierOf(action),
  description: UI_ACTIONS[action].description,
  audiences: ALL_AUDIENCES,
  input: UI_ACTIONS[action].args,
}));

/** The screen's registered actions: catalogue names only, each once (anything else is dropped). */
export function screenActions(list: unknown): UiActionName[] {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter(isUiActionName))];
}

/**
 * The UI tools for this turn. `on` is `ai.uiTools` for the academy; `web` a web-mode turn (none);
 * `screen` what the page registered (none registered = none offered); `allowed` the person's AI
 * permissions (null while `ai.permissions` is off: the tier's permission isn't narrowed).
 */
export function uiToolsFor(o: {
  on: boolean;
  web: boolean;
  screen: readonly string[];
  allowed: ReadonlySet<AiPermissionId> | null;
  /** The anchors spotlight may name (ids only), appended to its description. */
  anchors?: string;
}): UiTool[] {
  if (!o.on || o.web) return [];
  const screen = new Set(screenActions(o.screen));
  return UI_TOOLS.filter(
    (t) => screen.has(t.action) && (!o.allowed || o.allowed.has(UI_ACTIONS[t.action].permission)),
  ).map((t) =>
    t.action === "spotlight" && o.anchors !== undefined
      ? { ...t, description: `${t.description} Anchors: ${o.anchors || "none"}.` }
      : t,
  );
}

export const UI_LIMIT = "That's enough moving around for one answer: answer with what you have.";
export const UI_OTHER_APP = "That page isn't in this app: tell the person where it is instead.";
export const UI_NOT_OPENABLE = "That record can't be opened in the app: name it instead.";
export const UI_UNKNOWN_ANCHOR =
  "That control isn't in the guide map: describe where it is in words.";

/** Handle kinds and the record type the apps open them as (bookings and goals have no drawer). */
const RECORD_OF: Partial<Record<HandleKind, string>> = {
  athlete: "athlete",
  team: "team",
  session: "session",
  invoice: "invoice",
  board: "board",
};

export type ResolvedUiArgs = { ok: true; args: UiArgsWire } | { ok: false; error: string };

/**
 * The checked arguments with handles resolved to `{ kind, id, label }` (as the turn knows them),
 * and spotlight's anchor resolved to its label from the manifest. An unknown handle, a record the
 * apps can't open, an anchor not in the manifest (or for another app, or needing a permission the
 * person lacks) is refused as a tool error.
 */
export function resolveUiArgs(
  action: UiActionName,
  input: Record<string, unknown>,
  ctx: {
    handles: Handles;
    app: UiApp | null;
    can(permission: string): boolean;
    manifest?: Readonly<Record<string, GuideManifestEntry>>;
  },
): ResolvedUiArgs {
  const args: UiArgsWire = {};
  for (const k of [
    "route",
    "drawer",
    "list",
    "filter",
    "value",
    "text",
    "flow",
    "mode",
    "density",
    "state",
    "locale",
  ] as const)
    if (typeof input[k] === "string") args[k] = input[k];
  if (typeof input.record === "string") {
    const r = ctx.handles.get(input.record);
    if (!r) return { ok: false, error: "Unknown record: use a handle from a tool result." };
    const kind = RECORD_OF[r.kind];
    if (!kind) return { ok: false, error: UI_NOT_OPENABLE };
    if (action === "open_drawer" && args.drawer !== kind)
      return { ok: false, error: UI_NOT_OPENABLE };
    args.record = { kind, id: r.id, label: r.label };
  }
  if (
    args.route &&
    ctx.app &&
    !(UI_ROUTES[args.route as UiRouteId]?.apps as readonly UiApp[] | undefined)?.includes(ctx.app)
  )
    return { ok: false, error: UI_OTHER_APP };
  if (action === "spotlight") {
    const manifest = ctx.manifest ?? GUIDE_MANIFEST;
    const anchor = String(input.anchor ?? "");
    const e = Object.hasOwn(manifest, anchor) ? manifest[anchor] : undefined;
    if (!e || (ctx.app && !e.apps.includes(ctx.app)) || (e.permission && !ctx.can(e.permission)))
      return { ok: false, error: UI_UNKNOWN_ANCHOR };
    args.anchor = anchor;
    args.labelKey = e.label;
  }
  return { ok: true, args };
}

const LANG: Record<string, Record<string, string>> = {
  en: { en: "English", ar: "Arabic", ru: "Russian" },
  ar: { en: "الإنجليزية", ar: "العربية", ru: "الروسية" },
  ru: { en: "английский", ar: "арабский", ru: "русский" },
};

/**
 * The server-built yes / no question for an ask-first action, in the person's language (never
 * the model's words). ar / ru are drafts for the native read (plan §8).
 */
export function askFirstQuestion(action: UiActionName, args: UiArgsWire, locale: string): string {
  const l = locale === "ar" || locale === "ru" ? locale : "en";
  const lang = LANG[l]![args.locale ?? "en"] ?? args.locale ?? "";
  const q: Record<string, Record<string, string>> = {
    en: {
      set_language: `Switch the app to ${lang}?`,
      switch_academy: "Open the academy switcher?",
      switch_scope: "Open the view switcher (branch or team)?",
      start_device_sign_in: "Start signing in on another device?",
    },
    ar: {
      set_language: `هل تريد تحويل التطبيق إلى ${lang}؟`,
      switch_academy: "هل تريد فتح مبدّل الأكاديمية؟",
      switch_scope: "هل تريد فتح مبدّل العرض (فرع أو فريق)؟",
      start_device_sign_in: "هل تريد بدء تسجيل الدخول على جهاز آخر؟",
    },
    ru: {
      set_language: `Переключить приложение на ${lang} язык?`,
      switch_academy: "Открыть выбор академии?",
      switch_scope: "Открыть выбор вида (филиал или команда)?",
      start_device_sign_in: "Начать вход на другом устройстве?",
    },
  };
  return q[l]![action] ?? q.en![action] ?? "Go ahead?";
}

/** Yes / No option labels for that question. */
export function askFirstOptions(locale: string): { id: string; label: string }[] {
  const l = locale === "ar" ? ["نعم", "لا"] : locale === "ru" ? ["Да", "Нет"] : ["Yes", "No"];
  return [
    { id: "yes", label: l[0]! },
    { id: "no", label: l[1]! },
  ];
}
