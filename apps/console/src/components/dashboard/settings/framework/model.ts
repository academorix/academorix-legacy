import {
  SETTINGS_FORM,
  SETTINGS_PAGES,
  type EffectiveSettingEntry,
  type SettingFormMeta,
  type SettingKey,
  type SettingsScopeOption,
  type SettingsScopeSelector,
} from "@academorix/api";

/*
 * Pure helpers for the settings framework screens (spec 049). Everything the console renders
 * comes from the build-time Form Metadata (`SETTINGS_FORM`, `SETTINGS_PAGES`); the server
 * sends values and their provenance only (rule R7).
 */

export type ScopeKind = "platform" | "tenant" | "node" | "user";

export const kindOf = (s: SettingsScopeSelector): ScopeKind =>
  s.startsWith("node:") ? "node" : (s as ScopeKind);

/** Keys of `page` the console renders at a scope, grouped as declared. */
export function pageGroups(
  page: string,
  kind: ScopeKind,
  only?: readonly string[],
  /** Leaves out keys of a module that is off (`settingOffered`, ./module-gate.ts). */
  offered: (key: string) => boolean = () => true,
): { id: string; keys: SettingFormMeta[] }[] {
  const p = SETTINGS_PAGES.find((x) => x.id === page);
  if (!p) return [];
  return p.groups
    .filter((g) => !only || only.includes(g.id))
    .map((g) => ({
      id: g.id,
      keys: g.keys
        .map((k) => SETTINGS_FORM[k])
        .filter(
          (m) =>
            m.surfaces.includes("console") &&
            (m.scopes as readonly string[]).includes(kind) &&
            offered(m.key),
        ),
    }))
    .filter((g) => g.keys.length > 0);
}

/** Pages that have at least one console key (the shell links them). */
export const consolePages = (): string[] =>
  SETTINGS_PAGES.filter((p) =>
    p.groups.some((g) => g.keys.some((k) => SETTINGS_FORM[k].surfaces.includes("console"))),
  ).map((p) => p.id);

/** Badge rules (Property 12): exactly one of inherited / overridden, plus lock and clamp. */
export function badgesOf(
  entry: Pick<EffectiveSettingEntry, "source" | "overridden" | "locked" | "clamped">,
  kind: ScopeKind,
): { inherited: boolean; overridden: boolean; locked: boolean; clamped: boolean } {
  const overridden = entry.overridden && !entry.clamped && entry.source === kind;
  return {
    overridden,
    inherited: !overridden && entry.source !== "default",
    locked: entry.locked !== null,
    clamped: entry.clamped,
  };
}

/** "Reset to inherited" is offered iff a value is stored here and the caller may edit it. */
export const canReset = (e: EffectiveSettingEntry) => e.overridden && e.editable;

export interface SearchHit {
  key: SettingKey;
  page: string;
  label: string;
}

/**
 * Settings search (8.6): every console key whose label, description or keywords (in the
 * current language, plus the English keywords) contain the query. `offered` leaves out the keys
 * of a module that is switched off (`settingOffered`, ./module-gate.ts).
 */
export function searchSettings(
  query: string,
  translate: (key: string) => string,
  routable: ReadonlySet<string>,
  offered: (key: string) => boolean = () => true,
): SearchHit[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [];
  const hits: SearchHit[] = [];
  for (const m of Object.values(SETTINGS_FORM)) {
    if (!m.surfaces.includes("console") || m.operatorOnly || !routable.has(m.page)) continue;
    if (!offered(m.key)) continue;
    const label = translate(m.label);
    const haystack = [label, m.description ? translate(m.description) : "", ...m.keywords, m.key];
    if (haystack.some((s) => s.toLocaleLowerCase().includes(q)))
      hits.push({ key: m.key, page: m.page, label });
  }
  return hits.slice(0, 12);
}

/** The words of the lower scopes an enforced value would lock (the confirmation names them). */
export function lowerScopes(
  selected: SettingsScopeSelector,
  scopes: readonly SettingsScopeOption[],
): SettingsScopeOption[] {
  const kind = kindOf(selected);
  if (kind === "platform") return scopes.filter((s) => s.kind !== "platform");
  if (kind === "tenant") return scopes.filter((s) => s.kind === "node" || s.kind === "user");
  if (kind === "node") {
    const me = scopes.find((s) => s.selector === selected);
    return scopes.filter(
      (s) =>
        (s.kind === "node" && me?.path && s.path?.startsWith(`${me.path}.`)) || s.kind === "user",
    );
  }
  return [];
}

/** Settings pages the console serves through the Shared Renderer (`/settings/<page>`). */
export const FRAMEWORK_PAGES: readonly string[] = ["security", "appearance", "referrals"];

export { SALES_SECTIONS, settingsRouteOf } from "./sales-sections";
