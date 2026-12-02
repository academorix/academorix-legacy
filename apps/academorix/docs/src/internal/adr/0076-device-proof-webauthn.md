# 0076 — Device proof: WebAuthn passkeys on web and native, one server verifier

- Status: Accepted (CTO decision, 26 Nov 2026, under the owner's "apply all recommendations")
- Date: 2026-11-28
- Deciders: CTO (ruling on ACA-810); owner (the rule to apply the recommendations)
- Issue: ACA-810 (row 21.4, OW-device, IN-9; platform ask A12), shared with Workforce W5 and W6
- Builds on: ADR 0005 (passkeys on the phone app), ADR 0057 (the authority principal), ACA-883 (offline
  challenges: at most five single-use challenges per purpose in a visit pack)
- Related: `apps/academorix/docs/src/internal/oversight/backend-brief.md` section 12 ("Device proof and attestation"),
  `apps/oversight/oversight/src/functions/passkey.function.ts` (the one client seam), `apps/academorix/docs/src/internal/oversight/MOBILE-M5-DEVICE-PROOF.md`

## Context

The inspector's stamps (start, evidence, close, handshake) must prove three things: this account, this device,
its owner present. Until now the proof was simulated in the demo build only; a production build installs none and
every call refuses with `device_proof_unavailable`. The open questions were the mechanism, the native module and a
decision-record number. Workforce clock-in (W5, W6) needs the same proof.

## Decision

1. **WebAuthn passkeys on both surfaces.** The browser's platform passkey on the web (the inspector web app, the
   console), and a native passkey module in the Expo apps: `react-native-passkey` (already in the catalogue at
   3.6.2 and used by `apps/academorix/mobile` for sign-in), which opens the system passkey sheet (Face ID, a fingerprint or
   the device passcode). No custom crypto, no App Attest or Play Integrity SDK of our own: the platform's
   authenticator holds a hardware-backed key.
2. **One server verifier, in identity.** `services/id/identity/src/modules/identity/actions/device-proof.ts` wraps
   `@simplewebauthn/server` (13.3.3, the library Better Auth's passkey plugin already uses) and is the only code
   that checks a device signature. Products never verify one: they call identity's internal
   `verifyDeviceProof` and get yes or no plus the key's attestation.
3. **Device binding** is a WebAuthn credential registered to that person for one purpose (`oversight` or
   `workforce`): `POST /identity/me/device-keys/options` then `POST /identity/me/device-keys`. It asks for a
   platform authenticator, user verification required, attestation `direct`, ES256 or RS256 only. A device key
   has its own user handle (SHA-256 of purpose and user id), so it never replaces the person's sign-in passkey
   on the same authenticator, and a sign-in passkey never counts as a device proof. Binding needs a fresh
   second factor; at most five live keys per person and purpose; the binding challenge is single use, five
   minutes, stored only as a SHA-256.
4. **Attestation is stored as it was, never upgraded.** A verified attestation statement (`apple`,
   `android-key`, `packed` ...) is stored as verified; `none` (a browser's usual answer, and a synced passkey's)
   is stored as unverified. The presence lock rule of the brief stands: a product may require a verified
   attestation before it counts a key.
5. **The signed challenge** is a WebAuthn assertion over a single-use challenge the product issued (Oversight's
   own store, `services/oversight/oversight/presence-rules.ts`): over exactly that challenge, by a live key of
   that person for that purpose, user verified, at an accepted origin (an https page on the RP id or a host
   under it; the phone app's native origins `envConfig().passkeyNativeOrigins`), the signature counter moving
   forward (compare-and-set, so two proofs racing on one counter cannot both pass). Every failure answers the
   same word, `device_proof_refused`.
6. **The place check stays a separate step**, the product's own (the stamp's coordinates against the visit's
   place), never folded into the signature.
7. **Offline challenges follow ACA-883.** A visit pack carries at most five single-use challenges per offline
   purpose with the request options from identity's internal `deviceProofOptions`; the device signs at the
   moment of the event and keeps the assertion (encrypted, in the device vault) until the stamp is sent; the
   server checks it on arrival like an online one.
8. **Production keeps refusing until the client side ships.** The server verifier is built; the web inspector
   installs a real proof into `apps/oversight/oversight/src/functions/passkey.function.ts` (`installDeviceProof`) and the Oversight
   phone app does the same at M5. Until then `device_proof_unavailable` stands in production.

## Consequences

- One standard and one verifier for Oversight and Workforce; the swap on the client is in one file per app.
- A synced passkey (iCloud Keychain, Google Password Manager) proves "this person, user verified, on an
  authenticator they hold", not "this exact handset": `deviceType` is `multiDevice` and attestation is `none`.
  A product that needs the handset itself requires `attestationVerified` and `singleDevice`; that choice is the
  product's, recorded in its rules, not the verifier's.
- A device key is discoverable on the same RP id as sign-in passkeys, so it can appear in a sign-in picker;
  picking it there fails the sign-in (Better Auth does not know it) and changes nothing. The proof ceremony
  lists only the person's device keys (`allowCredentials`), so the reverse cannot happen.
- Two tables are added to identity (`device_credentials`, `device_binding_challenges`, migration 40), global by
  design like `passkey`, code-enforced by the caller's user id, deleted with the account.

## Not decided here

- Whether Oversight's presence lock requires `attestationVerified` (the authority's visit rules decide; the
  brief says the lock needs a real device proof).
- The Workforce screens that call the verifier (W5, W6).
