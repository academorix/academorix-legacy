import type { Endpoint } from "./inventory";

/*
 * Endpoints the generated sweeps never call with a synthesized request, because a *valid* call
 * is destructive or ends the shared session. Each entry says why. Everything else is swept.
 * (The auth sweep, which sends no credentials, still covers all of them.)
 */
const RULES: { test: RegExp; why: string }[] = [
  { test: /sign-?out|logout/i, why: "ends the session" },
  { test: /\/dev\/(seed|reset|expire|purge|wipe)/i, why: "re-seeds or mutates the demo world" },
  { test: /^\/ops\//, why: "operator seed/reset surface" },
  { test: /\/me\/deletion|account-deletion|\/erase/i, why: "deletes the account" },
  { test: /\/password\/|change-password|set-password/i, why: "changes credentials" },
  { test: /impersonat/i, why: "swaps the acting identity" },
  { test: /passkey|two-factor|\/auth\//i, why: "changes sign-in factors" },
  { test: /switch-tenant/, why: "moves the shared session to another academy" },
];

export function denied(e: Endpoint): string | undefined {
  return RULES.find((r) => r.test.test(e.path))?.why;
}
