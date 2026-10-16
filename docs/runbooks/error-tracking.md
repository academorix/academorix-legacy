# Error tracking (Sentry): setup and use

Code is done (ADR 0008 mobile, ADR 0012 console + landing). Nothing reports until a human sets the
values below. A DSN only lets a client **send** events, so it is public configuration, not a secret;
the auth token is a secret.

## One-time setup (human, sentry.io)

1. Sentry organization `academorix` (or the existing one). Note its **slug**.
2. Three projects (the mobile one exists, ADR 0008): `academorix-console` (platform JavaScript / Browser),
   `academorix-web` (JavaScript / Browser), mobile (React Native). Names for the first two are fixed by
   `apps/*/figentra.yaml` (`cap-observability`).
3. **Settings → Security & Privacy**: turn on *Prevent storing of IP addresses* and *Data scrubbing*;
   keep *Use default scrubbers* on. (The apps already send no IP or user; this is the second lock.)
4. Per project **Client Keys (DSN)**: copy the DSN.
5. **Settings → Developer Settings → Organization Token** (scopes `project:releases`, `org:read`):
   this is `SENTRY_AUTH_TOKEN`.
6. Alerts per project: *issue is first seen* and *issue regression* → email / Slack the on-call (1.2).

## Where each value goes

| Value | Name | Where | Visibility |
| --- | --- | --- | --- |
| Console DSN | `VITE_SENTRY_DSN` | Infisical `/ci` (staging, prod) | config |
| Landing DSN | `NEXT_PUBLIC_SENTRY_DSN` | Infisical `/ci` (staging, prod) | config |
| Mobile DSN | `EXPO_PUBLIC_SENTRY_DSN` | EAS environments (already set for production) | config |
| Org slug | `SENTRY_ORG` | Infisical `/ci`; EAS environments (mobile) | config |
| Auth token | `SENTRY_AUTH_TOKEN` | Infisical `/ci`; EAS secret, sensitive (mobile) | **secret** |

`bash tools/scripts/deploy-frontends.sh <staging|prod> --ensure-keys` creates the missing names in
Infisical as `__unset__`; replace each placeholder in the Infisical UI. `__unset__` is treated as not set.
A normal deploy then reports, uploads source maps (console: Vite plugin; landing: `sentry-sourcemaps.mjs`),
and deletes the maps from the deployed assets.

## Verify (human, staging, after the deploy)

1. Console: open the browser console on staging and run `setTimeout(() => { throw new Error("sentry-check") })`.
   The event appears in `academorix-console` within a minute with the environment `staging`, a readable stack
   (maps uploaded), **no user, no IP, no cookies**, and the route shown as `/...` without ids.
2. Landing: same on `staging.academorix.com`, in `academorix-web`.
3. Mobile: ADR 0008 / `mobile-release.md` 2.3 (a handled error through a staging build).
4. Open an event in each project and confirm *User*, *Request → Cookies / Headers / Body* are empty.
5. Tell Claude "Sentry verified"; the task is then closed.

## Reading reports

Only server faults (`internal`, `unknown`, `data_loss`, `unimplemented`) and thrown bugs are sent; a refused
action, a validation failure, an offline device or maintenance is not. Tags: `surface` (console / landing),
`area` (`route`, `root`, `request`), environment, release (commit). A message never carries an email, a person
id, a date or a long number: they appear as `[redacted]`.
