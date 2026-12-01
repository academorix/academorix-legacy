import { RECORD_TYPE_KEYS, type RecordType } from "../people/records";

/*
 * The typed registry of places Academorix AI may take a person (ADR 0037 §2). Route ids, drawer
 * kinds and list ids are stable names, never paths: each app maps them to its own router (the
 * console in `components/platform/ui-tools/registry.ts`, mobile in `lib/ui-tools/registry.ts`).
 * `ui-actions.test.ts` checks that every id here has a target in each app it names, so the
 * catalogue and the apps stay in step.
 *
 * Adding a place: add it here with the apps that have it, map it in each of those apps, and add
 * its label (`assistant.ui.route.<id>` / `assistant.ui.sheet.<kind>`) to the catalogues.
 */

export type UiApp = "console" | "mobile";

const BOTH = ["console", "mobile"] as const satisfies readonly UiApp[];
const CONSOLE = ["console"] as const satisfies readonly UiApp[];
const MOBILE = ["mobile"] as const satisfies readonly UiApp[];

/** Named routes. `apps` lists where the place exists; elsewhere the action is `unavailable`. */
export const UI_ROUTES = {
  home: { apps: BOTH },
  "schedule.calendar": { apps: BOTH },
  "attendance.registers": { apps: CONSOLE },
  "people.athletes": { apps: BOTH },
  "people.guardians": { apps: CONSOLE },
  "people.staff": { apps: CONSOLE },
  "people.documents": { apps: BOTH },
  "teams.list": { apps: CONSOLE },
  "enrollment.registrations": { apps: CONSOLE },
  "finance.overview": { apps: CONSOLE },
  "finance.invoices": { apps: BOTH },
  "finance.payments": { apps: CONSOLE },
  "communication.messages": { apps: BOTH },
  "communication.announcements": { apps: BOTH },
  "studio.boards": { apps: BOTH },
  "development.goals": { apps: BOTH },
  "competition.fixtures": { apps: BOTH },
  "reports.home": { apps: CONSOLE },
  "settings.home": { apps: BOTH },
  "settings.notifications": { apps: BOTH },
  "notifications.inbox": { apps: MOBILE },
  "help.home": { apps: MOBILE },
  tours: { apps: MOBILE },
} as const satisfies Record<string, { apps: readonly UiApp[] }>;

export type UiRouteId = keyof typeof UI_ROUTES;
export const UI_ROUTE_IDS = Object.keys(UI_ROUTES) as UiRouteId[];
export const isUiRouteId = (v: unknown): v is UiRouteId =>
  typeof v === "string" && Object.hasOwn(UI_ROUTES, v);

/**
 * The route ids that exist in `app`: what its registry (`CONSOLE_ROUTES`, `MOBILE_ROUTES`) must map.
 * Derived from `UI_ROUTES`, so no list of places is kept by hand anywhere else.
 */
export const uiRouteIdsFor = (app: UiApp): UiRouteId[] =>
  UI_ROUTE_IDS.filter((id) => (UI_ROUTES[id].apps as readonly UiApp[]).includes(app));

/**
 * How many places the assistant can open: the whole catalogue, and each app's share. Derived on
 * every call. Docs and ADRs quote this (or the registry), never a number typed in by hand.
 */
export const uiRouteCounts = (): Record<UiApp | "total", number> => ({
  total: UI_ROUTE_IDS.length,
  console: uiRouteIdsFor("console").length,
  mobile: uiRouteIdsFor("mobile").length,
});

/** Named sheets / drawers that are not a record (the Sidekick settings, help, search). */
export const UI_SHEETS = {
  sidekick_settings: { apps: BOTH },
  help: { apps: BOTH },
  search: { apps: CONSOLE },
  account: { apps: CONSOLE },
} as const satisfies Record<string, { apps: readonly UiApp[] }>;

export type UiSheetKind = keyof typeof UI_SHEETS;
export const UI_SHEET_KINDS = Object.keys(UI_SHEETS) as UiSheetKind[];

/** Where each record type opens: every type in the console; mobile has a screen for some. */
export const UI_RECORD_APPS: Readonly<Record<RecordType, readonly UiApp[]>> = {
  athlete: BOTH,
  team: BOTH,
  session: BOTH,
  document: CONSOLE,
  invoice: BOTH,
  order: BOTH,
  staff: CONSOLE,
  season: CONSOLE,
  board: BOTH,
  guardian: CONSOLE,
};

/** Drawer kinds: the record types (`RECORD_TYPES`) plus the named sheets. */
export type UiDrawerKind = RecordType | UiSheetKind;
export const UI_DRAWER_KINDS: readonly UiDrawerKind[] = [...RECORD_TYPE_KEYS, ...UI_SHEET_KINDS];
export const isUiDrawerKind = (v: unknown): v is UiDrawerKind =>
  typeof v === "string" && (UI_DRAWER_KINDS as readonly string[]).includes(v);
export const isUiSheetKind = (v: unknown): v is UiSheetKind =>
  typeof v === "string" && Object.hasOwn(UI_SHEETS, v);

/** The apps a drawer kind opens in. */
export const drawerApps = (kind: UiDrawerKind): readonly UiApp[] =>
  isUiSheetKind(kind) ? UI_SHEETS[kind].apps : UI_RECORD_APPS[kind];

/**
 * Lists whose filter and search the AI may set (`set_filter`, `set_search`). Filter values are
 * closed lists: the model can't invent one. The console reads them from the address bar
 * (`?f.<filter>=<value>`, `?q=`), so a filtered list stays shareable and Back undoes it.
 */
export const UI_LISTS = {
  "finance.invoices": {
    route: "finance.invoices",
    apps: CONSOLE,
    search: true,
    filters: { status: ["open", "draft", "issued", "partially_paid", "paid", "overdue", "void"] },
  },
  "people.athletes": { route: "people.athletes", apps: CONSOLE, search: true, filters: {} },
  "people.guardians": { route: "people.guardians", apps: CONSOLE, search: true, filters: {} },
  "people.staff": { route: "people.staff", apps: CONSOLE, search: true, filters: {} },
  "teams.list": { route: "teams.list", apps: CONSOLE, search: true, filters: {} },
} as const satisfies Record<
  string,
  {
    route: UiRouteId;
    apps: readonly UiApp[];
    search: boolean;
    filters: Readonly<Record<string, readonly string[]>>;
  }
>;

export type UiListId = keyof typeof UI_LISTS;
export const UI_LIST_IDS = Object.keys(UI_LISTS) as UiListId[];

/** Whether `value` is one of the list's allowed values for `filter`. */
export function isListFilterValue(list: UiListId, filter: string, value: string): boolean {
  const filters = UI_LISTS[list].filters as Readonly<Record<string, readonly string[]>>;
  return Object.hasOwn(filters, filter) && filters[filter]!.includes(value);
}

/** The i18n key of a route's name (shared by both apps). */
export const uiRouteLabelKey = (id: UiRouteId) => `assistant.ui.route.${id}` as const;
/** The i18n key of a drawer kind's name (record types and named sheets). */
export const uiDrawerLabelKey = (kind: UiDrawerKind) => `assistant.ui.sheet.${kind}` as const;
