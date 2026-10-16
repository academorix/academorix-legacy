# calendar-sync — Google / Microsoft calendars for staff

Each staff member connects their own calendar. OAuth uses PKCE with server-side code exchange, and
tokens are sealed at rest.

- Changes arrive by push: Google watch channels and Graph subscriptions, plus incremental sync tokens
  (Google `syncToken`, Graph `deltaLink`; a 410 triggers a full resync).
- The cron `calendar-sync-renew-channels` renews anything that expires within 24 h.
- **Free/busy only:** reads ask for times only, parsers drop anything else, and busy intervals are
  stored with a hashed provider id. They go to `scheduling.replaceBusyBlocks` for each staff record
  of the user (read model `staff_links`, fed by the `tenancy.staff-changed` subscription).
- **Push:** scheduling's `session-changed` → `sessionInfo` → the coaches' connected calendars
  (create / update / delete, tracked in `pushed_events`).
- ICS feeds stay in scheduling.

## Secrets and config (names only)

| Name                                                        | Kind       | Purpose                                                                   |
| ----------------------------------------------------------- | ---------- | ------------------------------------------------------------------------- |
| `GoogleCalendarClientSecret`                                | secret     | Google OAuth client secret                                                |
| `MicrosoftCalendarClientSecret`                             | secret     | Microsoft Entra client secret                                             |
| `CalendarTokenEncryptionKey`                                | secret     | token keyring `<kid>:<base64 32 bytes>[,…]`                               |
| Client ids, API origin, console origin | code config | `calendar` / `apiBaseUrl` / `consoleUrl` in `../../lib/env-config.ts`, per environment (no process env on Encore Cloud). Empty client id = provider off. Callbacks are `<apiBaseUrl>/integrations/calendar/<provider>/callback` and `/notify`; a connect with `returnTo: "console"` returns to `<consoleUrl>/settings/calendar`. `returnTo` is a name from an allow-list (`app` · `console`), never a URL |

Tests use recorded payloads (`recorded-providers.ts`) via `fakeCalendar()` (`fake-calendar.ts`, `setCalendarFetchForTests` under it); they need no secrets. A PR preview answers with the same recordings (`docs/plans/provider-fakes.md`).
