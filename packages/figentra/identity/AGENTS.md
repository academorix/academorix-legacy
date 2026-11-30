# @academorix/identity — agent rules

- Authentication only. Tenancy, IAM and audit are separate. Do not add the Better Auth organization
  plugin or tenant logic here.
- Lookup is identifier-first and never confirms whether an email exists. Keep that behaviour in
  `routeLookup` and the server.
- Never store a password in a client. Password policy checks run here; the server verifies.
- Bearer tokens live only in secure storage (`secureTokenStore`) on native, and are cleared on
  sign-out. Storage failures read as "no token".
- Biometric results stay on the device. The `BiometricGate` returns a yes or no, never the data.
- `src/core/server/` is a typed sketch of the plan, not a running server. Do not wire it into an app.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Email address (identifier at sign-in) | `lookup` request and response | Not logged; the response is the same for an unknown email |
| Password | typed into the form, sent to the server | Never stored here; common passwords are checked against `COMMON_PASSWORDS` |
| Session and bearer token | web: cookie and localStorage store; native: secure storage | Cleared on sign-out; never logged |
| Phone number and one-time code | `requestPhoneCode`, `verifyPhoneCode`, `attachPhone` (profile completion) | Not logged or stored here; the server checks the code (Twilio Verify) and attaches the number to the signed-in account only |
| Passkey summary and sessions list | `PasskeySummary`, `SessionSummary` | Shown to the member only |
| Biometric result | `BiometricGate` on the device | Yes or no only; no biometric data leaves the device |
