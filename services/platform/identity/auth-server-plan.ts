import { defineAuthServerConfig } from "@academorix/identity/server";

/*
 * Academorix's Better Auth plan: which origins are trusted, which plugins and social providers
 * are on, and which secrets the service declares (names only; a human sets the values). The
 * typed sketch it fills in lives in `@academorix/identity/server`, which names no product.
 */

/** The plan today. `better-auth.ts` translates this into `betterAuth({ … })`. */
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
  plugins: ["bearer", "jwt", "passkey", "twoFactor", "magicLink", "phoneNumber", "apiKey"],
  socialProviders: {
    google: { clientIdEnv: "GOOGLE_CLIENT_ID", clientSecret: "GoogleClientSecret" },
    apple: { clientIdEnv: "APPLE_CLIENT_ID", clientSecret: "AppleClientSecret" },
    microsoft: { clientIdEnv: "MICROSOFT_CLIENT_ID", clientSecret: "MicrosoftClientSecret" },
  },
  rateLimit: { window: 60, max: 10 },
});
