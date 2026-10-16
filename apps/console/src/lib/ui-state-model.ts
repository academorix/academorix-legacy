import type { EffectiveSettingEntry } from "@academorix/api";

/*
 * Pure helpers for UI state persisted as user-scope settings (spec 049, tracker S.28).
 * The console keeps dismissal flags and lists here so they follow the member across
 * devices; localStorage is the optimistic cache only.
 */

/**
 * Merge a new id into a dismissal list, deduping and keeping at most `cap` entries.
 * The newest entries are kept (the id is appended if not present, then the list is
 * trimmed from the front).
 */
export function mergeDismissed(list: readonly string[], id: string, cap = 20): string[] {
  const filtered = list.filter((x) => x !== id);
  const next = [...filtered, id];
  return next.slice(-cap);
}

/**
 * Read a boolean flag from effective setting entries (value only when `overridden`).
 * A missing entry, a non-overridden entry, or a wrong type returns `false`.
 */
export function readFlag(entries: readonly EffectiveSettingEntry[], key: string): boolean {
  const entry = entries.find((e) => e.key === key);
  if (!entry?.overridden) return false;
  return typeof entry.value === "boolean" ? entry.value : false;
}

/**
 * Read a string list from effective setting entries (value only when `overridden`).
 * A missing entry, a non-overridden entry, or a wrong type returns `[]`.
 */
export function readList(entries: readonly EffectiveSettingEntry[], key: string): string[] {
  const entry = entries.find((e) => e.key === key);
  if (!entry?.overridden) return [];
  if (!Array.isArray(entry.value)) return [];
  return entry.value.filter((x): x is string => typeof x === "string");
}
