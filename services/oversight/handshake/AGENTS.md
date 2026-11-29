# handshake — agent guide

Read `README.md` first. Root `AGENTS.md` rules apply.

## Rules

1. The key is `secret("InspectionHandshakeSecret")`, read only in `secret.ts` through `readAppSecret()`.
   Never log or return it, a code, a token or a contact address. Tests use a fixed key.
2. Never import `@academorix/oversight-api/demo-proofs` (the demo's keyless code) or anything from the
   fixture here.
3. Inspector endpoints are tagged `authority` and call `authorityCaller()`; the academy endpoint calls
   `tenantCaller()` and reads the academy from the session only; public endpoints take a token, never an id.
4. The tables are global and code-enforced: every statement names the caller's authority (and user), the
   caller's active academy, or a token's SHA-256. A new query that does not is a cross-authority or
   cross-academy leak.
5. A refused code is answered as a value from the store and thrown after the commit, so the try is counted.
   Every failure of a code reads `oversight_code_invalid`.
6. A presence proof is spent only through the workforce contract (`usePresenceProof`, the caller's own proof
   from AuthData), only after the code matched an open handshake. Never read workforce tables or keep a
   signature here.

## PII

| Data | Where | Who |
| --- | --- | --- |
| Licence contact email + language (an adult's work address) | `licence_contacts` | written by the authority's head of licensing or admin; shown to officials masked (`a•••@example.org`); used only to send the one-time code; never logged |
| Representative's role and name as given, who confirmed (user id), when | `inspection_handshakes` | the inspector who began the handshake; the confirming academy member sees their own confirmation |
| Presence proof of the confirming person (ACA-1975): method, yes / no, time, the workforce proof id (`wpp_`) and bound phone id (`wdv_`) | `inspection_handshakes.presence_*` | the inspector who began the handshake and the confirming member see the method, yes / no and time only; the ids stay in the table; never a signature, key or anything biometric |
| Token and codes | `inspection_handshakes.token_hash` (SHA-256), `handshake_contact_codes.code_hash` (HMAC) | never stored in the clear, never logged |
