# calendar-sync — agent notes

- Never read or store an event title, description or attendee from a user's calendar. If a
  provider sends one anyway, drop it in `providers.ts`. The tests assert that titles never reach a
  table or the busy feed.
- A connection belongs to the caller's own user in the active tenant. There is no endpoint that
  connects or reads someone else's calendar.
- Tokens only go through `core.ts` (`accessToken` refreshes under an advisory lock).
- Notifications are unauthenticated calls. Resolve the channel by id and check its token or
  clientState by hash (constant time) before queueing anything.

## PII

| Data                              | Table                                       | Class    | Notes                                                                    |
| --------------------------------- | ------------------------------------------- | -------- | ------------------------------------------------------------------------ |
| OAuth tokens                      | `calendar_connections.token_blob`           | secret   | AES-256-GCM, AAD = connection id; purged on disconnect / `invalid_grant` |
| Busy intervals                    | `busy_items`                                | internal | times only; provider event id stored as SHA-256                          |
| Sync token / channel ids          | `calendar_connections`, `calendar_channels` | internal | channel token stored as SHA-256                                          |
| Our sessions in a user's calendar | `pushed_events`                             | internal | our event id ↔ provider event id                                         |
| User ↔ staff                      | `staff_links`                               | internal | read model                                                               |
