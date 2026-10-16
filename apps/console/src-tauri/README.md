# Academorix Console — desktop shell (Tauri 2)

`src/lib.rs` wires the plugins; `src/shell.rs` owns links and the updater, `src/native.rs` the menu, tray, badge and notifications (see the console README, "Native shell"); the SPA in `../src` is unchanged and runs the same in a browser.

## Plugins

| Plugin | What it does here |
| --- | --- |
| `single-instance` (first plugin, `deep-link` feature) | A second launch focuses the running window; an `academorix://` argument of that launch reaches the running instance's deep-link handler. |
| `window-state` | Saves and restores position, size, maximised / fullscreen per window label. |
| `deep-link` | `academorix://…` opens in the app (scheme registered by the installer; development runs and AppImages register it at start). |
| `updater` | Checks GitHub Releases (`…/releases/latest/download/latest.json`) 20 s after launch and every 6 h; the page offers "Restart to update". **Registered only when the build has `ACADEMORIX_UPDATER_PUBKEY`** (see below). |
| `notification` | Native OS notifications, driven from Rust only (`native::desktop_notify`, `desktop_allow_notifications`); the page holds no permission for it. |
| `log` | stdout + a rotating file in the OS log dir (5 files × 2 MB). Debug level in dev, info in release. Link logs name the scheme only, never a path. |

## Links

`src/links.rs` maps a link to an in-app `path?query`; nothing else (host, scheme, fragment) ever
reaches the page, and anything that is not ours is dropped.

- `academorix://athletes/ath_1?tab=x` → `/athletes/ath_1?tab=x` (first segment is the host slot);
  `academorix://console.academorix.com/teams` → `/teams`.
- `https://console.academorix.com/…`, `https://staging.console.academorix.com/…` (and the apex in
  `VITE_CONSOLE_APEX` when the build sets one) → the same path. `https://<slug>.<apex>/…` adds
  `?workspace=<slug>`, the hint the console already reads; the academy still comes from the session.
- Desktop OSes cannot claim `https://` links for an app (only custom schemes), so a console link is
  opened in-app when it is followed inside the webview (the navigation guard turns it into a route
  instead of loading the remote site, which would have no IPC) or handed to the app as an argument.

Rust → page: event `desktop:navigate` (path) and `desktop:update-ready` (version). Page → Rust:
`desktop_ready` (drains links that arrived before the SPA was listening — a cold start) and
`install_update`. The page side is `../src/lib/desktop-shell.ts`.

The native shell adds the event `desktop:menu` (an item id) and the commands `desktop_menu_text`,
`desktop_set_attention`, `desktop_notify`, `desktop_allow_notifications`; the page side is
`../src/lib/desktop.ts`. The Tauri `tray-icon` feature is on for the tray.

## Capabilities (least privilege)

The main window is created in `setup` (`"create": false` in `tauri.conf.json`) so its navigations
pass the guard. Every app command is listed in `build.rs` (`AppManifest::commands`), which makes each
one an `allow-<command>` permission that a capability file must grant; a command that is not listed is
refused to every window. `capabilities/default.json` grants window `main` the event bridge plus our
own commands; **no plugin permission** (`dialog:`, `notification:`, `updater:` …) is granted to any
webview: plugins are driven from Rust. `capabilities/kiosk.json` grants the check-in station window only
its session token, its PIN and "close this window". A new window gets its **own** capability file naming
just what it uses; remote origins get none. Add a command in four places: the `#[tauri::command]`, the
`COMMANDS` list in `build.rs`, `generate_handler!` in `src/lib.rs`, and the capability file(s)
(`scripts/desktop-wiring.test.mjs` fails if one is missing).

## Commands beyond the shell (backlog 3D.4, 3D.7, 3D.8)

`src/commands.rs`, `src/keychain.rs`, `src/kiosk.rs`; the page side is `../src/lib/desktop/`.

| Command | What it does | Window |
| --- | --- | --- |
| `session_token_get` / `_set` / `_clear` | The session token in the OS keychain (service = app identifier, account `session-token`; ≤ 2048 bytes) | main, kiosk |
| `open_external` | Open an https link in the system browser (no credentials; http only for localhost in a debug build) | main |
| `save_file` | Native "Save as", then write exactly that file (base64 in, ≤ 50 MB, file name stripped of separators); `false` = cancelled | main |
| `print_page` | The native print dialog of the calling window | main |
| `open_kiosk_window` / `close_kiosk_window` | Open / close the full-screen check-in station (`/front-desk/kiosk`; any other navigation there is refused) | main / kiosk |
| `kiosk_pin_status` / `_set` / `_verify` / `_clear` | The station PIN: salted PBKDF2-HMAC-SHA256 hash and wrong-try counter in the keychain (account `kiosk-pin`); `verify` answers `{ ok, retryAfter }` | main, kiosk (not `_clear`) |

`telemetry.rs` starts Sentry for the Rust side only when `ACADEMORIX_DESKTOP_SENTRY_DSN` was baked in at
build time (release workflow, repository variable `DESKTOP_SENTRY_DSN`): no user, IP, server name, request
or breadcrumb; account names in paths are cut out.

Linux builds need `libdbus-1-dev` (the keychain talks to the Secret Service over D-Bus) and run on a
desktop with a Secret Service provider (GNOME Keyring, KWallet); without one the keychain commands fail
and the member can't stay signed in, so the `deb` depends on `libdbus-1-3`.

## Updater signing (human step — backlog 3D.11)

1. `pnpm tauri signer generate -w <key file>` once. The **private key and its password** go to
   Infisical `/ci` (names `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, for both
   `staging` and `prod`); never into the repo.
2. The **public key** (not secret) is the repository variable `ACADEMORIX_UPDATER_PUBKEY`; the release
   workflow compiles it in. Without it the app is built with no updater (local builds, CI smoke).
3. macOS notarisation (`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`,
   `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`) and Windows signing are further 3D.11 values in the
   same vault folder; the Tauri CLI reads them from the environment.

## Release (backlog 3D.12, [ADR-0022](../../../docs/adr/0022-desktop-release-pipeline.md))

`.github/workflows/desktop-release.yml` builds macOS (universal), Windows and Linux with `tauri-action`
and publishes to **GitHub Releases** (the release host; R2 / S3 are not allowed). The version is the
console's `apps/console/package.json` (changesets); `tauri.conf.json` points at it, CI stamps the
resolved value. The rules (`scripts/desktop-release.mjs`) are unit-tested.

| | production | staging |
| --- | --- | --- |
| Trigger | push tag `desktop-v<console version>` (commit on `main`), or dispatch `production` | dispatch `staging` (any branch) |
| Version | `x.y.z` | `x.y.z-<run number>` (numeric: the Windows MSI rejects other identifiers) |
| Release | `desktop-v<version>`, a pre-release until all OSes uploaded and `latest.json` verified, then **latest** | one rolling pre-release `desktop-staging`, recreated each run |
| App id / name | `app.academorix.console` | `…console.staging` (installs next to production) |
| API | `https://api.academorix.com` | `https://staging.api.academorix.com` |
| Updater endpoint | `releases/latest/download/latest.json` | `releases/download/desktop-staging/latest.json` (`tauri.staging.conf.json`) |

Release: bump the console version through changesets, merge to `main`, then
`git tag desktop-v<version> && git push origin desktop-v<version>` (or Run workflow → production).
The environment `desktop-production` should have required reviewers. A published version is immutable;
re-running one fails, bump the version. `tauri.release.conf.json` (updater artifacts) is passed by the
workflow only, so local `tauri build` needs no signing key.

**Rollback:** the updater only offers a *higher* version, so fix forward. To stop offering a bad
production release meanwhile: `gh release edit desktop-v<x> --prerelease` (`latest` falls back to the
previous release), then ship a fixed higher version.

## Manual checklist per release (macOS has no WKWebView driver, so this leg is by hand)

1. Fresh install opens the sign-in screen; "Sign in with your browser" opens the system browser; both
   screens show the same code; pressing Continue in the browser opens the app signed in.
2. Quit and relaunch: still signed in. Sign out, relaunch: the sign-in screen (the keychain entry is gone).
3. Reception → Open check-in station: a full-screen window; scan a printed badge → "<first name> is checked
   in"; set a PIN, press Lock, five wrong PINs → wait; the right PIN unlocks; Esc / Leave station closes it.
4. Export a CSV and an invoice: the native "Save as" appears; print an invoice, a badge, a pickup slip: the
   print dialog shows only that document.
5. Disconnect the network: the banner appears after about 10 s, Retry works, reconnecting refreshes the screen.
6. Menu shortcuts (⌘/Ctrl+K, ⌘/Ctrl+N), tray click restores the window, the approvals badge matches the inbox.
7. A newer build on the channel: "Restart to update" installs and relaunches.
8. Arabic: the layout mirrors in the app.

`tests/desktop` (`@academorix/desktop-e2e`) runs the automatable part (launch, sign-in screen, deep link
through the sign-in gate, the shell's ready call, axe in LTR and RTL) through `tauri-driver` + WebdriverIO
on the Windows and Linux legs of `desktop-release.yml`; run it locally with
`DESKTOP_APP_PATH=<built executable> pnpm --filter @academorix/desktop-e2e e2e`
(`cargo install tauri-driver --locked`; Linux also needs `webkit2gtk-driver`).

## On the device

Window geometry (`window-state`) and log files (scheme-only link logs, update status), plus two entries
in the OS keychain under the app identifier: the session token (`session-token`) and the check-in
station's PIN record (`kiosk-pin`: salt, hash, wrong-try counter). Nothing else is written: no API
response, no name, no copy of an exported file. See the PII table in the root `AGENTS.md` and
[ADR-0023](../../../docs/adr/0023-desktop-app-sign-in-station-and-device-data.md).
