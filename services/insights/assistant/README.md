# assistant

The Academorix Assistant's capabilities (product tier of the AI engine, docs/adr/0007-ai-engine.md):
what each AI entry point may know, and the console chat. Model calls go to `services/platform/ai`.

| Endpoint                   | Contract method      | Who                                          |
| -------------------------- | -------------------- | -------------------------------------------- |
| `POST /assistant/run`      | `assistantRun`       | anyone who can read the subject record       |
| `/assistant/chat` (stream) | `assistantChat`      | any member of the tenant (console Assistant) |
| `POST /assistant/interest` | `assistantInterest`  | any member of the tenant (saved prompts)     |
| `GET /assistant/waitlist`  | `assistantWaitlist`  | the caller (own row)                         |
| `GET /assistant/requests`  | `assistantRequests`  | the caller (own rows)                        |

Capabilities (`capabilities.ts`): `coach.brief`, `coach.player-summary`, `coach.session-notes`,
`coach.assessment-wording`, `athlete.progress`, `athlete.drill`, `family.week`,
`family.thread-summary`, `family.translate`. Each reads the owning services as the caller
(`context.ts`, field allow-lists) and returns an AI-labelled draft; assessment suggestions are
validated against the sport's attribute set. `run` is idempotent (`Idempotency-Key`).

- Safeguarding and medical record kinds are refused (`invalid_argument`); thread capabilities
  need thread membership.
- Tables: `assistant_requests`, `assistant_waitlist` — tenant-owned, RLS ENABLE + FORCE.

```bash
encore test ./assistant/...
```
