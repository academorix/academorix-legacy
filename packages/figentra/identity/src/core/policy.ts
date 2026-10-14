import { IdentityError } from "./errors";
import type {
  ClientSurface,
  LookupResult,
  SignInMethod,
  SocialProvider,
  WorkspaceHint,
} from "./types";

/*
 * Pure sign-in policy shared by every surface. No I/O, no React — unit-tested.
 */

// --- identifier-first routing --------------------------------------------------------------

export type LookupRoute<W extends WorkspaceHint = WorkspaceHint> =
  /** Nothing to enter on this surface. */
  | { next: "not_found" }
  /** Console: the email belongs to a family / coach / athlete — send them to the app. */
  | { next: "app_only"; firstName: string | null }
  /** Straight to the method step with this workspace chosen. */
  | { next: "method"; workspace: W }
  /** Show the workspace picker. */
  | { next: "workspace"; workspaces: readonly W[] };

/**
 * Where identifier-first sign-in goes after `lookup`.
 *
 * - no workspaces → `app_only` (console, when the account is an app account) or `not_found`;
 * - the host / `?workspace=` hint names an enterable workspace → skip the picker (a hint only:
 *   membership is re-checked by `switchTenant`);
 * - exactly one workspace and it is enterable → skip the picker;
 * - otherwise → the picker (including when the only workspace can't be entered).
 */
export function routeLookup<W extends WorkspaceHint>(
  result: Omit<LookupResult, "workspaces"> & { workspaces: readonly W[] },
  opts: { surface: ClientSurface; hint?: string | null },
): LookupRoute<W> {
  const { workspaces } = result;
  if (workspaces.length === 0) {
    if (opts.surface === "console" && result.audience === "app")
      return { next: "app_only", firstName: result.firstName };
    return { next: "not_found" };
  }
  const usable = workspaces.filter((w) => w.available);
  const hinted = opts.hint ? usable.find((w) => w.slug === opts.hint) : undefined;
  if (hinted) return { next: "method", workspace: hinted };
  if (workspaces.length === 1 && usable.length === 1)
    return { next: "method", workspace: usable[0]! };
  return { next: "workspace", workspaces };
}

// --- method selection ----------------------------------------------------------------------

export interface MethodCapabilities {
  /** WebAuthn (web) / platform passkeys (native) are available on this device. */
  passkeySupported: boolean;
  /** The method this device used last, if remembered. */
  lastUsed?: SignInMethod | null;
}

export interface MethodChoice {
  /** The method to lead with (big button), or null when none is offered. */
  primary: SignInMethod | null;
  /** Every offered method, primary first. */
  methods: readonly SignInMethod[];
  /** Social buttons to show (empty unless `social` is offered). */
  social: readonly SocialProvider[];
}

/**
 * Which methods to show for a looked-up identifier on this device. Keeps the server's order,
 * drops what the device can't do, and leads with the last-used method when still offered.
 */
export function selectMethods(result: LookupResult, caps: MethodCapabilities): MethodChoice {
  const offered = result.methods.filter((m) => {
    if (m === "passkey") return caps.passkeySupported;
    if (m === "social") return result.socialProviders.length > 0;
    return true;
  });
  const unique = [...new Set(offered)];
  const last = caps.lastUsed && unique.includes(caps.lastUsed) ? caps.lastUsed : null;
  const methods = last ? [last, ...unique.filter((m) => m !== last)] : unique;
  return {
    primary: methods[0] ?? null,
    methods,
    social: methods.includes("social") ? result.socialProviders : [],
  };
}

// --- tenant switch -------------------------------------------------------------------------

/**
 * Client-side pre-check mirroring the server rule: the id must name one of the caller's
 * memberships. It avoids a pointless round-trip; the server's check is the authority.
 */
export function validateTenantSwitch(
  memberships: readonly { tenant: { id: string } }[],
  tenantId: string,
): string {
  const id = tenantId.trim();
  if (!id || !memberships.some((m) => m.tenant.id === id))
    throw new IdentityError("not_a_member", "Academy not found");
  return id;
}

// --- surface split -------------------------------------------------------------------------

/** A console-only account: academy staff with no app persona (owner, finance …). */
export function isConsoleOnly(account: { personas: readonly unknown[] }): boolean {
  return account.personas.length === 0;
}

/** Mobile refuses console-only staff accounts; they use the web console. */
export function refuseOnMobile(consoleOnly: boolean): void {
  if (consoleOnly)
    throw new IdentityError("console_only", "This account uses the Academorix web dashboard.");
}

/** The console refuses accounts without a console role; they use the mobile app. */
export function refuseOnConsole(hasConsoleRole: boolean): void {
  if (!hasConsoleRole)
    throw new IdentityError("app_only", "This account uses the Academorix mobile app.");
}

/** Normalise an identifier the same way on every surface. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
