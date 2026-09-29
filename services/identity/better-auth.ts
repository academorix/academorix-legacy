import { passkey } from "@better-auth/passkey";
import { ACADEMORIX_AUTH_SERVER } from "@academorix/identity/server";
import { uuidv7 } from "@academorix/db";
import { betterAuth } from "better-auth";
import { bearer, jwt, magicLink, twoFactor } from "better-auth/plugins";
import { appMeta } from "encore.dev";
import log from "encore.dev/log";
import pg from "pg";

import { db } from "./db";
import { sendAuthEmail } from "./mailer";
import { authSecret, isLocal, socialSecrets } from "./secrets";

/*
 * Better Auth — authentication only. Tenancy, IAM and audit are ours: the organization plugin
 * is deliberately absent. The plan (plugins, secret names, session fields) is typed in
 * @academorix/identity/server; this file is its runtime.
 *
 *   session.activeTenantId  written ONLY by POST /identity/switch-tenant after a membership check
 *   user.personId           the cross-academy person (per_…)
 */

const LOCAL_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:3200", // console dev server (VITE_API_MODE=http)
  "http://localhost:3000",
  "http://localhost:8081",
];

/** Origins allowed to use the cookie session and to be a callbackURL (console, workspace hosts). */
export function authTrustedOrigins(): string[] {
  return [...ACADEMORIX_AUTH_SERVER.trustedOrigins, ...(isLocal() ? LOCAL_ORIGINS : [])];
}

/** Whether `url` is an absolute http(s) URL on a trusted origin (`https://*.x` wildcards too). */
export function isTrustedCallbackURL(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  return authTrustedOrigins().some((o) => {
    const star = o.indexOf("://*.");
    if (star < 0) return u.origin === o;
    const scheme = o.slice(0, star);
    const suffix = o.slice(star + 4); // ".academorix.app"
    return u.protocol === `${scheme}:` && u.hostname.endsWith(suffix) && !u.port;
  });
}

function socialProviders() {
  const s = socialSecrets();
  const out: Record<string, { clientId: string; clientSecret: string }> = {};
  const env = process.env;
  if (s.google && env.GOOGLE_CLIENT_ID)
    out.google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: s.google };
  if (s.apple && env.APPLE_CLIENT_ID)
    out.apple = { clientId: env.APPLE_CLIENT_ID, clientSecret: s.apple };
  if (s.microsoft && env.MICROSOFT_CLIENT_ID)
    out.microsoft = { clientId: env.MICROSOFT_CLIENT_ID, clientSecret: s.microsoft };
  return out;
}

function create() {
  const plan = ACADEMORIX_AUTH_SERVER;
  const baseURL = appMeta().apiBaseUrl;
  return betterAuth({
    appName: "Academorix",
    baseURL,
    basePath: plan.basePath,
    secret: authSecret(),
    database: new pg.Pool({ connectionString: db.connectionString, max: 5 }),
    trustedOrigins: authTrustedOrigins(),
    emailAndPassword: {
      enabled: plan.emailAndPassword.enabled,
      minPasswordLength: plan.emailAndPassword.minPasswordLength,
      requireEmailVerification: plan.emailAndPassword.requireEmailVerification,
    },
    // Self-serve sign-up (POST /signup/account): the verification email is sent on sign-up;
    // opening its link verifies the address, signs the browser in and redirects to the
    // console's callbackURL (a trusted origin). The link is a credential — never logged.
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 24 * 60 * 60,
      sendVerificationEmail: async ({ user, url }) => {
        await sendAuthEmail({ to: user.email, kind: "verify_email", url });
      },
    },
    session: {
      expiresIn: plan.session.expiresIn,
      updateAge: plan.session.updateAge,
      additionalFields: {
        activeTenantId: { type: "string", required: false, input: false },
      },
    },
    user: {
      additionalFields: {
        personId: { type: "string", required: false, input: false },
      },
    },
    socialProviders: socialProviders(),
    rateLimit: { enabled: !isLocal(), window: plan.rateLimit.window, max: plan.rateLimit.max },
    advanced: { database: { generateId: () => uuidv7() } },
    plugins: [
      bearer(),
      jwt({
        jwt: {
          definePayload: ({ user, session }) => ({
            name: user.name,
            personId: (user as { personId?: string | null }).personId ?? null,
            activeTenantId: (session as { activeTenantId?: string | null }).activeTenantId ?? null,
          }),
        },
      }),
      passkey({ rpName: "Academorix" }),
      twoFactor({ issuer: "Academorix" }),
      magicLink({
        expiresIn: 15 * 60,
        sendMagicLink: async ({ email, url }) => {
          // Delivered by notifications (Resend); never logged — the link is a credential. A
          // magic link for a new address also creates the account, already verified.
          log.info("magic link requested", { emailDomain: email.split("@")[1] ?? "" });
          await sendAuthEmail({ to: email, kind: "magic_link", url });
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof create>;

let instance: Auth | null = null;

/** The Better Auth instance (created on first use, so module load never reads a secret). */
export function getAuth(): Auth {
  instance ??= create();
  return instance;
}
