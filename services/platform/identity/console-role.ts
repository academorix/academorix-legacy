import { CONSOLE_ROLE_KEYS } from "@academorix/iam";

/* Role mapping shared by `me` and the auth handler (kept apart so neither imports the other). */

export type DomainRole =
  | "owner"
  | "admin"
  | "branch_manager"
  | "head_coach"
  | "coach"
  | "parent_guardian"
  | "athlete"
  | "front_desk"
  | "finance"
  | "medical"
  | "viewer";

const DOMAIN_ROLES = new Set<string>([
  "owner",
  "admin",
  "branch_manager",
  "head_coach",
  "coach",
  "parent_guardian",
  "athlete",
  "front_desk",
  "finance",
  "medical",
  "viewer",
]);

/** iam role → the apps' domain role (`guardian` is `parent_guardian` there); iam-only roles drop. */
export function domainRole(role: string | null): DomainRole | null {
  if (!role) return null;
  const r = role === "guardian" ? "parent_guardian" : role;
  return DOMAIN_ROLES.has(r) ? (r as DomainRole) : null;
}

/**
 * Roles that open the console under another console role's name. A head coach is a coach with
 * cancel / reschedule rights on their teams: the console's coach workspace (team-scoped) is
 * theirs too — without this, staff who are only head coaches got no console at all.
 */
const CONSOLE_ROLE_ALIASES: Readonly<Record<string, (typeof CONSOLE_ROLE_KEYS)[number]>> = {
  head_coach: "coach",
};

/** The console role: the first console role (in console order) the caller holds anywhere. */
export function consoleRoleOf(roles: readonly (string | null)[]): DomainRole | null {
  const held = new Set(
    roles.filter((r): r is string => !!r).map((r) => CONSOLE_ROLE_ALIASES[r] ?? r),
  );
  const key = CONSOLE_ROLE_KEYS.find((k) => held.has(k));
  return key ? domainRole(key) : null;
}
