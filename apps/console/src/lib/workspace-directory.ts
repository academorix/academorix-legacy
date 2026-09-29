import type { Role } from "@academorix/domain";
import type { LookupResult, WorkspaceHint } from "@academorix/identity";
import { fixtures } from "./api";
import { identity } from "./identity";

/*
 * Workspace directory — which academies (tenants) an email belongs to, for the
 * identifier-first sign-in and the sidebar switcher.
 *
 * The lookup is `identity.lookup` (`@academorix/identity`). A live identity service answers it
 * unauthenticated and rate-limited, the same shape whether or not the email exists, and emails
 * the list ("Find your academy"). The fixture's directory (Elite with data, plus a
 * picker-only Coastal) moved into `@academorix/identity/fixtures`. This file adds only the
 * device-local "last active" memory.
 */

/** A workspace the account can see in the console picker (always has a console role). */
export type Workspace = WorkspaceHint & { role: Role };

export interface WorkspaceLookup extends Omit<LookupResult, "workspaces"> {
  workspaces: readonly Workspace[];
}

const LAST_ACTIVE_KEY = "academorix.console.lastActive";

function lastActive(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(LAST_ACTIVE_KEY) ?? "{}") as Record<
      string,
      string
    >;
  } catch {
    return {};
  }
}

/** Remember when this device last entered a workspace (for the picker's "last active"). */
export function markWorkspaceActive(slug: string) {
  try {
    window.localStorage.setItem(
      LAST_ACTIVE_KEY,
      JSON.stringify({ ...lastActive(), [slug]: new Date().toISOString() }),
    );
  } catch {
    /* storage blocked */
  }
}

/** Public branding for a workspace slug (subdomain / `?workspace=` hint). */
export function workspaceBySlug(slug: string | null) {
  // Demo branding only in builds that carry the demo directory; a real backend answers `lookup`.
  return fixtures ? fixtures.fixtureWorkspaceBySlug(slug) : null;
}

/** Identifier-first lookup, with this device's "last active" per workspace folded in. */
export async function lookupWorkspaces(email: string): Promise<WorkspaceLookup> {
  const result = await identity.lookup(email);
  const seen = lastActive();
  return {
    ...result,
    workspaces: result.workspaces.flatMap((w) =>
      w.role ? [{ ...w, role: w.role as Role, lastActiveAt: seen[w.slug] ?? w.lastActiveAt }] : [],
    ),
  };
}
