import type { ModuleInstallState, ModuleKey, ModuleRequirementRow } from "@academorix/api";
import type { AiPermissionId } from "@academorix/domain";

/*
 * K3 (ACA-1202): Settings with one page per module. Pure and free of runtime imports (the node
 * tests load it directly). For each module the page shows four things, all read from what already
 * exists: its switch (the module catalogue, `modules.<key>`, and the plan's module list), its
 * settings (the settings framework's keys, by key prefix, plus the coded settings sections that
 * belong to it), its launcher actions (the nav pages and create actions ⌘K offers) and its
 * Assistant tools (the AI permissions that act on it). Nothing here decides access: the page
 * shows what the server's answers allow, and the server re-checks every read and write.
 */

/**
 * Settings framework keys per module. An entry ending in "." is a key prefix; any other entry is
 * one key. A key can sit under more than one module (it is shown on each).
 */
export const MODULE_SETTING_KEYS: Readonly<Partial<Record<ModuleKey, readonly string[]>>> = {
  athletes: ["avatars.", "privacy.profile.", "privacy.leaderboards", "minor.ownLogin."],
  attendance: ["attendance."],
  schedule: ["calendar.", "coach.session.", "rsvp.", "booking.waitlist."],
  privateSessions: ["privateSessions."],
  facilities: ["facilities."],
  trials: ["trial."],
  goals: ["development."],
  studio: ["studio."],
  frontDesk: ["frontDesk.", "reception."],
  memberships: [
    "memberships.",
    "pricing.",
    "credits.",
    "payg.",
    "extras.",
    "funding.",
    "billing.prorateFirstPeriod",
    "booking.cancelWindowHours",
    "booking.funding",
    "booking.holdMinutes",
    "recommendations.",
  ],
  invoices: ["invoicing.", "commerce.invoices.", "tax.", "documents.pdf.", "emails.finance."],
  payments: [
    "payments.",
    "commerce.dunning.",
    "commerce.prices.",
    "refunds.",
    "currency.",
    "reporting.currency",
    "revenue.",
    "documents.policies.",
  ],
  announcements: ["notifications."],
  messages: ["messaging.", "minor.messaging."],
  community: ["community."],
  marketing: ["marketing."],
};

/** Coded settings sections (registry ids, ./registry.ts) that belong to a module. */
export const MODULE_SETTINGS_ITEMS: Readonly<Partial<Record<ModuleKey, readonly string[]>>> = {
  structure: ["structure"],
  seasons: ["seasons"],
  sports: ["sports"],
  facilities: ["locations"],
  schedule: ["calendar"],
  staff: ["users"],
  documents: ["documents"],
  pickup: ["safeguarding"],
  memberships: ["memberships", "pricing", "booking-policies"],
  invoices: ["sales-billing", "invoicing"],
  payments: ["payments", "wallets"],
  announcements: ["notifications"],
  marketing: ["referrals"],
};

/** The Academorix AI permissions (`AI_PERMISSIONS`) whose tools act on a module. */
export const MODULE_AI_PERMISSIONS: Readonly<
  Partial<Record<ModuleKey, readonly AiPermissionId[]>>
> = {
  schedule: ["schedule.read", "schedule.drafts"],
  attendance: ["schedule.read"],
  athletes: ["athletes.read", "athletes.drafts"],
  goals: ["goals.checkin"],
  messages: ["messages.drafts", "messages.send"],
  invoices: ["finance.read", "finance.remind"],
  payments: ["billing.read"],
  bookings: ["billing.book"],
  studio: ["studio.drafts"],
  reports: ["reports.drafts"],
  structure: ["setup.drafts"],
};

/** Whether a settings key falls under a module's patterns. */
export function keyMatches(key: string, patterns: readonly string[]): boolean {
  return patterns.some((p) => (p.endsWith(".") ? key.startsWith(p) : key === p));
}

/** The keys of `all` that belong to `module`, in the order given. */
export function moduleSettingKeys(module: ModuleKey, all: readonly string[]): string[] {
  const patterns = MODULE_SETTING_KEYS[module] ?? [];
  return patterns.length ? all.filter((k) => keyMatches(k, patterns)) : [];
}

/**
 * A module's state for this academy: on, not in the plan, or off (the plan allows it but the
 * business type, Academorix or this build has it off). Every module is installed (ACA-2564): one
 * switched on that still owes a blocking requirement is "needsSetup" ("Installed, needs setup"),
 * and one waiting for Academorix's own part is "coming". `planModules` is null while the plan is
 * unknown (config unavailable): an off module is then just "off".
 */
export type ModuleState = "on" | "needsSetup" | "coming" | "notInPlan" | "off";

/** The install state (`moduleInstall` in @academorix/api) as the page's state word. */
const FROM_INSTALL: Readonly<Record<ModuleInstallState, ModuleState>> = {
  active: "on",
  needs_setup: "needsSetup",
  coming: "coming",
  off: "off",
  not_in_plan: "notInPlan",
};

/**
 * The state shown. With `install` (the server's answers read through `moduleInstall`), that state;
 * without it, the switch and the plan alone, as before the Requirements centre.
 */
export function moduleState(
  module: string,
  on: boolean,
  planModules: readonly string[] | null,
  install?: ModuleInstallState | null,
): ModuleState {
  if (install) return FROM_INSTALL[install];
  if (on) return "on";
  if (planModules && !planModules.includes(module)) return "notInPlan";
  return "off";
}

/** The order of the left list: what runs, then what needs setup, then what is coming, then the rest. */
const STATE_RANK: Readonly<Record<ModuleState, number>> = {
  on: 0,
  needsSetup: 1,
  coming: 2,
  notInPlan: 3,
  off: 3,
};

export interface ModuleRow<K extends string = ModuleKey> {
  key: K;
  label: string;
  state: ModuleState;
}

/**
 * The left list: modules that are on first, then those that need setup, then those coming, then
 * the rest, each by name in the reader's language.
 */
export function moduleRows<K extends string>(
  keys: readonly K[],
  label: (key: K) => string,
  state: (key: K) => ModuleState,
  locale?: string,
): ModuleRow<K>[] {
  const collator = new Intl.Collator(locale);
  return keys
    .map((key) => ({ key, label: label(key), state: state(key) }))
    .sort(
      (a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || collator.compare(a.label, b.label),
    );
}

/** Rows whose name contains the query (case-insensitive); every row for an empty query. */
export function filterModuleRows<R extends { label: string }>(
  rows: readonly R[],
  query: string,
): R[] {
  const q = query.trim().toLocaleLowerCase();
  return q ? rows.filter((r) => r.label.toLocaleLowerCase().includes(q)) : [...rows];
}

/** The module a page id (`/settings/modules/:module`) names, or null for an unknown one. */
export function moduleFromParam<K extends string>(
  param: string | undefined,
  keys: readonly K[],
): K | null {
  return param && (keys as readonly string[]).includes(param) ? (param as K) : null;
}

export interface LauncherSource {
  id: string;
  href: string;
  create?: { href: string };
}

export interface LauncherAction<T extends LauncherSource> {
  item: T;
  /** "open" goes to the page; "create" starts its create flow. */
  kind: "open" | "create";
  href: string;
}

/**
 * The launcher (⌘K) actions of a module: each nav page in it, and its create action, that the
 * person may open. `moduleOf` is the console's route → module rule (lib/modules.ts).
 */
export function moduleLauncherActions<T extends LauncherSource>(
  module: string,
  items: readonly T[],
  moduleOf: (path: string) => string | null,
  canOpen: (path: string) => boolean,
): LauncherAction<T>[] {
  const out: LauncherAction<T>[] = [];
  for (const item of items) {
    if (moduleOf(item.href) !== module) continue;
    if (canOpen(item.href)) out.push({ item, kind: "open", href: item.href });
    if (item.create && canOpen(item.create.href))
      out.push({ item, kind: "create", href: item.create.href });
  }
  return out;
}

/**
 * Where a module's requirement is finished (ACA-2564): its row in the Requirements centre while
 * the academy still owes it (`/settings/requirements#<key>`, the centre's deep link), else null.
 * Academorix's own part and the families' consents have no academy action, so no link.
 */
export function requirementHref(row: ModuleRequirementRow): string | null {
  const key = row.requirement.register;
  if (row.requirement.source !== "register" || !key) return null;
  return row.status === "to_do" || row.status === "in_review"
    ? `/settings/requirements#${key}`
    : null;
}
