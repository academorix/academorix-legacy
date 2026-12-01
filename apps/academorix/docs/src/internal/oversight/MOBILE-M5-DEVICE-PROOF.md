# Oversight mobile M5: the device proof, hand-off note

Written 28 Nov 2026 with ACA-810 (ADR 0076). The server half is built; this note is what the phone app (and the
web inspector) do to stop answering `device_proof_unavailable` in production.

## What exists on the server (identity)

| Call | Who | What |
| --- | --- | --- |
| `POST /identity/me/device-keys/options` `{ purpose: "oversight" }` | the signed-in official, fresh second factor | WebAuthn creation options (platform authenticator, user verification required, attestation `direct`) |
| `POST /identity/me/device-keys` `{ purpose, label?, response }` + `Idempotency-Key` | the same official | verifies and stores the key; answers the key (credential id, attestation format and verified flag, device type) |
| `GET /identity/me/device-keys?purpose=oversight` | the official | their live keys |
| `DELETE /identity/me/device-keys/:credentialId?purpose=oversight` | the official | revokes a key (a lost phone) |
| internal `deviceProofOptions` `{ userId, purpose, challenge }` | services/oversight | request options for signing one of its own single-use challenges; `bound: false` means bind first |
| internal `verifyDeviceProof` `{ userId, purpose, challenge, response }` | services/oversight | yes or no (`device_proof_refused` for every failure) plus the key's attestation |

The verifier is `services/id/identity/src/modules/identity/actions/device-proof.ts`; the challenges stay Oversight's
(`services/oversight/oversight/presence-rules.ts`: at most five single-use challenges per offline purpose in a
visit pack, `handshake` online only).

## What M5 builds in `apps/oversight/oversight-mobile`

1. **The module.** `react-native-passkey` (catalogue 3.6.2), as `apps/academorix/mobile/src/functions/passkey.function.ts` uses it for sign-in:
   `Passkey.create(options)` for binding, `Passkey.get(options)` for a proof. It needs the associated domains
   entitlement (`webcredentials:<rp id>`) on iOS and the Digital Asset Links file plus the release signing
   certificate's SHA-256 (`ANDROID_SIGNING_CERT_SHA256`, which fills `passkeyNativeOrigins`) on Android; those
   are owner steps (signing and the app's identifiers), not code.
2. **Install a real proof** in the app's copy of the one seam (`lib/passkey.ts` on the web:
   `installDeviceProof({ makeBinding, sign })`). `makeBinding` runs the two binding calls above; `sign` runs
   `Passkey.get` over the stamp's challenge with the options from the visit pack (or from Oversight online).
   The demo keeps its simulated proof behind `isDemo`; production installs the real one, never the demo's.
3. **Keep the assertion, not the challenge's answer in clear.** A real passkey asks the official at the moment
   of the event, so the assertion is made then and kept in the encrypted device vault until the stamp is sent
   (the one point the simulation never showed, INSPECTION-WAVE-4 open items). An assertion is single use: a
   failed send that the server already counted answers `challenge_used`, and the app asks for a new challenge.
4. **Words.** The settings screen lists the official's device keys (label, when added, "verified by the
   platform" or "not verified") and offers "Remove"; binding is offered from the visit flow when
   `bound: false`. New words go in `locales/<lang>/oversight.json` under `oversight.mobile.*` in en, ar and ru.
5. **Refusals.** `device_proof_refused` on a stamp is final for that challenge: show the stamp as not proved and
   offer "Try again" with a new challenge; never retry the same assertion.

## Left for the web inspector (`apps/oversight`)

The same `installDeviceProof` with the browser's `navigator.credentials.create` / `.get` (or
`@simplewebauthn/browser`, already in the lockfile through Better Auth). Oversight's presence and stamp endpoints
must call `verifyDeviceProof` when they move into `services/oversight` (BACKEND-BRIEF section 12).
