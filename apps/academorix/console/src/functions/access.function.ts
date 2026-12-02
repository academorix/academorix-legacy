import { useFlag } from "@academorix/api/react";
import {
  canOpenConsolePath,
  consoleAreaFor,
  fromDomainRole,
  isTeamScopedConsoleRole,
  resolvePermissions,
  roleMayHave,
  type AcademorixGrant,
  type AcademorixPermission,
} from "@academorix/iam";
import { useTenancyContext } from "@academorix/tenancy";
import { useCallback, useMemo } from "react";

import { useConsoleSession } from "../components/console-session/console-session";
import { pathEnabled } from "./modules.function";
import { switchedOn } from "./switched-pages";

/*
 * What the signed-in person may open (nav, settings menu, ⌘K and the route gate) — a UI
 * mirror of `@academorix/iam`'s console areas (CONSOLE_AREAS: path → the permissions its
 * reads need). Decided from the server's answers: the console role on each granted path of
 * the tenancy snapshot, at the active scope. The server still answers every read.
 */

/** The session's grants as iam grants (the console role on each granted path). */
export function consoleGrants(model: {
  consoleRole: string | null;
  grantedPaths: readonly string[];
}): AcademorixGrant[] {
  const role = model.consoleRole ? fromDomainRole(model.consoleRole) : null;
  return role
    ? model.grantedPaths.map((path, i) => ({ id: `g${i}`, subjectId: "me", role, scopePath: path }))
    : [];
}

/**
 * `(permission) => boolean`: held on a grant covering the active scope ("All": any grant),
 * conditions allowed (a coach's own-teams permissions count). Before the tenancy snapshot
 * loads, the session role's bundle answers.
 */
export function useHolds(): (permission: AcademorixPermission) => boolean {
  const { model, activeScope } = useTenancyContext();
  const role = useConsoleSession().me?.consoleRole ?? null;
  const path = activeScope?.path ?? null;
  const resolved = useMemo(
    () => (model ? resolvePermissions(consoleGrants(model), path, { subjectId: "me" }) : null),
    [model, path],
  );
  return useCallback(
    (p: AcademorixPermission) => (resolved ? resolved.mayHave(p) : roleMayHave(role, p)),
    [resolved, role],
  );
}

/**
 * `(path) => boolean` for the person's permissions AND the build's module flags AND the
 * academy switches the server answers (lib/switched-pages.ts): a module that is off in this
 * environment is not listed in the nav or ⌘K (the route gate shows its "Coming soon" page for
 * a typed link), and neither is a page whose academy switch is off (Vision while cameras are).
 */
export function useCanOpen(): (path: string) => boolean {
  const holds = useHolds();
  // Both are the server's answer for the academy (Member Config); each hook runs on every render.
  const camerasAvailable = useFlag("venue.cameras.available") === true;
  const camerasOn = useFlag("venue.cameras") === true;
  const cameras = camerasAvailable && camerasOn;
  return useCallback(
    (path: string) =>
      pathEnabled(path) && switchedOn(path, { cameras }) && canOpenConsolePath(holds, path),
    [holds, cameras],
  );
}

/** `(path) => boolean` for the permissions alone (the route gate tells "no access" from "coming soon"). */
export function useRoleCanOpen(): (path: string) => boolean {
  const holds = useHolds();
  return useCallback((path: string) => canOpenConsolePath(holds, path), [holds]);
}

/** True for a coach: the console shows their teams only. */
export function useIsTeamScoped(): boolean {
  return isTeamScopedConsoleRole(useConsoleSession().me?.consoleRole ?? null);
}

/** "the schedule" / "this page" — for the no-access note. */
/** The area's catalog key, with the English phrase as the fallback. */
export const areaKey = (path: string) => consoleAreaFor(path)?.id ?? null;
export const areaWhat = (path: string) => consoleAreaFor(path)?.what ?? "this page";
