import {
  UAE_PASS_ACR_APP,
  UAE_PASS_ACR_WEB,
  UAE_PASS_SOP1_ERROR,
  uaePassUiLocale,
} from "@academorix/identity";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getOAuthState } from "better-auth/api";
import type { GenericOAuthConfig } from "better-auth/plugins";
import { appMeta } from "encore.dev";
import { info } from "encore.dev/log";

/**
 * UAE PASS (backlog 16.3) as a Better Auth generic-OAuth provider. Server-side code exchange
 * with Basic client auth; the client secret never leaves the back end. The Emirates ID number
 * (`idn`) is special PII: it is NEVER copied out of the userinfo response here. The verification
 * level and verified EN / AR names are recorded per UAE PASS uuid via `onProfile` (ADR 0011, 16.6).
 *
 * Row 16.4 (pre-assessment gate, apps/academorix/docs/src/internal/integrations/uae-pass-onboarding.md §5.1):
 *   - `ui_locales` follows the caller's language: the surface sends `additionalParams`
 *     (`uaePassAuthorizationParams` in @academorix/identity) and `uaePassRequestPlugin` keeps
 *     only `ui_locales` (en / ar) and `acr_values` (web / app-to-app); nothing else a client
 *     sends reaches UAE PASS.
 *   - An SOP1 (unverified) profile is neither signed in nor linked (ADR 0011 §4): the callback
 *     answers the flow's error URL with `?error=uaepass_sop1` and nothing is recorded.
 */
export const UAE_PASS_PROVIDER_ID = "uaepass";

export interface UaePassProfile {
  sub?: string;
  uuid?: string;
  email?: string;
  mobile?: string;
  fullnameEN?: string;
  fullnameAR?: string;
  firstnameEN?: string;
  lastnameEN?: string;
  firstnameAR?: string;
  lastnameAR?: string;
  /** SOP1 = mobile + email only; SOP2/3 = Emirates ID verified. */
  userType?: string;
  /** Emirates ID number: ignored by the mapping below. */
  idn?: string;
}

export function uaePassHost(production: boolean): string {
  return production ? "https://id.uaepass.ae" : "https://stg-id.uaepass.ae";
}

export type UaePassLevel = "sop1" | "sop2" | "sop3";

/** `userType` → level; anything unknown counts as the lowest (not verified). */
export function uaePassLevel(userType: string | undefined): UaePassLevel {
  const t = userType?.trim().toLowerCase();
  return t === "sop2" || t === "sop3" ? t : "sop1";
}

/** "Verified identity" needs SOP2/3 (Emirates ID checked by UAE PASS). */
export function isVerifiedLevel(level: string | null | undefined): boolean {
  return level === "sop2" || level === "sop3";
}

/** SOP1 (or an unknown user type) may neither sign in nor link (ADR 0011 §4, onboarding §2). */
export function refusesUaePassProfile(p: UaePassProfile): boolean {
  return !isVerifiedLevel(uaePassLevel(p.userType));
}

/** The error callback for a refused SOP1 login: the flow's error URL plus `error=uaepass_sop1`. */
export function sop1RefusalUrl(errorURL: string): string {
  try {
    const url = new URL(errorURL);
    url.searchParams.set("error", UAE_PASS_SOP1_ERROR);
    return url.toString();
  } catch {
    // A relative error URL (Better Auth accepts a path): append the way Better Auth does.
    const hashAt = errorURL.indexOf("#");
    const path = hashAt === -1 ? errorURL : errorURL.slice(0, hashAt);
    const hash = hashAt === -1 ? "" : errorURL.slice(hashAt);
    return `${path}${path.includes("?") ? "&" : "?"}error=${UAE_PASS_SOP1_ERROR}${hash}`;
  }
}

/** The redirect that ends a refused callback (thrown from the profile mapping). */
export function sop1Refusal(errorURL: string): APIError {
  return new APIError("FOUND", undefined, new Headers({ location: sop1RefusalUrl(errorURL) }));
}

/**
 * The authorize parameters a sign-in / link request may set for UAE PASS: `ui_locales` (en / ar)
 * and `acr_values` (web or app-to-app). Anything else the client sent is dropped.
 */
export function uaePassRequestParams(requested: unknown): {
  acr_values: string;
  ui_locales: "en" | "ar";
} {
  const r = (requested && typeof requested === "object" ? requested : {}) as Record<
    string,
    unknown
  >;
  const locale = r["ui_locales"];
  return {
    acr_values: r["acr_values"] === UAE_PASS_ACR_APP ? UAE_PASS_ACR_APP : UAE_PASS_ACR_WEB,
    ui_locales: uaePassUiLocale(typeof locale === "string" ? locale : null),
  };
}

/** The Better Auth routes that start a UAE PASS redirect (generic OAuth uses the core ones). */
const START_PATHS = new Set(["/sign-in/social", "/link-social"]);

/** True for a sign-in / link request that starts a UAE PASS redirect. */
export function startsUaePassFlow(path: string | undefined, body: unknown): boolean {
  return (
    Boolean(path && START_PATHS.has(path)) &&
    (body as { provider?: unknown } | null | undefined)?.provider === UAE_PASS_PROVIDER_ID
  );
}

/**
 * Before the redirect to UAE PASS: replaces the request's `additionalParams` with the allowed
 * ones (`uaePassRequestParams`). Registered next to the provider (better-auth.ts).
 */
export function uaePassRequestPlugin(): BetterAuthPlugin {
  return {
    id: "academorix-uae-pass-request",
    hooks: {
      before: [
        {
          matcher: (ctx) => startsUaePassFlow(ctx.path, ctx.body),
          handler: createAuthMiddleware(async (ctx) => {
            const body = ctx.body as Record<string, unknown>;
            const additionalParams = uaePassRequestParams(body["additionalParams"]);
            // Replaced in place (a merged context would keep the client's other keys) and
            // handed back as the endpoint's context as well.
            body["additionalParams"] = additionalParams;
            return { context: { body: { ...body, additionalParams } } };
          }),
        },
      ],
    },
  };
}

/** The OAuth flow's error URL while a callback runs, or null outside one (e.g. account info). */
async function callbackErrorUrl(fallback: string): Promise<string | null> {
  try {
    const state = await getOAuthState();
    if (!state) return null;
    return state.errorURL || fallback;
  } catch {
    return null; // no request state: not inside a Better Auth request
  }
}

/** The verified EN / AR names from a profile (null when UAE PASS sent none). */
export function verifiedNames(p: UaePassProfile): { en: string | null; ar: string | null } {
  const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" ").trim();
  return {
    en: p.fullnameEN?.trim() || join(p.firstnameEN, p.lastnameEN) || null,
    ar: p.fullnameAR?.trim() || join(p.firstnameAR, p.lastnameAR) || null,
  };
}

/** Maps the userinfo response to a Better Auth user. Never reads `idn`. */
export function mapUaePassProfile(p: UaePassProfile) {
  const name =
    p.fullnameEN?.trim() ||
    [p.firstnameEN, p.lastnameEN].filter(Boolean).join(" ").trim() ||
    p.fullnameAR?.trim() ||
    "UAE PASS user";
  // Linking to an existing account is the signed-in user's explicit step (never auto-merged).
  return { id: p.uuid ?? p.sub, name, email: p.email, emailVerified: Boolean(p.email) };
}

/**
 * The userinfo → user step with the SOP gate: an SOP1 profile inside a login / link callback
 * ends the flow on its error URL (`error=uaepass_sop1`) before anything is recorded or linked.
 * `errorURL` resolves the running flow's error URL (null outside a callback).
 */
export async function gateUaePassProfile(
  profile: UaePassProfile,
  errorURL: () => Promise<string | null>,
  onProfile?: (profile: UaePassProfile) => Promise<void>,
) {
  if (refusesUaePassProfile(profile)) {
    const url = await errorURL();
    if (url) {
      // No uuid, name or contact in the log.
      info("uae pass: sop1 account refused");
      throw sop1Refusal(url);
    }
    // Outside a login callback (the account-info read): map it, record nothing.
    return mapUaePassProfile(profile);
  }
  await onProfile?.(profile);
  return mapUaePassProfile(profile);
}

/** The provider config, or undefined when either credential is unset (the provider is off). */
export function uaePassOAuth(
  creds: { clientId?: string; clientSecret?: string },
  production = appMeta().environment.type === "production",
  onProfile?: (profile: UaePassProfile) => Promise<void>,
  /** Better Auth's own error page, for a flow started without an error callback URL. */
  defaultErrorURL = "/error",
): GenericOAuthConfig | undefined {
  if (!creds.clientId || !creds.clientSecret) return undefined;
  const base = `${uaePassHost(production)}/idshub`;
  return {
    providerId: UAE_PASS_PROVIDER_ID,
    clientId: creds.clientId,
    clientSecret: creds.clientSecret,
    authorizationUrl: `${base}/authorize`,
    tokenUrl: `${base}/token`,
    userInfoUrl: `${base}/userinfo`,
    authentication: "basic",
    scopes: ["urn:uae:digitalid:profile:general"],
    // Defaults: the web login level and English pages. A request's own `ui_locales` /
    // `acr_values` (kept to the allowed values by `uaePassRequestPlugin`) override them.
    authorizationUrlParams: {
      acr_values: UAE_PASS_ACR_WEB,
      ui_locales: "en",
    },
    pkce: false,
    disableImplicitSignUp: true,
    mapProfileToUser: (profile) =>
      gateUaePassProfile(
        profile as UaePassProfile,
        () => callbackErrorUrl(defaultErrorURL),
        onProfile,
      ),
  } as GenericOAuthConfig;
}
