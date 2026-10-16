# Academorix desktop app (Tauri 2)

The academy console in a native shell. Decision record: `docs/adr/0021-desktop-app-tauri.md`; checklist:
`docs/specs/059-desktop-app/design.md`.

```
src-tauri/
  src/lib.rs          plugins, deep links, command registration
  src/commands.rs     the commands the webview may call (keychain, files, print, badge, notify, kiosk, updates)
  src/keychain.rs     the session token in the OS keychain
  src/menu.rs         app menu, shortcuts, tray
  src/telemetry.rs    Rust-side Sentry, no personal data
  build.rs            the list of commands (each becomes an `allow-<command>` permission)
  capabilities/       which window may call what (default = main, kiosk = check-in station)
  tauri.conf.json     what never changes per build; the per-build part is generated (below)
```

## Develop

```bash
# the web console's origin, for the system-browser sign-in (staging is fine)
export VITE_CONSOLE_URL=https://staging.console.academorix.com
pnpm --filter @academorix/console tauri:dev    # starts `pnpm dev:desktop` on :3200 and the window
```

`tauri:dev` talks to the local Encore API (`http://localhost:4000`) unless `VITE_API_URL` is set. Needs Rust (stable) and, on Linux,
`libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libsecret-1-dev`.

## Build

```bash
VITE_APP_ENV=staging VITE_API_URL=… VITE_CONSOLE_URL=… pnpm --filter @academorix/console tauri:build:staging
```

`scripts/desktop-config.mjs` turns the environment into `src-tauri/tauri.generated.conf.json` (git-ignored): the CSP with the API origin
and its socket, the Sentry / PostHog hosts, the channel's name and identifier (staging installs next to production), and `APP_VERSION`.
Compile-time values for the Rust side: `ACADEMORIX_APP_ENV`, `ACADEMORIX_DESKTOP_SENTRY_DSN`, `ACADEMORIX_UPDATER_PUBKEY`,
`ACADEMORIX_UPDATE_ENDPOINT`. Without the last two the updater isn't registered and the update commands answer "updates aren't set up".

## Release (CI)

`.github/workflows/desktop.yml`, "Run workflow", channel `staging` or `production` (production waits for approval). It builds macOS
universal, Windows x64 and Linux x64, signs what has keys, publishes the rolling release `desktop-<channel>` on GitHub Releases
(installers, `latest.json`, `downloads.json` with SHA-256) and smoke-tests the Windows and Linux builds in their real webviews.
The version is `apps/console/package.json`'s. The landing's `/download` shows the list when `NEXT_PUBLIC_DESKTOP_DOWNLOADS_URL` is
`https://github.com/<org>/<repo>/releases/download/desktop-production/downloads.json`.

### One-time setup (a human; values never go in a file)

1. **Updater key pair.** `pnpm --filter @academorix/console tauri signer generate -w ~/.academorix-updater.key`. Put the private key in
   Infisical `/ci` (prod) as `TAURI_SIGNING_PRIVATE_KEY` and its password as `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; set the **public** key as the
   repository variable `DESKTOP_UPDATER_PUBKEY`. Losing the private key strands installed apps (they only accept updates signed by it).
2. **Repository variables:** `DESKTOP_API_URL_STAGING`, `DESKTOP_API_URL_PRODUCTION` (https API origins), `DESKTOP_CONSOLE_URL_STAGING`,
   `DESKTOP_CONSOLE_URL_PRODUCTION` (the web consoles), `DESKTOP_SENTRY_DSN` (public). Create the GitHub environments `desktop-staging` and
   `desktop-production` (the latter with required reviewers).
3. **macOS.** An Apple Developer ID Application certificate exported as .p12 → `APPLE_CERTIFICATE` (base64) + `APPLE_CERTIFICATE_PASSWORD`;
   `APPLE_SIGNING_IDENTITY` ("Developer ID Application: … (TEAMID)"); an App Store Connect API key for `notarytool` → `APPLE_API_ISSUER`,
   `APPLE_API_KEY`, `APPLE_API_KEY_P8` (the .p8 text). Without them the macOS build is produced unsigned and the workflow says so.
4. **Windows.** Azure Trusted Signing (or an EV certificate): `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` in the vault and the signing
   command (with `%1` for the file) as the repository variable `WINDOWS_SIGN_COMMAND`.
5. **Linux.** `GPG_PRIVATE_KEY` + `GPG_PASSPHRASE`: each `.AppImage` / `.deb` gets a detached `.asc` on the release.
6. Run the workflow with `staging`, walk the acceptance list in the spec, then `production`.

### Roll back

The updater follows `latest.json` on the rolling release. To roll back, re-run the workflow on the last good commit (its version replaces the
manifest; the app only installs a version **higher** than its own, so cut a new patch version from that commit through changesets) or delete the
bad release's `latest.json` so apps stop updating while you fix forward. Installed apps never downgrade on their own.

## What is stored on the device (AGENTS.md PII table)

| What | Where | Notes |
|---|---|---|
| Session token | OS keychain, service `app.academorix.console` | only the signed-in member's own bearer; deleted on sign-out; never logged |
| Check-in station PIN | `localStorage`: salted PBKDF2 hash, never the digits | cleared on sign-out; 5 wrong tries lock the keypad 30 s, doubling to 5 min |
| Window size / position | the app's data directory (window-state) | no personal data |
| Logs | the OS log directory (`tauri-plugin-log`) | ids and codes only; no names, tokens or bodies |
| Everything else the console reads | memory only | no React Query persistence; medical and safeguarding are never cached (`gcTime: 0`) |

Notifications carry counts ("3 requests need a decision"), never a name.
