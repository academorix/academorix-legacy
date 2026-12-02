/*
 * @academorix/identity — authentication for every Academorix app.
 *
 *   "@academorix/identity"              platform-agnostic core: session types, IdentityClient,
 *                                       error codes, sign-in policy, BiometricGate
 *   "@academorix/identity/better-auth"  createBetterAuthIdentityClient — better-auth/client
 *   "@academorix/identity/web"          console: cookie sessions + localStorage token store
 *   "@academorix/identity/native"       Expo: bearer tokens in pluggable secure storage
 *   "@academorix/identity/server"       defineAuthServerConfig — a typed SKETCH, not a server
 *
 * Better Auth is used for authentication only. Tenancy (`@academorix/tenancy`), IAM and audit are
 * ours; the Better Auth organization plugin is not used.
 */
export type {
  AuthMethod,
  AuthorityInvitationAccepted,
  AuthorityInvitationLookup,
  ClientSurface,
  IdentitySession,
  LinkedAccount,
  LookupResult,
  PasskeySummary,
  RegisteredPasskey,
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
// ACA-2783: rotating refresh tokens for an installed app (phone, desktop), shell-neutral.
export {
  rotatingBearer,
  TRADE_RETRY_MS,
  type RotatingBearer,
  type RotatingBearerAuth,
} from "./core/rotating-bearer";
export {
  DEFAULT_PHONE_CODE_LENGTH,
  phoneCodeLengthOf,
  type PhoneChallenge,
} from "./core/phone-code";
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
export {
  isUaePassSop1Error,
  UAE_PASS,
  UAE_PASS_ACR_APP,
  UAE_PASS_ACR_WEB,
  UAE_PASS_SOP1_ERROR,
  uaePassAuthorizationParams,
  uaePassHost,
  uaePassLogoutUrl,
  uaePassUiLocale,
  type UaePassUiLocale,
} from "./core/uae-pass";
export {
  isPasskeyCancel,
  isPasskeyCeremonyFailure,
  nativePasskeyErrorName,
  PASSKEY_APPS,
  PASSKEY_CEREMONIES,
  PASSKEY_ERROR_NAMES,
  PASSKEY_FAILURE_COPY_KEYS,
  passkeyBreadcrumb,
  passkeyErrorName,
  passkeyFailure,
  passkeyFailureCopyKey,
  passkeyFailureLine,
  passkeyFailureReport,
  passkeyFailureRole,
  type PasskeyApp,
  type PasskeyBreadcrumb,
  type PasskeyCeremony,
  type PasskeyErrorName,
  type PasskeyFailure,
  type PasskeyFailureCopyKey,
  type PasskeyFailureLine,
  type PasskeyFailureReport,
  type PasskeySurface,
} from "./core/passkey-errors";
export { twoFactorEnrolStart } from "./core/two-factor-start";
export {
  BACKUP_CODE_COUNT,
  BACKUP_CODES_LOW,
  backupCodesView,
  type BackupCodesStatusInput,
  type BackupCodesView,
} from "./core/backup-codes";
export { COMMON_PASSWORDS, isCommonPassword } from "./core/common-passwords";
export {
  ACADEMY_MIN_LENGTH_CEILING,
  ACADEMY_SESSION_MIN_HOURS,
  checkAcademySecurityValues,
  effectivePasswordPolicy,
  effectiveSessionMaxAgeHours,
  firstPasswordProblem,
  passwordChecklist,
  PLATFORM_PASSWORD_MINIMUM,
  PLATFORM_SESSION_MAX_HOURS,
  type AcademySecurityField,
  type AcademySecurityValues,
  type PasswordPolicy,
  type PasswordRuleId,
  type PasswordRuleResult,
  type PolicyBoundViolation,
} from "./core/password-policy";
export {
  DEFAULT_GRACE_DAYS,
  factorRequirement,
  PROTECTED_ROLES,
  type AcceptedFactor,
  type FactorGateResult,
  type GateMembership,
  type ProtectedRole,
  type SecurityPolicy,
} from "./core/factor-gate";
