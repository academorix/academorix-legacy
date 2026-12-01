# handshake

The inspection handshake between an Oversight inspector and the academy being visited (ACA-859;
Inspection row IN-11, Oversight OV-5b), built to the CTO ruling of 26 Nov. It replaces the demo code of
the Oversight app (a keyless 32-bit mix of a public mark, `@academorix/oversight-api/demo-proofs`), which
no file under `services/` may import.

| Endpoint | Method | Path | Auth | Notes |
| --- | --- | --- | --- | --- |
| `beginInspectionHandshake` | POST | `/oversight/handshakes` | official (`authority`), role `inspector` | new nonce + token, ten minutes; answers the 8-digit code of every five-minute window of its life and the public token, once (`sensitive`); an open handshake for the same inspection and phase is cancelled |
| `getInspectionHandshake` | GET | `/oversight/handshakes/:handshakeId` | official, the inspector who began it | `open` · `confirmed` · `locked` · `cancelled` · `expired`, attempts left, who confirmed (role + name as given) and how |
| `saveHandshakeLicenceContact` | PUT | `/oversight/licences/:academyRef/contact` | official, `head_of_licensing` or an authority admin | the contact on an academy's licence (email, language en / ar / ru); answers it masked |
| `getHandshakeLicenceContact` | GET | `/oversight/licences/:academyRef/contact` | same | masked; `oversight_no_licence_yet` when none is kept |
| `confirmInspectionHandshake` | POST | `/inspections/handshake/confirm` | academy member, `inspections.confirm` | the academy's person on duty types the code; only handshakes naming the session's active academy are looked at; a support session is refused; an optional `presenceProofId` is spent through the workforce contract (below) |
| `requestHandshakeContactCode` | POST | `/oversight/handshakes/public/code` | public | a 6-digit code to the licence contact (one a minute, the newest only); the same answer for every token |
| `completePublicHandshake` | POST | `/oversight/handshakes/public/confirm` | public | the token and the contact's code; the token is spent on success |

## The rules (rules.ts)

- **Code:** HMAC-SHA256 of the handshake id, the inspection id, a 128-bit server nonce and the five-minute
  window, keyed by `secret("InspectionHandshakeSecret")` read only through `readAppSecret()` (secret.ts);
  48 bits mod 10^8, shown as 8 digits. A typed code matches its window and the one after it.
- **Token:** 256 random bits (base64url), stored as SHA-256 only, single use, expires with the handshake
  (ten minutes).
- **Licence contact code:** 6 random digits, stored as an HMAC under the same key, ten minutes (never past
  the handshake), sent as account mail through notifications (`mail.ts`, en / ar / ru; the code only).
- **Attempts:** every wrong code counts. In the academy's app it counts against every open handshake of the
  caller's academy; on the public page against the token's handshake. The fifth locks it (`rate_limited`);
  the inspector starts again.
- **One answer for every failure:** a wrong, expired, used, cancelled or another academy's code is
  `oversight_code_invalid`. The same person confirming the same code again (a retry) gets the same
  confirmation; anyone else gets `oversight_already_confirmed`.

- **Presence (ACA-1975, CTO decision 26 Nov):** the confirming person may send the presence proof their
  bound phone just made (`POST /workforce/presence/challenge` with purpose `inspection_visit` and no subject,
  then `/workforce/presence/proof`; design note `services/workforce/workforce/src/modules/workforce/functions/docs/presence-proof.md`), or a
  manager's manual entry for them. Once the code matched an open handshake, and while its row is locked, the
  confirm step spends the proof through the workforce contract `usePresenceProof` (the caller's own proof,
  once, inside five minutes; `ref` = the handshake id; manual entries accepted and shown as manual). A wrong
  code never spends a proof; a refused proof (`oversight_presence_refused`) confirms nothing and counts no
  try. The handshake keeps the proof's id, method, yes / no, the bound phone's id and the time; the inspector
  and the confirmation show only the method, the yes / no and the time. The public page never carries one.

The key's value is the owner's deploy step (agents never set it). Outside local and test an unset key
refuses to make a code (fail closed); `encore test` always uses the fixed development key.

## Data

`inspection_handshakes` (migration 2 adds the presence columns), `handshake_contact_codes`,
`licence_contacts`: global by design and enforced in
code (a handshake belongs to an authority, which is a realm and not a tenant, and names the academy being
visited). Every statement in `store.ts` is filtered on the caller's authority and user, the caller's active
academy, or a token's SHA-256. No secret is stored. See `AGENTS.md` for the personal data.

## Not built yet

- The Oversight contract (`@academorix/oversight-api` handshake domain) still describes a phone-held seed;
  it moves to the server's codes, and the app's handshake domain switches to `http`, in the Oversight app
  lane. The academy-side confirm screen (console and mobile) and its hook come with the generated client.
- `lookupHandshake` (the inspector's name and official photo on the academy's screen) waits for DPIA
  question 10; `refuseHandshake`, `skipHandshake` and the receipt belong to the visit record, which is not
  on the server yet.
- Reach: the server has no licence register linking an academy to an authority yet, so it cannot check
  that the named academy is in the inspector's reach; the visit record will.
- Audit lines (the authority's audit chain, ADR 0065, is not built).

## Tests

`rules.test.ts` (the code, windows, normalising, tokens, contact codes, copy, the development key) and
`store.test.ts` (replay, expiry, wrong academy, brute force, single-use token, a newer contact code, wrong
authority; presence: spent only for a matched open handshake, a refused proof confirms nothing and counts no
try, manual kept as manual, a retry spends nothing, the inspector never sees the ids). They run under `encore test` with a fixed key; the real secret is never read.
