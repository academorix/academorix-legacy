import { z } from "../core/zod";

import type { AiPermissionId } from "../ai/ai-permissions";
import { RECORD_TYPE_KEYS } from "../people/records";
import {
  isListFilterValue,
  isUiSheetKind,
  UI_DRAWER_KINDS,
  UI_LIST_IDS,
  UI_LISTS,
  UI_ROUTE_IDS,
  UI_SHEET_KINDS,
  type UiListId,
} from "./ui-routes";

/*
 * The catalogue of UI actions Academorix AI may run in the person's app (ADR 0037 §1). Shared by
 * the server (which offers the model only these, sets the tier from here and checks the
 * arguments) and both apps (which look the tier up again in this same catalogue and refuse a
 * frame whose tier doesn't match). There is no "open any URL" or "click this element": routes,
 * drawers and lists are typed ids (ui-routes.ts), spotlight names a guide anchor.
 *
 * Tiers:
 * - automatic   runs at once; the reply lists it as a step
 * - undo        runs at once; the reply has Undo, which restores the previous value
 * - ask_first   the server asks the person yes / no first (a server-built `ask`); runs only on yes
 * The "never" tier (submit, pay, delete, change permissions, settings that affect other people)
 * is NOT in the catalogue: the agent spotlights the control with "Press here" and the person
 * presses. `ui-actions.test.ts` holds that line.
 */

export const UI_TIERS = ["automatic", "undo", "ask_first"] as const;
export type UiTier = (typeof UI_TIERS)[number];

/** What the client answers for a `ui` frame. A status word only: never a permission. */
export const UI_RESULTS = ["done", "undone", "declined", "unavailable"] as const;
export type UiResult = (typeof UI_RESULTS)[number];
export const isUiResult = (v: unknown): v is UiResult =>
  typeof v === "string" && (UI_RESULTS as readonly string[]).includes(v);

/** At most this many UI actions in one question (ADR 0037 §7). */
export const UI_ACTIONS_PER_TURN = 5;

/** A per-question record handle (`r1`…); the server resolves it, the model never sees ids. */
const Handle = z.string().check(z.regex(/^r\d{1,3}$/));
/** A guide anchor name (`invoices.sendReminder`, `nav.finance.invoices`). */
export const GUIDE_ANCHOR_ID = /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9_]+){1,4}$/;
const Anchor = z.string().check(z.regex(GUIDE_ANCHOR_ID));

export const COLOUR_MODES = ["light", "dark", "system"] as const;
export const DENSITIES = ["comfortable", "compact"] as const;
export const SIDEBAR_STATES = ["expanded", "collapsed"] as const;
export const UI_LOCALES = ["en", "ar", "ru"] as const;

/** Create flows the AI may open (never submit). Each app maps them to its own create screen. */
export const UI_CREATE_FLOWS = [
  "athlete",
  "team",
  "session",
  "invoice",
  "lead",
  "campaign",
  "staff_invite",
] as const;
export type UiCreateFlow = (typeof UI_CREATE_FLOWS)[number];

const routeEnum = z.enum(UI_ROUTE_IDS as [string, ...string[]]);
const listEnum = z.enum(UI_LIST_IDS as [string, ...string[]]);

const OpenDrawerArgs = z
  .strictObject({
    drawer: z.enum(UI_DRAWER_KINDS as unknown as [string, ...string[]]),
    /** Required for a record drawer (the record's handle); never for a named sheet. */
    record: z.optional(Handle),
  })
  .check(
    z.superRefine((v, ctx) => {
      if (isUiSheetKind(v.drawer) === !!v.record)
        ctx.addIssue({
          code: "custom",
          message: "a record drawer needs record; a named sheet takes none",
          path: ["record"],
        });
    }),
  );

const SetFilterArgs = z
  .strictObject({
    list: listEnum,
    filter: z.string().check(z.minLength(1), z.maxLength(40)),
    value: z.string().check(z.minLength(1), z.maxLength(40)),
  })
  .check(
    z.superRefine((v, ctx) => {
      if (!isListFilterValue(v.list as UiListId, v.filter, v.value))
        ctx.addIssue({ code: "custom", message: "not an allowed filter value", path: ["value"] });
    }),
  );

const SetSearchArgs = z
  .strictObject({ list: listEnum, text: z.string().check(z.trim(), z.maxLength(80)) })
  .check(
    z.superRefine((v, ctx) => {
      if (!UI_LISTS[v.list as UiListId].search)
        ctx.addIssue({ code: "custom", message: "this list has no search", path: ["list"] });
    }),
  );

interface UiActionDef {
  tier: UiTier;
  /** The AI permission (plan §14 "App control") that allows it. */
  permission: AiPermissionId;
  args: z.ZodMiniType;
  /** What the model reads (English; the model answers in the person's language). */
  description: string;
}

const NoArgs = z.strictObject({});

export const UI_ACTIONS = {
  navigate: {
    tier: "automatic",
    permission: "app.navigate",
    args: z.strictObject({ route: routeEnum }),
    description:
      "Take the person to a named page of the app (one per step). Use when they ask to go somewhere or to be shown a list.",
  },
  open_drawer: {
    tier: "automatic",
    permission: "app.navigate",
    args: OpenDrawerArgs,
    description: `Open a drawer: a record's drawer (drawer = its type, record = its handle) or a named sheet (${UI_SHEET_KINDS.join(", ")}).`,
  },
  close_drawer: {
    tier: "automatic",
    permission: "app.navigate",
    args: NoArgs,
    description: "Close the drawer or sheet on top.",
  },
  open_record: {
    tier: "automatic",
    permission: "app.navigate",
    args: z.strictObject({ record: Handle }),
    description: "Open a record from a tool result (its handle) where the app shows it.",
  },
  set_filter: {
    tier: "automatic",
    permission: "app.navigate",
    args: SetFilterArgs,
    description: `Set a list's filter to an allowed value. Lists: ${UI_LIST_IDS.map((l) => {
      const f = UI_LISTS[l].filters as Readonly<Record<string, readonly string[]>>;
      const keys = Object.keys(f);
      return keys.length
        ? `${l} (${keys.map((k) => `${k}: ${f[k]!.join("|")}`).join("; ")})`
        : null;
    })
      .filter(Boolean)
      .join(", ")}.`,
  },
  set_search: {
    tier: "automatic",
    permission: "app.navigate",
    args: SetSearchArgs,
    description: `Type a search into a list (${UI_LIST_IDS.join(", ")}). Empty text clears it.`,
  },
  spotlight: {
    tier: "automatic",
    permission: "app.navigate",
    args: z.strictObject({ anchor: Anchor }),
    description:
      "Scroll to a control and highlight it with 'Press here' (show me where). Never presses it: the person does. Use it for anything you may not do yourself (submit, pay, delete, permissions).",
  },
  open_create: {
    tier: "automatic",
    permission: "app.navigate",
    args: z.strictObject({ flow: z.enum(UI_CREATE_FLOWS) }),
    description:
      "Open a create form for the person to fill in and submit themself. It is never submitted for them.",
  },
  set_colour_mode: {
    tier: "undo",
    permission: "app.appearance",
    args: z.strictObject({ mode: z.enum(COLOUR_MODES) }),
    description: "Switch light / dark / system mode. The person can undo it.",
  },
  set_density: {
    tier: "undo",
    permission: "app.appearance",
    args: z.strictObject({ density: z.enum(DENSITIES) }),
    description: "Make lists comfortable or compact. The person can undo it.",
  },
  set_sidebar: {
    tier: "undo",
    permission: "app.appearance",
    args: z.strictObject({ state: z.enum(SIDEBAR_STATES) }),
    description: "Expand or collapse the sidebar. The person can undo it.",
  },
  set_language: {
    tier: "ask_first",
    permission: "app.ask_first",
    args: z.strictObject({ locale: z.enum(UI_LOCALES) }),
    description: "Change the app's language. The app asks the person first.",
  },
  switch_academy: {
    tier: "ask_first",
    permission: "app.ask_first",
    args: NoArgs,
    description:
      "Open the academy switcher so the person picks another academy. The app asks first.",
  },
  switch_scope: {
    tier: "ask_first",
    permission: "app.ask_first",
    args: NoArgs,
    description: "Open the scope switcher (branch / team view). The app asks first.",
  },
  start_device_sign_in: {
    tier: "ask_first",
    permission: "app.ask_first",
    args: NoArgs,
    description: "Start signing in on another device (shows a code). The app asks first.",
  },
} as const satisfies Record<string, UiActionDef>;

export type UiActionName = keyof typeof UI_ACTIONS;
export const UI_ACTION_NAMES = Object.keys(UI_ACTIONS) as UiActionName[];
export const isUiActionName = (v: unknown): v is UiActionName =>
  typeof v === "string" && Object.hasOwn(UI_ACTIONS, v);

/** The tier of an action, from the catalogue (never from the model or the client). */
export const uiTierOf = (name: UiActionName): UiTier => UI_ACTIONS[name].tier;

/**
 * Words that mark a "never" action. No catalogue name may contain one (ui-actions.test.ts): those
 * stay with the person, behind spotlight's "Press here".
 */
export const NEVER_UI_WORDS = [
  "submit",
  "pay",
  "delete",
  "remove",
  "permission",
  "send",
  "approve",
  "save",
] as const;

/** The record types `open_drawer` / `open_record` can name (for the apps' coverage tests). */
export const UI_RECORD_KINDS = RECORD_TYPE_KEYS;

/** Resolved arguments the server sends in a `ui` frame (record handles replaced by ids). */
export interface UiResolvedRecord {
  /** The record type (RECORD_TYPES key). */
  kind: string;
  id: string;
  label: string;
}

/** Server → client: run one catalogued action (tier set by the server from this catalogue). */
export interface UiFrameAction {
  action: UiActionName;
  tier: UiTier;
  /** The checked arguments; `record` is resolved to `{ kind, id, label }`. */
  args: Record<string, unknown> & { record?: UiResolvedRecord };
}

/**
 * The client's own check of a `ui` frame (ADR 0037 §6): the action is catalogued, the tier in the
 * frame is the catalogue's and the arguments parse. Null = run it; otherwise why not.
 */
export function checkUiFrame(
  f: { action?: unknown; tier?: unknown; args?: unknown },
  screen?: readonly string[] | null,
): null | "unknown_action" | "tier_mismatch" | "not_on_screen" | "bad_args" {
  if (!isUiActionName(f.action)) return "unknown_action";
  if (f.tier !== uiTierOf(f.action)) return "tier_mismatch";
  if (screen && !screen.includes(f.action)) return "not_on_screen";
  const args = { ...(f.args as Record<string, unknown> | undefined) };
  // The resolved record replaced the handle on the server: check the rest of the shape.
  if (args.record && typeof args.record === "object") {
    const r = args.record as Partial<UiResolvedRecord>;
    if (typeof r.kind !== "string" || typeof r.id !== "string") return "bad_args";
    args.record = "r1";
  }
  return UI_ACTIONS[f.action].args.safeParse(args).success ? null : "bad_args";
}
