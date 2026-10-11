import { consoleAreaFor, consoleRoleCanOpen, isTeamScopedConsoleRole } from "@academorix/iam";
import { useCallback } from "react";

import { useConsoleSession } from "./console-session";
import { pathEnabled } from "./modules";

/*
 * Which console areas the signed-in role may open (nav, ⌘K and the route gate) — a UI
 * mirror of `@academorix/iam`'s console areas; the server still answers every read.
 */

/**
 * `(path) => boolean` for the session's console role AND the build's module flags: a module
 * that is off in this environment is not listed in the nav or ⌘K (the route gate shows its
 * "Coming soon" page for a typed link).
 */
export function useCanOpen(): (path: string) => boolean {
  const role = useConsoleSession().me?.consoleRole ?? null;
  return useCallback((path: string) => pathEnabled(path) && consoleRoleCanOpen(role, path), [role]);
}

/** `(path) => boolean` for the role alone (the route gate tells "no access" from "coming soon"). */
export function useRoleCanOpen(): (path: string) => boolean {
  const role = useConsoleSession().me?.consoleRole ?? null;
  return useCallback((path: string) => consoleRoleCanOpen(role, path), [role]);
}

/** True for a coach: the console shows their teams only. */
export function useIsTeamScoped(): boolean {
  return isTeamScopedConsoleRole(useConsoleSession().me?.consoleRole ?? null);
}

/** "the schedule" / "this page" — for the no-access note. */
/** The area's catalog key, with the English phrase as the fallback. */
export const areaKey = (path: string) => consoleAreaFor(path)?.id ?? null;
export const areaWhat = (path: string) => consoleAreaFor(path)?.what ?? "this page";
