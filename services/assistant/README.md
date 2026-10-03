# assistant

Interest capture for the console's ✨ assistant **before any engine exists**. Nothing here
answers a prompt: it records who asked, from which page (route + record kind + record id), what
they typed, and who wants to be told at launch. The engine's home is `os/ai` when it is built
(Basalt ADR-0083); this service stays the demand log.

| Endpoint                   | Contract method      | Who                     |
| -------------------------- | -------------------- | ----------------------- |
| `POST /assistant/interest` | `assistantInterest`  | any member of the tenant |
| `GET /assistant/waitlist`  | `assistantWaitlist`  | the caller (own row)    |
| `GET /assistant/requests`  | `assistantRequests`  | the caller (own rows)   |

- Safeguarding and medical record kinds are refused (`invalid_argument`) — the console's
  context registry drops them first; this is the backstop (`isDeniedAssistantKind`, domain).
- Writes are idempotent (`Idempotency-Key`). Not audited: an ask is the user's own demand
  signal, not a change to academy records.
- Tables: `assistant_requests`, `assistant_waitlist` — tenant-owned, RLS ENABLE + FORCE.

```bash
encore test assistant/isolation.test.ts
encore test assistant/migrations.test.ts
```
