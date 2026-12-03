# @academorix/audit — agent rules

- This is pure logic. It must not open a database, make a network call or read a request. The
  owning service writes and stores events.
- Tenant, scope and actor come from the session when the writer builds an event. Never accept them
  from request input.
- Every changed field gets a class (`public`, `internal`, `pii`, `special`). A new field that
  carries personal data is classified in the same change.
- Store IP and user agent only as salted hashes (`ipHash`). Never add a raw value. No view sends
  them (`toWireView` drops `ipHash` / `uaHash`, ACA-4009); they stay server-side for abuse checks.
- Reveal of masked values needs `audit.reveal_pii` or `audit.reveal_special` and a reason; the
  reveal is itself logged. The core does not reveal anything by default.
- Keep the action catalog typed. A new action is added here, not as a string in a service.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Actor (user, person, role) | `AuditEvent.actor`, set by the writer | Shown to owners and admins only |
| Before and after values | diffs built by `diff.ts` | Masked by class; `pii` and `special` values are never shown unmasked by default |
| IP address and user agent | `ipHash` (salted hash) | The raw value is never stored; the hashes never leave the server on a view |
| Record ids and counts (for example messages) | event payload | The body of a message is never audited |
