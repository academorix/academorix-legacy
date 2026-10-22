/*
 * @academorix/identity/server — a typed SKETCH of the Better Auth server configuration.
 *
 * Nothing here runs a server or imports `better-auth` (the server lives in the backend identity
 * service, Stage 4). It pins down WHICH plugins we enable and WHICH secrets the service declares,
 * by name only. Values are set by a human in the secret manager; never in a file, test or log.
 * See ./README.md.
 */

/** Application secrets the identity service declares — names only. */
export const AUTH_SECRET_NAMES = [
  "BetterAuthSecret",
  "GoogleClientSecret",
  "AppleClientSecret",
  "MicrosoftClientSecret",
  // UAE PASS (backlog 16.3, ADR 0030): client id + secret, the Emirates ID keyring and hash key.
  "UaePassClientId",
  "UaePassClientSecret",
  "UaePassIdnEncryptionKey",
  "UaePassIdnHashKey",
] as const;
export type AuthSecretName = (typeof AUTH_SECRET_NAMES)[number];

/** Better Auth plugins we enable. `organization` is deliberately absent: tenancy is ours. */
export type AuthServerPlugin =
  | "bearer" // mobile / M2M: `set-auth-token` header, Authorization: Bearer
  | "jwt" // JWKS-verified JWTs for the Encore authHandler (no DB call per request)
  | "passkey" // @better-auth/passkey — WebAuthn / platform passkeys
  | "twoFactor" // TOTP + email OTP + backup codes
  | "magicLink" // single-use, 15 minutes, sent via Resend
  | "phoneNumber" // Twilio Verify code (WhatsApp, SMS fallback); on only with the Twilio secrets
  | "apiKey" // tenant-bound API keys for integrations
  | "genericOAuth" // UAE PASS (OIDC-style OAuth 2.0); on only with the UaePass secrets
  | "sso"; // SAML / OIDC for large academy groups (later)

export interface SocialProviderSketch {
  /** Public client id — config, not a secret. */
  clientIdEnv: string;
  /** Secret NAME resolved by the service's `secret("…")`. Never the value. */
  clientSecret: Extract<AuthSecretName, `${string}ClientSecret`>;
}

export interface AuthServerConfigSketch {
  /** Where Better Auth is mounted, e.g. `/auth`. */
  basePath: string;
  /** Web origins allowed to use the cookie session (console, landing). */
  trustedOrigins: readonly string[];
  /** Secret NAME used to sign cookies / tokens. */
  secret: "BetterAuthSecret";
  emailAndPassword: {
    enabled: boolean;
    /** The Platform Minimum's floor (spec 044): academies may only lengthen it. */
    minPasswordLength: number;
    maxPasswordLength: number;
    requireEmailVerification: boolean;
  };
  session: {
    /** Seconds. */
    expiresIn: number;
    /** Seconds before expiry a request refreshes the session. */
    updateAge: number;
    /**
     * Extra session columns. `activeTenantId` is written ONLY by identity's
     * `POST /identity/switch-tenant` after an `iam.memberships` check.
     */
    additionalFields: readonly ["activeTenantId"];
  };
  /** Extra user columns: the cross-academy person id (`per_…`). */
  userAdditionalFields: readonly ["personId"];
  plugins: readonly AuthServerPlugin[];
  socialProviders: Partial<Record<"google" | "apple" | "microsoft", SocialProviderSketch>>;
  /** Rate limits per window, per IP + identifier. Lookup shares the sign-in bucket. */
  rateLimit: { window: number; max: number };
}

/** Identity: returns the sketch typed, so a change to the plan fails typecheck here first. */
export function defineAuthServerConfig(config: AuthServerConfigSketch): AuthServerConfigSketch {
  return config;
}

/** The plan today. The backend identity service translates this into `betterAuth({ … })`. */
export const ACADEMORIX_AUTH_SERVER = defineAuthServerConfig({
  basePath: "/auth",
  // The console (console.academorix.com, staging.console.academorix.com) uses the cookie
  // session; the landing (academorix.com) only reads the console's non-secret `amx_signed_in`
  // hint cookie and never holds a session.
  // Workspace console hosts (TASKLIST 3.6, recommended option): `<slug>.console.academorix.com`
  // and `<slug>.staging.console.academorix.com`; `*.academorix.app` stays trusted while old links
  // still point there. The host is only ever a hint.
  // ADR 0014: workspaces move to one label under the apex, `<slug>.academorix.com`.
  trustedOrigins: [
    "https://*.academorix.com",
    "https://console.academorix.com",
    "https://staging.console.academorix.com",
    "https://*.console.academorix.com",
    "https://*.staging.console.academorix.com",
    "https://*.academorix.app",
    // The ops console (ADR-0015): its Worker forwards the browser's Origin on sign-in.
    "https://ops.academorix.com",
    "https://staging.ops.academorix.com",
  ],
  secret: "BetterAuthSecret",
  // Platform Minimum (spec 044, owner decision 2026-10-04): 8–128 + common list + breach check.
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    requireEmailVerification: true,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    additionalFields: ["activeTenantId"],
  },
  userAdditionalFields: ["personId"],
  plugins: [
    "bearer",
    "jwt",
    "passkey",
    "twoFactor",
    "magicLink",
    "phoneNumber",
    "apiKey",
    "genericOAuth",
  ],
  socialProviders: {
    google: { clientIdEnv: "GOOGLE_CLIENT_ID", clientSecret: "GoogleClientSecret" },
    apple: { clientIdEnv: "APPLE_CLIENT_ID", clientSecret: "AppleClientSecret" },
    microsoft: { clientIdEnv: "MICROSOFT_CLIENT_ID", clientSecret: "MicrosoftClientSecret" },
  },
  rateLimit: { window: 60, max: 10 },
});
