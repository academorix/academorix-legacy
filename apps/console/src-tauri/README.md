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

## Capabilities (least privilege)

The main window is created in `setup` (`"create": false` in `tauri.conf.json`) so its navigations
pass the guard. `capabilities/default.json` grants window `main` only `core:event:allow-listen` /
`allow-unlisten`; plugins are driven from Rust and are not granted to any webview. A new window gets
its **own** capability file naming just what it uses; remote origins get none. Add a new app command
to `generate_handler!` in `src/lib.rs`.

## Updater signing (human step — backlog 3D.11)

1. `pnpm tauri signer generate -w <key file>` once. The **private key and its password** go to
   Infisical `/ci` (prod); never into the repo.
2. The **public key** (not secret) is the build variable `ACADEMORIX_UPDATER_PUBKEY` for the release
   job. Without it the app is built with no updater (local builds, CI smoke).
3. The release pipeline (3D.12) publishes `latest.json` and signed bundles to GitHub Releases.

## On the device

Window geometry (`window-state`) and log files (scheme-only link logs, update status). No session,
no personal data; see the PII table in the root `AGENTS.md`.
