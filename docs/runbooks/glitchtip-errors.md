# Error reports to GlitchTip (errors.academorix.com)

GlitchTip is a self-hosted, Sentry-compatible error tracker, run by Academorix in the UAE at
`https://errors.academorix.com`. The apps keep the Sentry SDKs (`@sentry/react`,
`@sentry/react-native`, the Rust `sentry` crate on the desktop) and send to whichever server their
DSN names. Moving from sentry.io to GlitchTip is a **configuration change only**: swap the DSNs, and
for mobile source maps set `SENTRY_URL`. No code change, no new secret in the backend (the backend
has no error-reporting SDK).

Nothing changes until the owner swaps the values. The no-personal-data rules stay exactly as in
`docs/adr/0008-sentry-mobile-errors.md`: `sendDefaultPii: false`, no user, IP, screenshots, view
hierarchy or replay, navigation breadcrumbs only, no tracing.

## What reads what

| App | DSN (public build value) | Source maps / releases | Where the value lives |
| --- | --- | --- | --- |
| Mobile (`apps/mobile`) | `EXPO_PUBLIC_SENTRY_DSN` (`lib/error-reporting.ts`) | `SENTRY_AUTH_TOKEN` (secret), `SENTRY_ORG`, `SENTRY_PROJECT`, **`SENTRY_URL`** (`app.config.ts`: the Expo plugin passes it to sentry-cli; unset = sentry-cli's own default) | Infisical `/apps/mobile` (`dev`, `staging`, `prod`) → EAS (`development`, `preview`, `production`) with `sync-to-eas.sh` |
| Console (`apps/console`) | `VITE_SENTRY_DSN` (`src/lib/error-reporting.ts`) | none (no upload plugin) | Infisical `/ci` (`staging`, `prod`) for `tools/scripts/deploy-frontends.sh`; GitHub → Environments `staging` / `production` → secret `VITE_SENTRY_DSN` for `.github/workflows/frontends.yml` |
| Landing (`apps/web`) | `NEXT_PUBLIC_SENTRY_DSN` (`lib/error-reporting.ts`) | none | same as the console: Infisical `/ci` + GitHub Environment secret `NEXT_PUBLIC_SENTRY_DSN` (inlined at build time, so no Worker secret) |
| Desktop (`apps/console/src-tauri`) | `ACADEMORIX_DESKTOP_SENTRY_DSN` (native) and `VITE_SENTRY_DSN` (web view) | none | GitHub → repository **variables** `ACADEMORIX_DESKTOP_SENTRY_DSN`, `VITE_SENTRY_DSN` (`.github/workflows/desktop-release.yml`) |
| Backend (`services/`) | — | — | no SDK; nothing to change |

## Owner steps (about 30 minutes)

1. **GlitchTip projects.** `https://errors.academorix.com` → sign in → create the organization
   **academorix** (if it isn't there) → **Projects → Create project** four times, platform as
   shown: `academorix-mobile` (React Native), `academorix-console` (React), `academorix-web`
   (React), `academorix-desktop` (Rust). Organization settings → turn on IP scrubbing if your
   GlitchTip version offers it (the SDKs already send no user or IP).
2. **Copy each DSN.** Project → Settings → **Client keys (DSN)** → copy the DSN. It looks like
   `https://<public-key>@errors.academorix.com/<project-id>`. A DSN only lets a client send
   events; it is public build config, not a secret.
3. **Auth token for mobile source maps.** Your avatar → **Profile → Auth tokens → Create** with
   scopes `project:read`, `project:write`, `project:releases`, `org:read`. Copy it once.
4. **Infisical (https://eu.infisical.com) → project academorix-legacy.** Set, per environment
   (`dev`, `staging`, `prod`):
   - folder `/apps/mobile`: `EXPO_PUBLIC_SENTRY_DSN` = the mobile DSN; `SENTRY_URL` =
     `https://errors.academorix.com/`; `SENTRY_ORG` = `academorix`; `SENTRY_PROJECT` =
     `academorix-mobile`; `SENTRY_AUTH_TOKEN` = step 3's token.
   - folder `/ci` (`staging`, `prod`): `VITE_SENTRY_DSN` = the console DSN;
     `NEXT_PUBLIC_SENTRY_DSN` = the web DSN.
   Use one GlitchTip project per app for every environment (the SDKs tag `environment`), or one
   project per app per environment if you prefer: then each environment gets its own DSN here.
5. **Sync.**
   - EAS: `bash .claude/worktrees/sync-to-eas.sh staging` then `bash .claude/worktrees/sync-to-eas.sh prod`
     (and `dev`). `SENTRY_URL` lands with "secret" visibility (the script makes only
     `SENTRY_ORG`, `SENTRY_PROJECT`, `GOOGLE_IOS_URL_SCHEME` and `ACADEMORIX_IOS_NFC` plaintext);
     the build reads it either way. To see it in the EAS dashboard, add it to `PLAIN_BUILD` in
     that script.
   - GitHub: repository → Settings → Environments → `staging` → `VITE_SENTRY_DSN` and
     `NEXT_PUBLIC_SENTRY_DSN` → **Update secret**; the same in `production`. Repository →
     Settings → Secrets and variables → Actions → **Variables** → `VITE_SENTRY_DSN` and
     `ACADEMORIX_DESKTOP_SENTRY_DSN` (desktop builds).
6. **Ship.** Mobile: the next EAS build (a new `SENTRY_URL` changes the build's upload, and the DSN
   is inlined into the JavaScript, so an EAS Update also carries a new DSN). Console and landing:
   the next `frontends` run (Actions → frontends → Run workflow, `staging` then `prod`). Desktop:
   the next desktop release.
7. **Check.** In staging, open the console and run
   `setTimeout(() => { throw new Error("glitchtip check") })` in the browser's developer console;
   the event arrives in `academorix-console` within a minute. For mobile, check that the next
   staging build's first error arrives with a readable stack (source maps uploaded).

## Rollback

Put the old sentry.io DSNs back in the same places and re-run step 5–6; unset `SENTRY_URL` to send
source maps to sentry.io again.
