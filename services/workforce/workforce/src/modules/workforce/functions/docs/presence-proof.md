# Presence proof (ACA-1975)

The design note the lead ruling of 20 Nov asked for, written to the CTO decision of 26 Nov (Linear
ACA-1975, decision comment). HIGH risk: two reads before merge.

## What it proves

That the person who owns a bound phone was holding it, and passed the phone's own Face ID or
fingerprint check, at the moment of a staff clock-in, a clock-out, or an inspector visit. It proves
nothing about where they were (the place check stays the venue pin, `rules-clock.ts`) and nothing
about who they are beyond "the person the manager approved this phone for".

## The pieces

1. **Binding (W5, ACA-1341, `api-devices.ts`).** The phone makes a P-256 key pair whose private half
   is usable only after the OS biometric check (Secure Enclave on iOS, Keystore with user
   authentication on Android). The app sends the PUBLIC half; a manager approves; the server keeps the
   public key, a 16-hex fingerprint and the binding id (`wdv_…`, "the device id"). The server refuses
   a key it could not verify a signature with later (not P-256 or RSA-2048+, not SPKI or a raw
   uncompressed point).
2. **Challenge.** `POST /workforce/presence/challenge` (`workforce.self`): the caller's one ACTIVE
   phone gets a one-time challenge: 32 random bytes, a purpose (`clock_in`, `clock_out`,
   `inspection_visit`), an optional subject (the inspection handshake id), 60 seconds to live. The
   answer carries the exact text to sign. At most five open challenges a person.
3. **Proof.** `POST /workforce/presence/proof`: the app runs the OS check, signs the text with the
   bound key (ECDSA SHA-256, DER or raw r||s), sends the signature. The server takes the challenge
   once (row lock; a second answer is `workforce_presence_challenge_used`, a late one
   `workforce_presence_challenge_expired`), verifies the signature against the stored public key of
   the same binding (still active), and writes one proof row: **a yes or a no** (`verified`), the
   device id, the purpose, the subject and the server's time. A bad signature is a recorded "no",
   audited, never retried on the same challenge.
4. **Use.** A proof is spent once, inside five minutes, by the thing it was asked for:
   - **clock:** `POST /workforce/clock` takes `proofId`; the proof must be the caller's own, a yes,
     of the matching purpose (`in` -> `clock_in`), unspent and fresh. The event's `proof` column
     keeps `{ v: 1, proofId, deviceId, verified: true, at }` and the proof row records the event id.
   - **inspection visit:** the oversight handshake's confirm step (`POST /inspections/handshake/confirm`
     with `presenceProofId`) calls the contract's internal `usePresenceProof`
     (`services/platform/service-kit/contracts/workforce.ts`). The person types the inspector's code, so the phone can't
     know the handshake id when it asks for the challenge: it asks with purpose `inspection_visit` and no
     subject, and the handshake names itself as the contract's `ref` (kept as what spent the proof). The
     proof is spent only once the code matched an open handshake, while its row is locked; a wrong code
     spends nothing, a refused proof confirms nothing. The same rules apply (the caller's own, a yes or an
     accepted manual entry, unspent, five minutes) and the handshake keeps the method, yes / no, device
     id and time; the inspector sees the method, yes / no and time.
5. **Setting `workforce.clock.presenceProof`.** `optional` (platform default: a clock-in without a
   proof is recorded as today) or `require` (stricter only: a phone clock-in without a valid proof is
   refused with `workforce_presence_proof_required`). With `require` an offline clock-in is refused:
   a challenge needs the server.
6. **Manual fallback.** A phone that can't do biometrics, a lost phone, no phone: the clock-in is a
   manager's manual entry (`POST /workforce/clock/manual`: a reason of 10 to 500 characters, method
   `manager`, flag `manual`, audited; never for oneself). For an inspection visit the manager records
   `POST /workforce/presence/manual` (purpose `inspection_visit`, a reason, never for oneself): a
   proof row with method `manual` and `verified: false`, audited. A reader decides whether it accepts
   a manual proof; the contract tells it which one it got.

## What is kept, and what never is

| Kept (tenant-owned, RLS ENABLE + FORCE) | Never stored, sent or logged |
| --- | --- |
| Binding: public key, fingerprint, label, platform, status, who decided | the private key (it never leaves the secure chip) |
| Challenge: random bytes, purpose, subject, expiry, spent time | any biometric value, template, score or match result from the OS |
| Proof: yes / no, method, device id, purpose, subject, time, what spent it, the manager's reason (manual only) | the signature after verification, a coordinate, a device serial or advertising id |

Challenges are deleted when the person's account is erased; proofs lose their person, manager and
reason links (the yes / no, time and device id stay with the academy's hours record, as clock events
do). Tenant erasure deletes every row.

## Threats and answers

| Threat | Answer |
| --- | --- |
| Replay of a captured signature | the challenge is single use (row lock) and lives 60 seconds; the proof is spent once |
| A colleague clocks in for someone | the key only signs after the phone owner's biometric check; the phone is bound to one person by a manager |
| A proof for one purpose used for another | the purpose and subject are inside the signed text and checked again at use |
| A stolen phone | the person or a manager revokes the binding (W5); a revoked or replaced phone's proofs fail |
| Guessing a proof id | public ids, tenant RLS, and a proof is only usable by its own person |
| A manager approving their own phone | refused unless they are the academy's only manager (audited `selfDecided`) |

## Where it is built

- Server (this service): `rules-presence.ts` (pure: purposes, the signed text, the key and signature
  checks, the two verdicts), `presence.ts` (`spendProof`, the one place a proof is spent),
  `api-presence.ts` (challenge, proof, manual, the contract's `usePresenceProof`), migration
  `6_workforce_presence`, the clock's `proofId` in `api-clock.ts`, the setting
  `workforce.clock.presenceProof`.
- Oversight (`services/oversight/handshake`): the confirm step's `presenceProofId`, spent through
  `usePresenceProof` with `ref` = the handshake id; migration `2_handshake_presence` keeps it.
- Phone: the local Expo module `apps/academorix/mobile/modules/presence-key` (Secure Enclave key with
  `.biometryCurrentSet` on iOS; Android Keystore, StrongBox when present, signing inside a
  BiometricPrompt with `BIOMETRIC_STRONG`; a new face or finger retires the key), and
  `apps/academorix/mobile/src/components/app-error-screen/workforce` (`provePresence`: challenge, OS check + signature, proof;
  `PresenceProofButton`, which takes the two calls from the screen's mutation hooks).
- Hooks (ACA-2486): `WorkforceApi` in `@academorix/api` (`workforceDevices`, `askWorkforceDevice`,
  `revokeWorkforceDevice`, `requestWorkforcePresenceChallenge`, `proveWorkforcePresence`,
  `workforceClock`, `clockWorkforce`; generated hooks from `hooks.config.json`) and
  `InspectionHandshakeApi` (`confirmInspectionHandshake`, the hand-written
  `useConfirmInspectionHandshake`: the handshake takes no Idempotency-Key and replays a repeat
  confirmation to the same person itself).
- Screens (ACA-2486), on the staff Me tab's Work card: Work phone (`/staff/work-phone`: set up this
  phone with its secure-chip key, see whether it is this phone by the key's fingerprint, stop using
  it), Clock in and out (`/staff/clock`: "Clock in with Face ID" sends `proofId`; without the check
  unless the server answers `workforce_presence_proof_required`) and an inspector's visit
  (`/staff/inspector-visit`: the eight digits, the representative, `presenceProofId` when this is
  the approved phone). No position is read on the phone yet, so the academy's location rule answers
  for itself.
