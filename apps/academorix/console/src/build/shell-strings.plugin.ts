// The console's shell strings: the one config (27 Nov 2026; CTO ruling; rebuilt 2 Dec 2026, ACA-3042).
//
// The shell namespace is what the first screen paints with before any route's strings are in: the
// boot path, the frame, navigation, sign-in, errors and the splash. English's shell chunk is in the
// first load (index.html modulepreloads it), so English paints with no round trip after the entry;
// every other key rides in a route namespace that loads with the route (catalog-namespaces.plugin.ts).
//
// The shell is DERIVED, not listed: `SHELL_ENTRIES` are the files the shell is (the entry and the
// routes that paint with the shell alone); the build scans their static import graph (workspace
// packages included, shell-keys.plugin.ts) and every key those files name is the shell's. A hand-kept
// key list went stale within days of the last split. `SHELL_FAMILIES` are the families the shell
// builds from a variable, which no scan can see. A key neither finds is never shown raw: the console
// shows nothing for it and loads every namespace (src/functions/strings.function.ts).
//
// Mind the first-load budget: every key the shell names downloads with the first page, in English.

/** The shell's files, relative to the repo root: the entry, and the routes that need no route strings. */
export const SHELL_ENTRIES = [
  "apps/academorix/console/src/main.tsx",
  "apps/academorix/console/src/routes/sign-in.tsx",
];

/**
 * Key prefixes the shell reads through a variable: navigation and the command centre's labels
 * (`nav.`, `settings.`), the tenant's level names (`scope.`), the What's new notice and the error
 * codes the API answers with.
 */
export const SHELL_FAMILIES: readonly string[] = [
  "error.",
  "nav.",
  "scope.",
  "settings.",
  "whatsNew.",
];

/** Whether a catalogue key sits in one of the families the shell builds from a variable. */
export function inShellFamilies(key: string): boolean {
  return SHELL_FAMILIES.some((p) => key.startsWith(p));
}
