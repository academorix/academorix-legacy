# Spec 059 — Tasks

These map one-to-one onto `REMAINING-TASKS.md` rows 3D.3 to 3D.15 (3D.1 decisions: [decisions.md](decisions.md);
3D.2 is this spec, ADR-0021 and the `cap-desktop` member). Requirement ids refer to
[requirements.md](requirements.md). Owner: Claude unless stated.

| Row | Task | Requirements | Notes |
| --- | --- | --- | --- |
| 3D.3 | One builder in `lib.rs`; wire single-instance, window-state, deep-link, updater; add `log` + `tauri-plugin-log`; capabilities per window; `main.rs` calls `run()` | R2, R9.3 | `parseConsoleLink` + test; `check-platform` `tauri` rule; D-9 |
| 3D.4 | `tokenStore` (keyring commands), bearer client, system-browser sign-in + `academorix://auth/callback`; identity trusted origins | R3 | one-time code exchange (ADR-0009); identity test |
| 3D.5 | `scripts/desktop-config.mjs`: CSP, hosts, updater endpoint, identifier per channel from env | R9.1–2 | `buildCsp` test; hosts feed 3.14 workspace hosts |
| 3D.6 | App menu with i18n labels, shortcuts, badge, notifications, `useDesktopSignals`, `notificationText` | R6 | no child names; toggle = existing notification preference |
| 3D.7 | `kiosk` + `schedule` windows (`kiosk.rs`), `/front-desk/kiosk` under `KioskGate`, idle lock, PIN lock in the webview (ADR-0024), scan-burst detector, scan routing | R4 | D-5, D-6; Rust navigation allow-list test (`cargo test`, CI) |
| 3D.8 | `files.saveAs`, print routes and `@page` layouts, scoped fs | R5 | D-7; web fallback unchanged |
| 3D.9 | `useReachability`, banner, back-off retry; no persister | R7 | shared with web |
| 3D.10 | Sentry (webview + Rust), PostHog `platform: desktop` | R8 | DSN from build env |
| 3D.11 | Signing certificates, notarisation, updater key pair | R9.4 | **Human**: certificates, keys and passwords into Infisical `/ci` |
| 3D.12 | GitHub Actions matrix, `latest.json`, channels, version tie | R9.4 | custom pipeline under `cap-desktop` |
| 3D.13 | `/download` desktop links + checksums | — | **Human** for store listings if D-2 says so |
| 3D.14 | `tauri-driver` + WebdriverIO smoke per OS; a11y + RTL | R10.2 | CI only |
| 3D.15 | `src-tauri/README.md` (dev, build, sign, release, rollback); AGENTS.md PII table row | PII summary | row text from requirements.md |

## Rules for every task

- No business rule in Rust; no `@tauri-apps/*` import outside `apps/console/src/lib/desktop/`.
- Every string through `@academorix/i18n` (en, ar, ru); RTL checked.
- No secret value in the repo; names only (`secret("…")` / Infisical paths).
- A feature that works in a browser stays working in a browser.

## Status of the build (updated with 3.13)

| Row | State |
| --- | --- |
| 3D.3, 3D.5, 3D.6, 3D.12 | built (ADR-0021, ADR-0022) |
| 3D.4 sign-in + keychain, 3D.7 station, 3D.8 files + print, 3D.9 banner, 3D.10 errors, 3D.13 download list, 3D.14 smoke, 3D.15 docs | built (ADR-0023, ADR-0024, ADR-0025); see "As built" in design.md |
| 3D.1 decisions, 3D.11 signing material, store listings | human (owner / certificates) |
