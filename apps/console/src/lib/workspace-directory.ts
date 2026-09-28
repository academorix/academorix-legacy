import type { AcademorixClient } from "@academorix/api";
import type { Role } from "@academorix/domain";

/*
 * Workspace directory — which academies (tenants) an email belongs to, for the
 * identifier-first sign-in and the sidebar switcher.
 *
 * FIXTURE. Identity will serve this (an unauthenticated, rate-limited lookup that answers
 * the same shape whether or not the email exists, then emails the list — "Find your
 * academy"). The demo world has one tenant with data (Elite Sports Academy); the second
 * workspace below exists only to show the picker and can't be entered.
 */

export interface Workspace {
  tenantId: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  brandColor: string;
  /** The account's role in this academy. */
  role: Role;
  /** Last time this account was active here (ISO), if known. */
  lastActiveAt: string | null;
  /** False for directory-only demo workspaces the fixture has no data for. */
  available: boolean;
}

type PublicWorkspace = Pick<
  Workspace,
  "tenantId" | "slug" | "name" | "logoUrl" | "brandColor" | "available"
>;

const TENANTS: readonly PublicWorkspace[] = [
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
];

/** Extra memberships beyond the fixture's own tenant (demo only). */
const EXTRA: Readonly<
  Record<string, readonly { slug: string; role: Role; lastActiveAt: string }[]>
> = {
  "reem@elite.academy": [{ slug: "coastal", role: "admin", lastActiveAt: "2026-09-02T16:20:00Z" }],
};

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
export function workspaceBySlug(slug: string | null): PublicWorkspace | null {
  return slug ? (TENANTS.find((t) => t.slug === slug) ?? null) : null;
}

/** The workspaces an email can sign in to. Empty when the email isn't a console account. */
export async function lookupWorkspaces(api: AcademorixClient, email: string): Promise<Workspace[]> {
  const key = email.trim().toLowerCase();
  const accounts = await api.demoAccounts();
  const account = accounts.find((a) => a.email.toLowerCase() === key);
  if (!account?.consoleRole) return [];
  const seen = lastActive();
  const home = TENANTS[0]!;
  const list: Workspace[] = [
    { ...home, role: account.consoleRole, lastActiveAt: seen[home.slug] ?? null },
    ...(EXTRA[key] ?? []).flatMap((m) => {
      const t = TENANTS.find((x) => x.slug === m.slug);
      return t ? [{ ...t, role: m.role, lastActiveAt: seen[t.slug] ?? m.lastActiveAt }] : [];
    }),
  ];
  return list;
}

/** Is `email` a person who uses the mobile app rather than the console? */
export async function isAppOnlyAccount(
  api: AcademorixClient,
  email: string,
): Promise<string | null> {
  const key = email.trim().toLowerCase();
  const a = (await api.demoAccounts()).find((x) => x.email.toLowerCase() === key);
  return a && !a.consoleRole ? a.name.split(" ")[0]! : null;
}
