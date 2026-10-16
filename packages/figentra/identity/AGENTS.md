# @academorix/identity — agent rules

- Authentication only. Tenancy, IAM and audit are separate. Do not add the Better Auth organization
  plugin or tenant logic here.
- Lookup is identifier-first and never confirms whether an email exists. Keep that behaviour in
  `routeLookup` and the server.
- Never store a password in a client. Password policy checks run here; the server verifies.
- Bearer tokens live only in secure storage (`secureTokenStore`) on native, and are cleared on
  sign-out. Storage failures read as "no token".
- The desktop console (`@academorix/identity/desktop`, backlog 3D.4) keeps its bearer token only in
  the OS keychain (`keychainTokenStore`). Sign-in is the system browser + a PKCE-bound one-time code
  returned by the `academorix://auth/callback` deep link; the deep link never carries a token, and
  the PKCE verifier never leaves the app's memory.
- Biometric results stay on the device. The `BiometricGate` returns a yes or no, never the data.
- `src/server/` is a typed sketch of the plan, not a running server. Do not wire it into an app.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Email address (identifier at sign-in) | `lookup` request and response | Not logged; the response is the same for an unknown email |
| Password | typed into the form, sent to the server | Never stored here; common passwords are checked against `COMMON_PASSWORDS` |
| Session and bearer token | web: cookie and localStorage store; native: secure storage | Cleared on sign-out; never logged |
| Passkey summary and sessions list | `PasskeySummary`, `SessionSummary` | Shown to the member only |
| Biometric result | `BiometricGate` on the device | Yes or no only; no biometric data leaves the device |
