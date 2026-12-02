import { api, APIError } from "encore.dev/api";

import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import { hitIp, type RateLimitRule } from "#lib/rate-limit";
import { getAuth } from "../services/better-auth.service";
import { signupAttempts } from "../../../infra/cache";
import { CHALLENGE, challengeCookie, nativeOriginOf } from "../../security/actions/security.action";
import { rememberReportChallenge } from "./passkey-report-challenges";
import { markAppSession } from "../../sign_in/services/sign-in-alert.service";

/*
 * Native passkey SIGN-IN for the mobile app (the enrolment half is in security.ts).
 *
 *   POST /identity/passkeys/native/sign-in/options   request options for the platform ceremony
 *   POST /identity/passkeys/native/sign-in/verify    check the assertion, answer a session token
 *
 * Better Auth's browser endpoints read the challenge from a cookie and the WebAuthn origin from
 * the `Origin` header; the app's platform ceremony has neither (no cookie jar, and it reports
 * `https://<rp id>` / `android:apk-key-hash:…` itself). So, as for enrolment, identity runs
 * Better Auth's two endpoints server-side: the challenge cookie travels to the app as an opaque
 * value and back, and the origin is accepted only from `envConfig().passkeyNativeOrigins`.
 * Public and rate-limited per network; discoverable credentials only (no email is sent, so no
 * account's existence is revealed). The session is created by Better Auth's own endpoint, so the
 * session hooks (deleted-account refusal, new-sign-in alert, `secondFactor: "passkey"`) apply.
 */

export const PASSKEY_SIGN_IN_LIMIT = {
  bucket: "passkey-sign-in-ip",
  max: 30,
  windowMs: 60_000,
} as const satisfies RateLimitRule;

/** PublicKeyCredentialRequestOptionsJSON (what the platform passkey API takes). */
export interface PasskeyRequestOptionsWire {
  challenge: string;
  rpId?: string;
  timeout?: number;
  userVerification?: string;
  allowCredentials?: { id: string; type: string; transports?: string[] }[];
}

export interface NativePasskeySignInOptionsResponse {
  options: PasskeyRequestOptionsWire;
  /** Opaque; send it back with the assertion. */
  challenge: string;
}

/** AuthenticationResponseJSON from the platform passkey API. */
export interface NativePasskeyAssertionWire {
  id: string;
  rawId: string;
  type: "public-key";
  authenticatorAttachment?: "platform" | "cross-platform";
  response: {
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
    userHandle?: string;
  };
  clientExtensionResults?: Record<string, never>;
}

export interface NativePasskeySignInVerifyRequest {
  challenge: string;
  response: NativePasskeyAssertionWire;
}

export interface NativePasskeySignInResponse {
  /** The Better Auth session token: the app keeps it in SecureStore as its bearer. */
  token: string;
}

/** The session token from Better Auth's response headers (bearer plugin first, then the cookie). */
export function sessionTokenFrom(headers: Headers): string | null {
  const bearer = headers.get("set-auth-token");
  if (bearer) return bearer;
  for (const c of headers.getSetCookie()) {
    const pair = c.split(";")[0]!.trim();
    const eq = pair.indexOf("=");
    if (eq > 0 && pair.slice(0, eq).endsWith("session_token") && pair.length > eq + 1)
      return decodeURIComponent(pair.slice(eq + 1));
  }
  return null;
}

function refused(e: unknown): never {
  if (e instanceof APIError) throw e;
  // Unknown credential, failed signature, expired challenge: one answer for all of them.
  throw coded.unauthenticated(
    "identity_that_passkey_could_not_be_used",
    "that passkey couldn't be used to sign in; try another way",
  );
}

export const nativePasskeySignInOptions = api(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "POST",
    path: "/identity/passkeys/native/sign-in/options",
  },
  async (): Promise<NativePasskeySignInOptionsResponse> =>
    guard(async () => {
      await hitIp(signupAttempts, PASSKEY_SIGN_IN_LIMIT);
      const r = await getAuth()
        .api.generatePasskeyAuthenticationOptions({ headers: new Headers(), returnHeaders: true })
        .catch(refused);
      const challenge = challengeCookie(r.headers.getSetCookie());
      if (!challenge) throw APIError.internal("passkey challenge missing");
      // ACA-2765: the app may report this ceremony's failure once, before it has a session.
      const issued: unknown = r.response;
      if (issued !== null && typeof issued === "object")
        await rememberReportChallenge(Reflect.get(issued, "challenge"));
      return { options: r.response as unknown as PasskeyRequestOptionsWire, challenge };
    }),
);

export const nativePasskeySignInVerify = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/identity/passkeys/native/sign-in/verify",
    sensitive: true,
  },
  async (req: NativePasskeySignInVerifyRequest): Promise<NativePasskeySignInResponse> =>
    guard(async () => {
      await hitIp(signupAttempts, PASSKEY_SIGN_IN_LIMIT);
      if (!CHALLENGE.test(req.challenge ?? ""))
        throw coded.invalidArgument("identity_challenge_is_invalid", "challenge is invalid");
      const origin = nativeOriginOf(
        req.response?.response?.clientDataJSON ?? "",
        envConfig().passkeyNativeOrigins,
        "webauthn.get",
      );
      if (!origin)
        throw coded.failedPrecondition(
          "identity_passkeys_are_not_set_up",
          "passkeys aren't set up for this app on this platform yet",
        );
      const r = await getAuth()
        .api.verifyPasskeyAuthentication({
          headers: new Headers({ cookie: req.challenge, origin }),
          body: { response: { clientExtensionResults: {}, ...req.response } },
          returnHeaders: true,
        })
        .catch(refused);
      const token = sessionTokenFrom(r.headers);
      if (!token) throw APIError.internal("sign-in didn't create a session");
      // This route is the phone app's only: its session is created here, without the app's
      // user agent, so it is marked directly (the token may carry its signature after a dot).
      await markAppSession({ token: token.split(".")[0]! }, "mobile");
      return { token };
    }),
);
