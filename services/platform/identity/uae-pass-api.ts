import { fromPublicId } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";

import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { uaePassCredentials } from "./secrets";
import { UAE_PASS_PROVIDER_ID } from "./uae-pass";
import { uaePassIdentityOf, type UaePassIdentityView } from "./uae-pass-store";

/*
 * UAE PASS read endpoints (backlog 16.3, ADR 0013). The flows themselves are Better Auth's:
 *
 *   POST /auth/sign-in/social   { provider: "uaepass", callbackURL, errorCallbackURL }  sign in
 *        (+ requestSignUp: true from the sign-up flow only)
 *   POST /auth/link-social      { provider: "uaepass", callbackURL }   link, signed in (Settings)
 *   GET  /auth/callback/uaepass                                         the registered redirect URI
 *   POST /auth/unlink-account   { providerId: "uaepass" }              unlink
 *   POST /auth/sign-out         answers `url` = the UAE PASS logout when the user has a link
 *
 * A refusal returns to errorCallbackURL with `?error=` one of uaepass_unverified,
 * uaepass_link_required, uaepass_identity_in_use, uaepass_profile_unavailable (uae-pass.ts),
 * or Better Auth's own (signup_disabled, account_already_linked_to_different_user,
 * email_doesn't_match, state_mismatch …).
 */

export interface UaePassStatusResponse {
  /** Both UaePass secrets are set here: the sign-in screen may offer the button. */
  enabled: boolean;
  /** The Better Auth provider id to pass as `provider`. */
  providerId: string;
  /** Staging IdP (stg-id.uaepass.ae) everywhere but production. */
  staging: boolean;
}

/** `GET /identity/uae-pass`: whether UAE PASS sign-in is on in this environment. Public. */
export const uaePassStatus = api(
  { expose: true, auth: false, method: "GET", path: "/identity/uae-pass" },
  async (): Promise<UaePassStatusResponse> => {
    const c = uaePassCredentials();
    return {
      enabled: Boolean(c.clientId && c.clientSecret),
      providerId: UAE_PASS_PROVIDER_ID,
      staging: appMeta().environment.type !== "production",
    };
  },
);

export interface MyUaePassResponse {
  /** Null when the caller's account isn't linked to UAE PASS. */
  identity: UaePassIdentityView | null;
}

/**
 * `GET /identity/me/uae-pass`: the caller's own UAE PASS-verified attributes ("Verified with
 * UAE PASS", prefill of EN / AR names). Never the Emirates ID: its last 4 digits, masked.
 */
export const myUaePass = api(
  { expose: true, auth: true, method: "GET", path: "/identity/me/uae-pass" },
  async (): Promise<MyUaePassResponse> =>
    guard(async () => {
      const a = caller();
      return { identity: await uaePassIdentityOf(fromPublicId("user", a.userID)) };
    }),
);
