/*
 * Module flags: which product modules an environment shows. A coded list, not a schema engine
 * (ADR "not built": no runtime schema/resource engine) — adding a module is one line here.
 *
 *   development  everything on (a local backend, so every screen can be worked on)
 *   staging      the pilot set only
 *   production   the pilot set only
 *
 * `pilot: true` = wired to the real backend and on in staging / production
 * (LAUNCH-PLAN.md §0). A module that is off shows the same "Coming soon" page in the console
 * and is hidden in the mobile app; it never falls back to demo data.
 *
 * Ops can flip a single module without a code change through the apps' env (`…_MODULES_ON`,
 * `…_MODULES_OFF`: comma lists of keys), e.g. when a backend agent lands a module early or a
 * launch-day fault means one must be pulled.
 *
 * Shared by the console (`VITE_APP_ENV`) and the mobile app (`EXPO_PUBLIC_APP_ENV`); each app
 * maps its own routes to these keys (they know their paths, this package does not).
 */

export type AppEnv = "development" | "staging" | "production";

/** `production` / `staging` from an app's `…_APP_ENV`; anything else is `development`. */
export function resolveAppEnv(raw: string | undefined): AppEnv {
  const v = raw?.trim().toLowerCase();
  if (v === "production" || v === "prod") return "production";
  if (v === "staging" || v === "stage") return "staging";
  return "development";
}

/**
 * Staging and production never run on demo data: the http client refuses the fixture
 * fallback and an app built without a backend URL shows a configuration error instead.
 */
export const isStrictEnv = (env: AppEnv): boolean => env !== "development";

export interface ModuleFlag {
  label: string;
  /** On in staging / production. */
  pilot: boolean;
  /** Why it is off, or what flips it on (shown to nobody — for the next reader of this file). */
  note?: string;
}

export const MODULE_FLAGS = {
  // --- academy ----------------------------------------------------------------------
  structure: { label: "Organizations & branches", pilot: true },
  regions: { label: "Regions", pilot: true },
  seasons: { label: "Seasons", pilot: true },
  sports: { label: "Sports & terminology", pilot: true },
  facilities: { label: "Facilities & resources", pilot: true },
  bookings: { label: "Facility bookings", pilot: false },
  // --- people -----------------------------------------------------------------------
  athletes: { label: "Athletes", pilot: true },
  families: { label: "Families & guardians", pilot: true },
  staff: {
    label: "Staff",
    pilot: false,
    note: "adminStaff has no backend endpoint yet (needs a staff list + invite API).",
  },
  coaches: { label: "Coaches", pilot: false, note: "same source as staff." },
  globalIds: {
    label: "Global ID links",
    pilot: false,
    note: "person registry is off until the data-residency decision.",
  },
  documents: { label: "Documents & forms", pilot: true },
  // --- teams ------------------------------------------------------------------------
  teams: { label: "Teams", pilot: true },
  rosters: { label: "Rosters", pilot: true },
  trials: { label: "Trials", pilot: false },
  enrollment: { label: "Enrollment & CRM", pilot: true },
  // --- schedule & attendance --------------------------------------------------------
  schedule: { label: "Schedule & matches", pilot: true },
  privateSessions: { label: "Private sessions", pilot: false },
  attendance: { label: "Attendance registers", pilot: true },
  attendanceAnalytics: { label: "Attendance analytics", pilot: false },
  // --- development ------------------------------------------------------------------
  goals: { label: "Goals & assessments", pilot: true },
  performance: { label: "Performance tests", pilot: false },
  pathways: { label: "Pathways & scouting", pilot: false },
  awards: { label: "Awards", pilot: false },
  wearables: { label: "Wearables (Footbar)", pilot: false },
  studio: { label: "Coach Studio", pilot: false },
  competition: { label: "Competition", pilot: false },
  // --- health & safety --------------------------------------------------------------
  medical: { label: "Medical status", pilot: true },
  medicalRecords: {
    label: "Medical profiles & clearances",
    pilot: false,
    note: "the pilot is medical STATUS only (roster + team status); profiles, clearances and injury writes stay off.",
  },
  incidents: { label: "Incidents & injuries", pilot: true },
  pickup: { label: "Safe pickup", pilot: true },
  safeguarding: { label: "Safeguarding cases", pilot: false },
  raiseConcern: {
    label: "Raise a concern",
    pilot: false,
    note: "safeguarding cases stay on the fixture in the pilot: a concern raised now would land in a queue no one can open.",
  },
  credentials: {
    label: "Staff credentials",
    pilot: false,
    note: "credential board isn't in the pilot.",
  },
  consents: { label: "Consents", pilot: true },
  accessLog: { label: "Access log", pilot: false },
  emergency: { label: "Emergency alerts & roll call", pilot: true },
  // --- money ------------------------------------------------------------------------
  invoices: {
    label: "Invoices",
    pilot: true,
    note: "issue, record a transfer / cash payment, void and remind are all on http.",
  },
  payments: { label: "Orders, payments & refunds", pilot: true },
  memberships: { label: "Memberships", pilot: true },
  expenses: { label: "Expenses", pilot: false },
  payroll: { label: "Payroll", pilot: false },
  financeOps: { label: "Finance overview & commerce ops", pilot: false },
  // --- communication ----------------------------------------------------------------
  announcements: { label: "Announcements & delivery log", pilot: true },
  messages: { label: "Messaging threads", pilot: false },
  marketing: {
    label: "Marketing",
    pilot: false,
    note: "spec 048 Phase 1 (+ SMS). On in staging/production once legal review of the consent text and the SMS sender registration are done.",
  },
  reports: { label: "Reports & exports", pilot: false },
  frontDesk: { label: "Front desk", pilot: false },
} as const satisfies Record<string, ModuleFlag>;

export type ModuleKey = keyof typeof MODULE_FLAGS;

export const MODULE_KEYS = Object.keys(MODULE_FLAGS) as readonly ModuleKey[];

export const isModuleKey = (k: string): k is ModuleKey => k in MODULE_FLAGS;

/** `on` / `off` are comma lists of module keys from the app's env; unknown names are ignored. */
export interface ModuleOverrides {
  on?: string | undefined;
  off?: string | undefined;
}

const keysOf = (list: string | undefined): Set<ModuleKey> =>
  new Set(
    (list ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(isModuleKey),
  );

/** Whether a module is shown in this environment. `off` wins over `on`. */
export function moduleEnabled(
  key: ModuleKey,
  env: AppEnv,
  overrides: ModuleOverrides = {},
): boolean {
  if (keysOf(overrides.off).has(key)) return false;
  if (keysOf(overrides.on).has(key)) return true;
  return env === "development" || MODULE_FLAGS[key].pilot;
}

/** A resolved predicate for one environment (parse the override lists once). */
export function moduleFlags(
  env: AppEnv,
  overrides: ModuleOverrides = {},
): (key: ModuleKey) => boolean {
  const on = keysOf(overrides.on);
  const off = keysOf(overrides.off);
  return (key) =>
    off.has(key) ? false : on.has(key) ? true : env === "development" || MODULE_FLAGS[key].pilot;
}
