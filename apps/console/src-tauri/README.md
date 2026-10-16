# Academorix Console — desktop shell (Tauri 2)

`src/lib.rs` wires the plugins; `src/shell.rs` owns links and the updater, `src/native.rs` the menu, tray, badge and notifications (see the console README, "Native shell"), `src/files.rs` the save and print dialogs (README, "Files and printing"); the SPA in `../src` is unchanged and runs the same in a browser.

## Plugins

| Plugin | What it does here |
| --- | --- |
| `single-instance` (first plugin, `deep-link` feature) | A second launch focuses the running window; an `academorix://` argument of that launch reaches the running instance's deep-link handler. |
| `window-state` | Saves and restores position, size, maximised / fullscreen per window label. |
| `deep-link` | `academorix://…` opens in the app (scheme registered by the installer; development runs and AppImages register it at start). |
| `updater` | Checks GitHub Releases (`…/releases/latest/download/latest.json`) 20 s after launch and every 6 h; the page offers "Restart to update". **Registered only when the build has `ACADEMORIX_UPDATER_PUBKEY`** (see below). |
| `notification` | Native OS notifications, driven from Rust only (`native::desktop_notify`, `desktop_allow_notifications`); the page holds no permission for it. |
| `dialog` | The OS save dialog for exports, driven from Rust only (`files::desktop_save_file`); the page holds no permission for it. `tauri-plugin-fs` is **not** used: the single write goes to the path the dialog returned. |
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

## Windows: the check-in station and the schedule (backlog 3D.7)

`src/kiosk.rs` opens two more windows on the same SPA, by label (asking for one that is open only
focuses it). Commands, all called from the page (`../src/lib/desktop.ts`):

| Command | What it does |
| --- | --- |
| `open_kiosk` | Window `kiosk` on `/front-desk/kiosk`: fullscreen, undecorated. It may navigate only to its own page and the sign-in screens (`on_navigation`; unit-tested in `kiosk.rs`). |
| `open_schedule_window` | Window `schedule` on `/schedule/calendar`, beside the front desk; closing the station leaves it open. |
| `set_kiosk_locked` | The station page reports its lock state; while locked the window refuses to close (Alt+F4, Ctrl+W). Quitting the whole app (Cmd+Q) is not intercepted. |
| `exit_kiosk` | The page closes the station once it is unlocked. |

The PIN, the idle timeout and the scanner logic live in the page (ADR-0024, `../src/lib/kiosk-lock.ts`,
`scanner.ts`); Rust never sees a PIN. `desktop_ready` answers only the `main` window, so the extra
windows don't take the links waiting for it. In a browser the same station is a page with a
Fullscreen button.

Scanner setup (front desk, once per scanner): a USB or Bluetooth HID scanner in keyboard mode, set to
end each code with Enter (or Tab) and with no prefix or suffix characters.

## Files and printing (3D.8)

`src/files.rs`, page side `../src/lib/desktop.ts` (`saveFileNative`, `printPage`) and
`../src/lib/save-file.ts`:

- `desktop_save_file` — raw request body = the file's bytes, header `x-filename` = the suggested name
  (percent-encoded). Opens the save dialog (extension filter), writes to the chosen path only, answers
  `true` (written) / `false` (cancelled). The name is reduced to a base name; files over 64 MB are refused.
- `desktop_print` — the OS print dialog for the main window (macOS: the webview's native print;
  Windows / Linux: `window.print()` in the webview). The document is mounted by the page first.

No capability is added: the webview calls both through app commands, so a webview (or a script in it)
can never choose a path or reach the dialog / fs plugin directly.

## Capabilities (least privilege)

The main window is created in `setup` (`"create": false` in `tauri.conf.json`) so its navigations
pass the guard. `capabilities/default.json` grants window `main` only `core:event:allow-listen` /
`allow-unlisten`; plugins are driven from Rust and are not granted to any webview. A new window gets
its **own** capability file naming just what it uses; remote origins get none. `capabilities/kiosk.json`
covers `kiosk` and `schedule`: event listen / unlisten only. Add a new app command
to `generate_handler!` in `src/lib.rs`.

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

## On the device

Window geometry (`window-state`, per window label) and log files (scheme-only link logs, update
status). The check-in station's lock verifier (a salted PIN hash, the idle timeout and a miss counter)
sits in the webview's storage for that member and academy; no session, no personal data. See the PII
table in the root `AGENTS.md`.
