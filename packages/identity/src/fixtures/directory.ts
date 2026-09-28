import type { WorkspaceHint } from "../core/types";

/*
 * The demo workspace directory — which academies an email belongs to, for identifier-first
 * sign-in. Moved here from the console's `lib/workspace-directory.ts` (same data, same rules).
 *
 * The demo world has one tenant with data (Elite Sports Academy). The second workspace exists
 * only to show the picker and can't be entered (`available: false`).
 */

export type PublicWorkspace = Omit<WorkspaceHint, "role" | "lastActiveAt">;

export interface FixtureWorkspaceDirectory {
  /** Every workspace; the first one is the home tenant the fixture has data for. */
  tenants: readonly PublicWorkspace[];
  /** Extra memberships beyond the home tenant, keyed by lower-case email. */
  extra: Readonly<Record<string, readonly { slug: string; role: string; lastActiveAt: string }[]>>;
}

export const DEFAULT_WORKSPACE_DIRECTORY: FixtureWorkspaceDirectory = {
  tenants: [
    {
      tenantId: "ten_elite",
      slug: "elite",
      name: "Elite Sports Academy",
      logoUrl: null,
      brandColor: "#0E7C66",
      available: true,
    },
    {
      tenantId: "ten_coastal",
      slug: "coastal",
      name: "Coastal Tennis Club",
      logoUrl: null,
      brandColor: "#0B6FA4",
      available: false,
    },
  ],
  extra: {
    "reem@elite.academy": [
      { slug: "coastal", role: "admin", lastActiveAt: "2026-09-02T16:20:00Z" },
    ],
  },
};

/** Public branding for a workspace slug (subdomain / `?workspace=` hint). */
export function workspaceBySlug(
  slug: string | null,
  directory: FixtureWorkspaceDirectory = DEFAULT_WORKSPACE_DIRECTORY,
): PublicWorkspace | null {
  return slug ? (directory.tenants.find((t) => t.slug === slug) ?? null) : null;
}
