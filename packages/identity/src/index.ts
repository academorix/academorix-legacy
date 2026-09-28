/*
 * @academorix/identity — authentication for every Academorix app (STATUS.md §2).
 *
 *   "@academorix/identity"              platform-agnostic core: session types, IdentityClient,
 *                                       error codes, sign-in policy, BiometricGate
 *   "@academorix/identity/fixtures"     createFixtureIdentityClient — the demo world
 *   "@academorix/identity/better-auth"  createBetterAuthIdentityClient — better-auth/client
 *   "@academorix/identity/web"          console: cookie sessions + localStorage token store (fixture)
 *   "@academorix/identity/native"       Expo: bearer tokens in pluggable secure storage
 *   "@academorix/identity/server"       defineAuthServerConfig — a typed SKETCH, not a server
 *
 * Better Auth is used for authentication only. Tenancy (`@academorix/tenancy`), IAM and audit are
 * ours; the Better Auth organization plugin is not used.
 */
export type {
  AuthMethod,
  ClientSurface,
  IdentitySession,
  LookupResult,
  PasskeySummary,
  SecondFactor,
  SessionSummary,
  SignInMethod,
  SignInOutcome,
  SocialProvider,
  TwoFactorEnrollment,
  WorkspaceHint,
} from "./core/types";
export { IdentityError, isIdentityError, type IdentityErrorCode } from "./core/errors";
export { memoryTokenStore, type IdentityClient, type TokenStore } from "./core/client";
export {
  isConsoleOnly,
  normalizeEmail,
  refuseOnConsole,
  refuseOnMobile,
  routeLookup,
  selectMethods,
  validateTenantSwitch,
  type LookupRoute,
  type MethodCapabilities,
  type MethodChoice,
} from "./core/policy";
export {
  noopBiometricGate,
  type BiometricGate,
  type BiometricKind,
  type BiometricReason,
  type BiometricResult,
} from "./core/biometric";
