import type { GenericOAuthConfig } from "better-auth/plugins";
import { appMeta } from "encore.dev";

/**
 * UAE PASS (backlog 16.3) as a Better Auth generic-OAuth provider. Server-side code exchange
 * with Basic client auth; the client secret never leaves the back end. The Emirates ID number
 * (`idn`) is special PII: it is NEVER copied out of the userinfo response here. The verification
 * level and verified EN / AR names are recorded per UAE PASS uuid via `onProfile` (ADR 0011, 16.6).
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

/** `userType` → level; anything unknown counts as the lowest (sign-in only, not verified). */
export function uaePassLevel(userType: string | undefined): UaePassLevel {
  const t = userType?.trim().toLowerCase();
  return t === "sop2" || t === "sop3" ? t : "sop1";
}

/** "Verified identity" needs SOP2/3 (Emirates ID checked by UAE PASS); SOP1 is sign-in only. */
export function isVerifiedLevel(level: string | null | undefined): boolean {
  return level === "sop2" || level === "sop3";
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

/** The provider config, or undefined when either credential is unset (the provider is off). */
export function uaePassOAuth(
  creds: { clientId?: string; clientSecret?: string },
  production = appMeta().environment.type === "production",
  onProfile?: (profile: UaePassProfile) => Promise<void>,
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
    // Web login level; the mobile app-to-app variant is backlog 16.5.
    authorizationUrlParams: {
      acr_values: "urn:safelayer:tws:policies:authentication:level:low",
      ui_locales: "en",
    },
    pkce: false,
    disableImplicitSignUp: true,
    mapProfileToUser: async (profile) => {
      await onProfile?.(profile as UaePassProfile);
      return mapUaePassProfile(profile as UaePassProfile);
    },
  } as GenericOAuthConfig;
}
