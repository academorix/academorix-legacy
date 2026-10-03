# calendar-sync — Google / Microsoft calendars for staff

Each staff member connects their own calendar. OAuth uses PKCE with server-side code exchange, and
tokens are sealed at rest.

- Changes arrive by push: Google watch channels and Graph subscriptions, plus incremental sync tokens
  (Google `syncToken`, Graph `deltaLink`; a 410 triggers a full resync).
- The cron `calendar-sync-renew-channels` renews anything that expires within 24 h.
- **Free/busy only:** reads ask for times only, parsers drop anything else, and busy intervals are
  stored with a hashed provider id. They go to `scheduling.replaceBusyBlocks` for each staff record
  of the user (read model `staff_links`, fed by `POST /internal/calendar-sync/staff-links`).
- **Push:** scheduling's `session-changed` → `sessionInfo` → the coaches' connected calendars
  (create / update / delete, tracked in `pushed_events`).
- ICS feeds stay in scheduling.

## Secrets and config (names only)

| Name                                                        | Kind       | Purpose                                                                   |
| ----------------------------------------------------------- | ---------- | ------------------------------------------------------------------------- |
| `GoogleCalendarClientSecret`                                | secret     | Google OAuth client secret                                                |
| `MicrosoftCalendarClientSecret`                             | secret     | Microsoft Entra client secret                                             |
| `CalendarTokenEncryptionKey`                                | secret     | token keyring `<kid>:<base64 32 bytes>[,…]`                               |
| `GOOGLE_CALENDAR_CLIENT_ID`, `MICROSOFT_CALENDAR_CLIENT_ID` | env config | client ids                                                                |
| `CALENDAR_PUBLIC_BASE_URL`                                  | env config | https base for `/integrations/calendar/<provider>/callback` and `/notify` |
| `CONSOLE_PUBLIC_URL`                                        | env config | the console origin a connect with `returnTo: "console"` returns to (`/settings/calendar`); local default `http://localhost:3200` (set `https://console.academorix.com` in production, `https://staging.console.academorix.com` in staging; unset elsewhere = refused). `returnTo` is a name from an allow-list (`app` · `console`), never a URL |

Tests use recorded payloads (`test-recordings.ts`) via `setCalendarFetchForTests`; they need no secrets.
