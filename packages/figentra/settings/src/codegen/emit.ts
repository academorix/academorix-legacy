import type { SettingDefinition } from "../define";
import { registryFingerprint, type Registry } from "../registry";

/*
 * Settings Codegen (spec 049, Requirement 7). Turns the Registry into one TypeScript module the
 * console and the mobile app import: the key union, per-key value types, Form Metadata, the
 * pages and the i18n key list. Build time only — the server never sends any of this (R7).
 * The output is deterministic (sorted, no timestamps) so `settings:gen:check` can compare
 * bytes.
 *
 * Compact on purpose (console bundle diet, 28 Nov 2026): every client ships the Form Metadata, so
 * an entry writes only the fields that differ from what the module's `formMeta` fills in (the
 * label and description keys follow from the key, the control from the type, the rest are the
 * usual empty or off values), and `SETTINGS_PAGES` is derived from the Form Metadata when the
 * module loads. The objects a client reads are the same, field for field and in the same order,
 * as the full ones (`formMetaOf`, `pagesOf`); `emit.test.ts` checks that.
 */

/** The static description of one key's control, as the generated file declares it. */
export interface FormMeta {
  key: string;
  module: string;
  type: SettingDefinition["type"];
  default: unknown;
  scopes: readonly string[];
  sensitivity: SettingDefinition["sensitivity"];
  label: string;
  description: string | null;
  keywords: readonly string[];
  page: string;
  group: string;
  order: number;
  control: string;
  customPage: string | null;
  options: readonly { id: string; i18n: string }[];
  min: number | null;
  max: number | null;
  unit: string | null;
  surfaces: readonly string[];
  planGate: string | null;
  lockable: boolean;
  stricterOnly: string | null;
  perTenantUser: boolean;
  operatorOnly: boolean;
}

const DEFAULT_CONTROL: Record<SettingDefinition["type"], string> = {
  boolean: "switch",
  integer: "number",
  number: "number",
  string: "text",
  enum: "select",
  "string[]": "multiselect",
  money: "money",
  duration: "duration",
  time: "time",
  json: "custom",
};

export function formMetaOf(def: SettingDefinition): FormMeta {
  return {
    key: def.key,
    module: def.module,
    type: def.type,
    default: def.sensitivity === "secret" ? null : def.default,
    scopes: [...def.scopes],
    sensitivity: def.sensitivity,
    label: def.i18n.label,
    description: def.i18n.description ?? null,
    keywords: [...(def.keywords ?? [])],
    page: def.page,
    group: def.group,
    order: def.order ?? 0,
    control: def.ui?.customPage ? "custom" : (def.ui?.control ?? DEFAULT_CONTROL[def.type]),
    customPage: def.ui?.customPage ?? null,
    options: (def.ui?.options ?? []).map((o) => ({ id: o.id, i18n: o.i18n })),
    min: def.ui?.min ?? null,
    max: def.ui?.max ?? null,
    unit: def.ui?.unit ?? null,
    surfaces: [...def.surfaces],
    planGate: def.planGate ?? null,
    lockable: def.lockable ?? false,
    stricterOnly: def.stricterOnly?.kind ?? null,
    perTenantUser: def.perTenantUser ?? false,
    operatorOnly: def.operatorOnly ?? false,
  };
}

/** The fields every generated entry writes: they differ from key to key. */
const WRITTEN = new Set(["module", "type", "default", "scopes", "page", "group"]);

/**
 * What the generated `formMeta` fills in for a field an entry leaves out (the same rules as
 * `FORM_META_SOURCE` below): the label and description keys follow from the setting's key, the
 * control from its type ("custom" with a custom page), the rest are the usual values.
 */
function filledIn(meta: FormMeta): Readonly<Record<string, unknown>> {
  return {
    sensitivity: "public",
    label: `setting.${meta.key}`,
    description: `setting.${meta.key}.description`,
    keywords: [],
    order: 0,
    control: meta.customPage ? "custom" : DEFAULT_CONTROL[meta.type],
    customPage: null,
    options: [],
    min: null,
    max: null,
    unit: null,
    surfaces: ["console"],
    planGate: null,
    lockable: false,
    stricterOnly: null,
    perTenantUser: false,
    operatorOnly: false,
  };
}

/** One key's entry as the generated module writes it: the written fields and what differs. */
export function compactFormMeta(meta: FormMeta): Record<string, unknown> {
  const usual = filledIn(meta);
  const out: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(meta)) {
    if (field === "key") continue;
    if (!WRITTEN.has(field) && JSON.stringify(usual[field]) === JSON.stringify(value)) continue;
    out[field] = value;
  }
  return out;
}

/*
 * The generated module's helpers: `formMeta` turns an entry back into the full Form Metadata, in
 * `FormMeta`'s field order; `pagesOfForm` derives the pages exactly as `pagesOf` does.
 */
const FORM_META_SOURCE = [
  "/** One key's Form Metadata as written below: what differs from what `formMeta` fills in. */",
  'type WrittenField = "module" | "type" | "default" | "scopes" | "page" | "group";',
  'type FormEntry = Pick<SettingFormMeta, WrittenField> & Partial<Omit<SettingFormMeta, "key" | WrittenField>>;',
  "",
  `const DEFAULT_CONTROL: Readonly<Record<SettingFormMeta["type"], string>> = ${JSON.stringify(DEFAULT_CONTROL, null, 2)};`,
  "",
  "/**",
  " * The full Form Metadata of one key. A field the entry leaves out takes its usual value: the",
  " * label `setting.<key>`, the description `setting.<key>.description` (null only when written),",
  ' * the control from the type ("custom" with a custom page), no options, bounds or unit, the',
  " * console only, and every flag off.",
  " */",
  "const formMeta = (key: SettingKey, m: FormEntry): SettingFormMeta => ({",
  "  key,",
  "  module: m.module,",
  "  type: m.type,",
  "  default: m.default,",
  "  scopes: m.scopes,",
  '  sensitivity: m.sensitivity ?? "public",',
  "  label: m.label ?? `setting.${key}`,",
  "  description: m.description === undefined ? `setting.${key}.description` : m.description,",
  "  keywords: m.keywords ?? [],",
  "  page: m.page,",
  "  group: m.group,",
  "  order: m.order ?? 0,",
  '  control: m.control ?? (m.customPage ? "custom" : DEFAULT_CONTROL[m.type]),',
  "  customPage: m.customPage ?? null,",
  "  options: m.options ?? [],",
  "  min: m.min ?? null,",
  "  max: m.max ?? null,",
  "  unit: m.unit ?? null,",
  '  surfaces: m.surfaces ?? ["console"],',
  "  planGate: m.planGate ?? null,",
  "  lockable: m.lockable ?? false,",
  "  stricterOnly: m.stricterOnly ?? null,",
  "  perTenantUser: m.perTenantUser ?? false,",
  "  operatorOnly: m.operatorOnly ?? false,",
  "});",
  "",
  "/** Code-unit order: the same on every engine and in every locale. */",
  "const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);",
  "",
  "/** The pages, their groups and each group's keys (by order, then key), from the Form Metadata. */",
  "function pagesOfForm(",
  "  form: Readonly<Record<SettingKey, SettingFormMeta>>,",
  "): { id: string; groups: { id: string; keys: SettingKey[] }[] }[] {",
  "  const pages = new Map<string, Map<string, SettingFormMeta[]>>();",
  "  for (const m of Object.values(form)) {",
  "    const groups = pages.get(m.page) ?? new Map<string, SettingFormMeta[]>();",
  "    pages.set(m.page, groups);",
  "    groups.set(m.group, [...(groups.get(m.group) ?? []), m]);",
  "  }",
  "  return [...pages.entries()]",
  "    .sort(([a], [b]) => byCodeUnit(a, b))",
  "    .map(([id, groups]) => ({",
  "      id,",
  "      groups: [...groups.entries()]",
  "        .sort(([a], [b]) => byCodeUnit(a, b))",
  "        .map(([g, ms]) => ({",
  "          id: g,",
  "          keys: ms.sort((x, y) => x.order - y.order || byCodeUnit(x.key, y.key)).map((m) => m.key),",
  "        })),",
  "    }));",
  "}",
];

function valueType(def: SettingDefinition): string {
  const opts = def.ui?.options?.map((o) => JSON.stringify(o.id)) ?? [];
  switch (def.type) {
    case "boolean":
      return "boolean";
    case "integer":
    case "number":
    case "duration":
      return "number";
    case "enum":
      return opts.join(" | ");
    case "string[]":
      return opts.length ? `(${opts.join(" | ")})[]` : "string[]";
    case "money":
      return "{ amountMinor: number; currency: string }";
    case "json":
      return "unknown";
    default:
      return def.sensitivity === "secret" ? "string | null" : "string";
  }
}

export interface SettingsPageMeta {
  id: string;
  groups: { id: string; keys: string[] }[];
}

/**
 * Code-unit order, as the generated module's `pagesOfForm` sorts: the same on every engine and in
 * every locale, so the pages a client derives are these. (It orders the current registry exactly
 * as the earlier `localeCompare` did.)
 */
const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function pagesOf(reg: Registry): SettingsPageMeta[] {
  const pages = new Map<string, Map<string, SettingDefinition[]>>();
  for (const d of Object.values(reg)) {
    const groups = pages.get(d.page) ?? new Map<string, SettingDefinition[]>();
    pages.set(d.page, groups);
    groups.set(d.group, [...(groups.get(d.group) ?? []), d]);
  }
  return [...pages.entries()]
    .sort(([a], [b]) => byCodeUnit(a, b))
    .map(([id, groups]) => ({
      id,
      groups: [...groups.entries()]
        .sort(([a], [b]) => byCodeUnit(a, b))
        .map(([g, defs]) => ({
          id: g,
          keys: defs
            .sort((x, y) => (x.order ?? 0) - (y.order ?? 0) || byCodeUnit(x.key, y.key))
            .map((d) => d.key),
        })),
    }));
}

/** Every message key a definition names (labels, descriptions, options, units). */
export function i18nKeysOf(reg: Registry): string[] {
  const keys = new Set<string>();
  for (const d of Object.values(reg)) {
    keys.add(d.i18n.label);
    if (d.i18n.description) keys.add(d.i18n.description);
    for (const o of d.ui?.options ?? []) keys.add(o.i18n);
    if (d.ui?.unit) keys.add(d.ui.unit);
  }
  return [...keys].sort();
}

const json = (v: unknown) => JSON.stringify(v, null, 2);

/**
 * `SETTINGS_FORM`'s body: one `formMeta(key, entry)` per key, the entry compact. The calls are
 * marked pure, so a bundler keeps the module as free of side effects as the plain object it
 * replaces (it stays in the lazy chunks that read it, out of the first load).
 */
function formEntries(defs: readonly SettingDefinition[]): string {
  if (!defs.length) return "{}";
  const entries = defs.map((d) => {
    const key = JSON.stringify(d.key);
    const entry = json(compactFormMeta(formMetaOf(d))).replace(/\n/g, "\n  ");
    return `  ${key}: /* @__PURE__ */ formMeta(${key}, ${entry}),`;
  });
  return `{\n${entries.join("\n")}\n}`;
}

/** The generated module's source. */
export function emitSettingsModule(reg: Registry): string {
  const defs = Object.values(reg);
  const keys = defs.map((d) => d.key);
  const lines = [
    "/*",
    " * GENERATED by `pnpm academorix gen settings` from the settings Registry (spec 049) — do not edit.",
    " * `pnpm academorix gen settings --check` fails CI when this file and the Registry disagree.",
    " * Build-time only: the Settings Service sends values, never UI (rule R7).",
    " */",
    "",
    "/* eslint-disable */",
    "",
    `export const SETTINGS_REGISTRY_FINGERPRINT = ${JSON.stringify(registryFingerprint(reg))};`,
    "",
    keys.length
      ? `export type SettingKey =\n${keys.map((k) => `  | ${JSON.stringify(k)}`).join("\n")};`
      : "export type SettingKey = never;",
    "",
    "export interface SettingValues {",
    ...defs.map((d) => `  ${JSON.stringify(d.key)}: ${valueType(d)};`),
    "}",
    "",
    "export type SettingValue<K extends SettingKey> = SettingValues[K];",
    "",
    "export interface SettingFormMeta {",
    "  key: SettingKey;",
    "  module: string;",
    '  type: "boolean" | "integer" | "number" | "string" | "enum" | "string[]" | "money" | "duration" | "time" | "json";',
    "  default: unknown;",
    '  scopes: readonly ("platform" | "tenant" | "node" | "user")[];',
    '  sensitivity: "public" | "pii" | "secret";',
    "  label: string;",
    "  description: string | null;",
    "  keywords: readonly string[];",
    "  page: string;",
    "  group: string;",
    "  order: number;",
    "  control: string;",
    "  customPage: string | null;",
    "  options: readonly { id: string; i18n: string }[];",
    "  min: number | null;",
    "  max: number | null;",
    "  unit: string | null;",
    '  surfaces: readonly ("console" | "mobile")[];',
    "  planGate: string | null;",
    "  lockable: boolean;",
    '  stricterOnly: "min" | "max" | "superset" | "true" | "rank" | null;',
    "  perTenantUser: boolean;",
    "  operatorOnly: boolean;",
    "}",
    "",
    ...FORM_META_SOURCE,
    "",
    `export const SETTINGS_FORM: Readonly<Record<SettingKey, SettingFormMeta>> = ${formEntries(defs)};`,
    "",
    "export const SETTINGS_PAGES: readonly { id: string; groups: readonly { id: string; keys: readonly SettingKey[] }[] }[] =",
    "  /* @__PURE__ */ pagesOfForm(SETTINGS_FORM);",
    "",
    `export const SETTINGS_I18N_KEYS: readonly string[] = ${json(i18nKeysOf(reg))};`,
    "",
  ];
  return lines.join("\n");
}
