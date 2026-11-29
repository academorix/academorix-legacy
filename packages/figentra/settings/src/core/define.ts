/*
 * Setting Definitions (spec 049, Requirement 1). A module declares its settings once, in its
 * own `services/<svc>/settings.ts`, with `defineSettings(module, { "<key>": spec })`. A
 * definitions file holds data and pure validators only — never an Encore primitive — so the
 * Settings Service and the build-time codegen can import it without crossing a service
 * boundary.
 *
 * This is not a runtime schema engine (rule R7): every key is TypeScript reviewed in a pull
 * request, compiled into the clients at build time, and the server sends values only.
 *
 * The package holds no product literal: plans, permissions, labels and options all arrive in
 * the definitions.
 */

/** Where a value can live, general → specific. `plan` is computed, never stored. */
export type Scope = "platform" | "plan" | "tenant" | "node" | "user";
/** Scopes a value may be written at. */
export type WritableScope = Exclude<Scope, "plan">;
export const SCOPE_ORDER: readonly Scope[] = ["platform", "plan", "tenant", "node", "user"];

export type Sensitivity = "public" | "pii" | "secret";

export type SettingType =
  | "boolean"
  | "integer"
  | "number"
  | "string"
  | "enum"
  | "string[]"
  | "money"
  | "duration"
  | "time"
  | "json";

/**
 * Stricter-only comparators (Requirement 3):
 *   min       a larger number is stricter (password minimum length)
 *   max       a smaller number is stricter (session lifetime, grace days)
 *   superset  a superset is stricter (roles that must use a second factor)
 *   true      `true` is stricter (breach check on)
 *   rank      an enum whose `ui.options` are listed strictest first (profile visibility)
 */
export type StricterKind = "min" | "max" | "superset" | "true" | "rank";

export type Surface = "console" | "mobile";

export type Control =
  | "switch"
  | "select"
  | "number"
  | "text"
  | "textarea"
  | "money"
  | "time"
  | "duration"
  | "multiselect"
  | "custom";

export interface SettingOption {
  id: string;
  /** Message key of the option's label. */
  i18n: string;
}

/** A money value: integer minor units and an ISO 4217 code. */
export interface MoneyValue {
  amountMinor: number;
  currency: string;
}

export interface ValidateContext {
  /** The parent scope's Effective Value (null at the most general scope). */
  parent: unknown;
}

export interface SettingSpec {
  type: SettingType;
  default: unknown;
  /** Scopes the value may be written at (never `plan`). */
  scopes: readonly WritableScope[];
  /** iam permission key required to write at each scope (`user` = the caller's own only). */
  permission: Partial<Record<WritableScope, string>>;
  /** Every write needs the Operator Flag (spec 046), whatever the scope. */
  operatorOnly?: boolean;
  /**
   * The owning module writes this key only through its own endpoint, named here (e.g.
   * `PUT /ai/settings`, which checks what the key needs, such as an accepted notice). The
   * Settings Service's generic write, reset and copy refuse the key.
   */
  writtenBy?: string;
  /** Permission that may read a `pii` value (besides the edit permission). */
  viewPermission?: string;
  /** A domain rule beyond the type check; returns an error message or null. */
  validate?(value: unknown, ctx: ValidateContext): string | null;
  sensitivity: Sensitivity;
  /** Log every client read of the value as `record.viewed` (pii only). */
  logReads?: boolean;
  /** Message keys (EN and AR required; RU falls back to EN). */
  i18n: { label: string; description?: string };
  /** Extra search words (message keys are searched in the current language). */
  keywords?: readonly string[];
  page: string;
  group: string;
  order?: number;
  ui?: {
    control?: Control;
    /** A hand-written page renders the key; it still saves through the Settings Service. */
    customPage?: string;
    options?: readonly SettingOption[];
    min?: number;
    max?: number;
    /** Unit label message key (hours, days). */
    unit?: string;
  };
  surfaces: readonly Surface[];
  /** The plan the key needs (the service decides what "has" means). */
  planGate?: string;
  /** A value written with `enforced: true` locks every lower scope. */
  lockable?: boolean;
  stricterOnly?: { kind: StricterKind };
  /** User-scope values are kept per (tenant, user), not per user across academies. */
  perTenantUser?: boolean;
  /**
   * No two scope nodes (nor a node and the academy) may hold the same value, and a node may not
   * repeat the value it inherits: a per-branch document number prefix keeps numbers unique.
   */
  distinctAcrossNodes?: boolean;
}

export interface SettingDefinition extends SettingSpec {
  key: string;
  /** The owning module (service name) — the only one that may read a secret's plaintext. */
  module: string;
}

export type DefinitionsFile = Readonly<Record<string, SettingDefinition>>;

export const KEY_PATTERN = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/;

/** Declare a module's settings. Keys are full dotted keys (`security.password.minLength`). */
export function defineSettings<const D extends Record<string, SettingSpec>>(
  module: string,
  defs: D,
): { readonly [K in keyof D]: SettingDefinition } {
  const out: Record<string, SettingDefinition> = {};
  for (const [key, spec] of Object.entries(defs)) out[key] = { ...spec, key, module };
  return out as { readonly [K in keyof D]: SettingDefinition };
}

export class DefinitionError extends Error {
  constructor(
    readonly key: string,
    message: string,
  ) {
    super(`setting ${key}: ${message}`);
    this.name = "DefinitionError";
  }
}

const NUMERIC: ReadonlySet<SettingType> = new Set(["integer", "number", "duration"]);

/** Throws `DefinitionError` naming the key when a definition is invalid (1.2, 1.4). */
export function validateDefinition(def: SettingDefinition): void {
  const fail = (m: string) => {
    throw new DefinitionError(def.key, m);
  };
  if (!KEY_PATTERN.test(def.key)) fail("key must be dotted camelCase segments");
  if (!def.module) fail("module is required");
  if (!def.scopes.length) fail("at least one scope is required");
  if ((def.scopes as readonly string[]).includes("plan"))
    fail("the plan scope is computed and cannot be written");
  if (def.sensitivity === "secret") {
    if (def.scopes.includes("user")) fail("a secret cannot be a user-scope setting");
    if (def.default !== null) fail("a secret's default must be null");
    if (def.surfaces.includes("mobile")) fail("a secret is never edited in the mobile app");
    if (def.lockable || def.stricterOnly) fail("a secret cannot be lockable or stricter-only");
  }
  if (def.logReads && def.sensitivity !== "pii") fail("logReads applies to pii keys only");
  for (const s of def.scopes)
    if (s !== "user" && s !== "platform" && !def.operatorOnly && !def.permission[s])
      fail(`no permission declared for scope ${s}`);
  if (def.type === "enum" && !def.ui?.options?.length) fail("an enum needs ui.options");
  if (def.distinctAcrossNodes && (def.type !== "string" || !def.scopes.includes("node")))
    fail("distinctAcrossNodes needs a string key writable at the node scope");
  if (def.stricterOnly) {
    const k = def.stricterOnly.kind;
    if ((k === "min" || k === "max") && !NUMERIC.has(def.type))
      fail(`stricterOnly ${k} needs a numeric type`);
    if (k === "superset" && def.type !== "string[]") fail("stricterOnly superset needs string[]");
    if (k === "true" && def.type !== "boolean") fail("stricterOnly true needs boolean");
    if (k === "rank" && def.type !== "enum") fail("stricterOnly rank needs an enum");
  }
  if (def.sensitivity !== "secret") {
    const why = checkValue(def, def.default);
    if (why) fail(`default is invalid: ${why}`);
  }
  if (!def.i18n.label) fail("i18n.label is required");
  if (!def.surfaces.length) fail("at least one surface is required");
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The type check every value passes before `validate` (null only for a secret clear). */
export function checkValue(def: SettingDefinition, value: unknown): string | null {
  const opts = def.ui?.options?.map((o) => o.id);
  const range = (n: number) =>
    def.ui?.min !== undefined && n < def.ui.min
      ? `must be at least ${def.ui.min}`
      : def.ui?.max !== undefined && n > def.ui.max
        ? `must be at most ${def.ui.max}`
        : null;
  switch (def.type) {
    case "boolean":
      return typeof value === "boolean" ? null : "must be true or false";
    case "integer":
    case "duration":
      return Number.isInteger(value) ? range(value as number) : "must be a whole number";
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? range(value)
        : "must be a number";
    case "string":
      if (typeof value !== "string") return "must be text";
      return value.length > 10_000 ? "is too long" : null;
    case "enum":
      return typeof value === "string" && opts?.includes(value) ? null : "is not an allowed option";
    case "time":
      return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
        ? null
        : "must be HH:MM";
    case "string[]":
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string"))
        return "must be a list of text";
      if (opts && !value.every((v) => opts.includes(v))) return "contains an option not allowed";
      return value.length > 200 ? "has too many items" : null;
    case "money":
      return isObj(value) &&
        Number.isInteger(value.amountMinor) &&
        typeof value.currency === "string" &&
        /^[A-Z]{3}$/.test(value.currency)
        ? null
        : "must be { amountMinor, currency }";
    case "json": {
      try {
        const s = JSON.stringify(value);
        if (s === undefined) return "must be JSON";
        return s.length > 64_000 ? "is too large" : null;
      } catch {
        return "must be JSON";
      }
    }
  }
}
