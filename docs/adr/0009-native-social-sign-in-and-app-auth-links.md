# 0009 — Native social sign-in, native passkey sign-in and app magic links

- Status: Proposed
- Date: 2026-10-11
- Deciders: the owner (release 1.0, mobile auth and first-run rebuild)
- Refines: spec 044 (sign-in methods on every surface), ADR 0005 (native passkeys), App Store Review
  Guideline 4.8.

## Context

The app's sign-in was email + password only. Better Auth already serves Google / Apple OAuth, passkeys
and magic links to the console, but each one assumes a browser: an OAuth redirect with a cookie, a
WebAuthn ceremony with the `Origin` header and a challenge cookie, and a magic link that sets a cookie in
whichever browser opens it. A React Native app has none of these, and an OAuth web view inside the app is
both a worse experience and rejected by Google for sign-in. Guideline 4.8 requires Sign in with Apple
whenever the iOS app offers another third-party sign-in.

## Decision

1. **Apple.** `expo-apple-authentication@~57` (Expo SDK module, iOS only, MIT). The native sheet returns
   an identity token minted for the bundle id; the app sends it with the raw nonce (its SHA-256 went to
   Apple) to Better Auth's `signIn.social({ idToken })`. identity accepts the Services ID and the bundle id
   as the token audience (`APP_BUNDLE_ID`, services/platform/identity/better-auth.ts). The native
   `AppleAuthenticationButton` is used as is (black on light, white on dark).
2. **Google.** `@react-native-google-signin/google-signin@^16.1.5` (the maintained Expo-compatible module,
   MIT). `GoogleSignin.signIn()` returns an ID token for the **web** client id, which is already the
   server's audience — no server change. The free edition uses the platform Google Sign-In SDK; Android
   Credential Manager one-tap ("Universal Sign In") is the module's sponsor edition and is not used.
   The module is loaded lazily and only when its TurboModule is linked, so an older binary hides the
   button instead of crashing. The config plugin is applied only when `GOOGLE_IOS_URL_SCHEME` is set
   (the option-less form is the Firebase variant and is never used).
3. **Implicit sign-up stays off.** A social identity without an Academorix account is refused
   (`disableImplicitSignUp`), and the app words it as "no account uses this account yet".
4. **Passkey sign-in.** identity runs Better Auth's `generatePasskeyAuthenticationOptions` /
   `verifyPasskeyAuthentication` server-side for the app (`POST /identity/passkeys/native/sign-in/*`,
   public, rate-limited per network), exactly as ADR 0005 does for enrolment: the challenge cookie travels
   as an opaque value, the origin comes only from `passkeyNativeOrigins`, the clientData type must be
   `webauthn.get`. Discoverable credentials only — no email is sent, so nothing reveals an account. The
   session is created by Better Auth's endpoint, so its hooks (deleted-account refusal, new-sign-in alert,
   `secondFactor: "passkey"`) apply; the app gets the session token as its bearer.
5. **Magic links open the app.** The app requests a link with `callbackURL: academorix://magic-link`
   (`academorix://` is a trusted origin; the native app sends no `Origin`, so the browser CSRF check is
   not widened). identity then emails `https://<site>/auth/magic?token=…` instead of Better Auth's verify
   URL. The site's AASA (`/auth/magic` with a `token` query) and the Android `autoVerify` filter hand it to
   the app, which completes `GET /auth/magic-link/verify` with its bearer; the browser never holds the
   session. Without the app the site's page says to open it on the phone and offers the custom scheme.

## Consequences

- Two native modules ship in the next store / development build (not over the air). Size: Apple ~40 KB,
  Google ~1 MB (the Google Sign-In SDK).
- Owner steps: an iOS OAuth client in Google Cloud (bundle `app.academorix.mobile`) whose id goes to
  `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` and reversed id to `GOOGLE_IOS_URL_SCHEME` in the EAS environments;
  an Android OAuth client with the release and upload signing certificates' SHA-1; the Sign in with Apple
  capability on the App ID (already `usesAppleSignIn`) and the Apple Services ID + key behind the existing
  `apple` sign-in secret; the release certificate's SHA-256 for `assetlinks.json` and
  `passkeyNativeOrigins` (ADR 0005).
- Passkey AutoFill in the email field (iOS "conditional" requests) is not available through
  react-native-passkey; the explicit "Sign in with a passkey" button shows the same system sheet.

## Revival trigger

Better Auth ships a supported Expo client for OAuth, passkeys and magic links (cookie bridging), or Google
retires the platform Sign-In SDK on Android — then revisit modules 1–2 and endpoints 4–5.
