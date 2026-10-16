# Academorix Console — desktop shell (Tauri 2)

`src/lib.rs` wires the plugins; the SPA in `../src` is unchanged and runs the same in a browser.

## Plugins

| Plugin | What it does here |
| --- | --- |
| `single-instance` (first plugin, `deep-link` feature) | A second launch focuses the running window; an `academorix://` argument of that launch reaches the running instance's deep-link handler. |
| `window-state` | Saves and restores position, size, maximised / fullscreen per window label. |
| `deep-link` | `academorix://…` opens in the app (scheme registered by the installer; development runs and AppImages register it at start). |
| `updater` | Checks GitHub Releases (`…/releases/latest/download/latest.json`) 20 s after launch and every 6 h; the page offers "Restart to update". **Registered only when the build has `ACADEMORIX_UPDATER_PUBKEY`** (see below). |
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

## Windows: the check-in station and the schedule (backlog 3D.7)

`src/kiosk.rs` opens two more windows on the same SPA, by label (asking for one that is open only
focuses it). Commands, all called from the page (`../src/lib/desktop.ts`):

| Command | What it does |
| --- | --- |
| `open_kiosk` | Window `kiosk` on `/front-desk/kiosk`: fullscreen, undecorated. It may navigate only to its own page and the sign-in screens (`on_navigation`; unit-tested in `kiosk.rs`). |
| `open_schedule_window` | Window `schedule` on `/schedule/calendar`, beside the front desk; closing the station leaves it open. |
| `set_kiosk_locked` | The station page reports its lock state; while locked the window refuses to close (Alt+F4, Ctrl+W). Quitting the whole app (Cmd+Q) is not intercepted. |
| `exit_kiosk` | The page closes the station once it is unlocked. |

The PIN, the idle timeout and the scanner logic live in the page (ADR-0023, `../src/lib/kiosk-lock.ts`,
`scanner.ts`); Rust never sees a PIN. `desktop_ready` answers only the `main` window, so the extra
windows don't take the links waiting for it. In a browser the same station is a page with a
Fullscreen button.

Scanner setup (front desk, once per scanner): a USB or Bluetooth HID scanner in keyboard mode, set to
end each code with Enter (or Tab) and with no prefix or suffix characters.

## Capabilities (least privilege)

The main window is created in `setup` (`"create": false` in `tauri.conf.json`) so its navigations
pass the guard. `capabilities/default.json` grants window `main` only `core:event:allow-listen` /
`allow-unlisten`; plugins are driven from Rust and are not granted to any webview. A new window gets
its **own** capability file naming just what it uses; remote origins get none. `capabilities/kiosk.json`
covers `kiosk` and `schedule`: event listen / unlisten only. Add a new app command
to `generate_handler!` in `src/lib.rs`.

## Updater signing (human step — backlog 3D.11)

1. `pnpm tauri signer generate -w <key file>` once. The **private key and its password** go to
   Infisical `/ci` (prod); never into the repo.
2. The **public key** (not secret) is the build variable `ACADEMORIX_UPDATER_PUBKEY` for the release
   job. Without it the app is built with no updater (local builds, CI smoke).
3. The release pipeline (3D.12) publishes `latest.json` and signed bundles to GitHub Releases.

## On the device

Window geometry (`window-state`, per window label) and log files (scheme-only link logs, update
status). The check-in station's lock verifier (a salted PIN hash, the idle timeout and a miss counter)
sits in the webview's storage for that member and academy; no session, no personal data. See the PII
table in the root `AGENTS.md`.
