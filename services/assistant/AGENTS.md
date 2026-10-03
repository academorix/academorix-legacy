# assistant — agent notes

- Interest capture only. Do not add a model call, an AI SDK or an AI gateway here — the engine
  belongs in `os/ai` (Basalt ADR-0083 / ADR-0090); route that to `architecture-guardian`.
- Every read is the caller's own rows (`user_id = AuthData.userID`) inside `withTenant`.
- Never accept a safeguarding / medical kind or its record id (`isDeniedAssistantKind`).
- Prompts are capped at `ASSISTANT_MAX_PROMPT` (2000) characters; store nothing else free-text.

## PII

| Data                                   | Table                | Class    | Notes                                                       |
| -------------------------------------- | -------------------- | -------- | ----------------------------------------------------------- |
| Asker's user id                        | `assistant_requests` | internal | reads are the asker's own rows                              |
| Prompt text (may name a child)         | `assistant_requests` | personal | returned only to its author; never in logs, audit or events |
| Page route + record kind + record id   | `assistant_requests` | internal | never a safeguarding / medical kind                         |
| Launch-list membership                 | `assistant_waitlist` | internal | the user's own flag                                         |
