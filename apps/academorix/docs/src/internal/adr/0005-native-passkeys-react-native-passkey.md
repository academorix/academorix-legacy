# 0005 — Native passkeys on the app: react-native-passkey, verified by identity

- Status: Accepted
- Date: 2026-10-11
- Deciders: the owner (lane security-enrol, L.37)
- Refines: spec 044 Requirement 6.1 (passkeys on every surface); `apps/academorix/docs/src/internal/runbooks/mobile-release.md` step 8.

## Context

The console registers passkeys with the browser's WebAuthn API through Better Auth's passkey client.
React Native has no `navigator.credentials`: the app needs the platform API (iOS AuthenticationServices,
Android Credential Manager) through a native module. Better Auth ships no React Native passkey client, and
Expo has no first-party passkey module. The platform ceremony also differs from the browser's in two ways
Better Auth's endpoints don't expect: it reports a different WebAuthn origin (iOS `https://<rp id>`,
Android `android:apk-key-hash:<signing cert SHA-256>`), and the app holds a bearer token, not the
challenge cookie Better Auth sets.

## Decision

1. **Module.** `react-native-passkey@3.6.2` (MIT, maintained, iOS 15+ / Android 9+, no config plugin) in
   `apps/mobile`. It is a native module: it ships in the next development / store build, not over the air.
   A binary without it reports "can't create passkeys" (`passkeysSupported()` checks the module is linked).
2. **Server.** identity runs Better Auth's own `generatePasskeyRegistrationOptions` /
   `verifyPasskeyRegistration` server-side for the app (`POST /identity/me/passkeys/native/options`,
   `/verify`, `services/platform/identity/security.ts`). The challenge cookie travels to the app and back as an
   opaque value; the origin is accepted only from `envConfig().passkeyNativeOrigins` (never from the
   request), so the stored passkey is the same row the console's sign-in reads.
3. **Client.** `@academorix/identity` stays free of React Native: the app injects the ceremony
   (`createNativeIdentityClient({ nativePasskey })`), and `registerPasskey` switches to the native
   endpoints when it is present. Native errors are renamed to WebAuthn names so both apps explain a
   failure with the same copy.

## Consequences

- iOS works once `apple-app-site-association` on academorix.com lists the app under `webcredentials`
  (the app already declares `webcredentials:academorix.com`).
- Android needs the release signing certificate's SHA-256 in `services/lib/env-config.ts`
  (`ANDROID_SIGNING_CERT_SHA256`) and in academorix.com's `assetlinks.json` with
  `delegate_permission/common.get_login_creds`; until then Android answers "not configured".
- Passkey sign-in on the app (the `Passkey.get` ceremony) is a separate change; enrolment is this one.

## Revival trigger

Better Auth or Expo ship a supported React Native passkey client that handles native origins: switch to it
and retire the two identity endpoints.
