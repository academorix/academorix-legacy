# 059 — Desktop app (Tauri 2)

Decision record: `docs/adr/0021-desktop-app-tauri.md`. This spec is the checklist the build is held to.

## What the desktop app is

The academy console in a Tauri 2 shell (`apps/console/src-tauri`), one codebase (`VITE_TARGET=desktop`). It exists for the
front desk and for staff who live in the console all day; it adds what a browser can't do safely, and nothing else.

## Requirements

| # | Requirement | Where |
|---|---|---|
| 1 | One instance: a second launch, or a link, focuses the running window | `lib.rs` (single-instance + `deep-link` feature) |
| 2 | Window size and position are remembered | `tauri-plugin-window-state` |
| 3 | `academorix://auth/callback`, `academorix://open?path=…`, console https links open in the app; only in-app paths, never the sign-in pages | `lib/desktop/deep-link.ts`, `components/desktop/desktop-bridge.tsx` |
| 4 | Signing in uses the system browser; the app keeps a bearer token in the OS keychain; sign-out deletes it | ADR 0021 §3, `keychain.rs`, `services/platform/identity/desktop-handoff.ts` |
| 5 | A handoff is bound to the app's PKCE challenge, confirmed by a code shown on both screens, single-use, 2 minutes | `desktop-handoff.ts`, `lib/desktop/pkce.ts` |
| 6 | CSP and API origins come from the build environment; staging and production are separate apps | `scripts/desktop-config.mjs` |
| 7 | Native menu with shortcuts (palette, new athlete, search, approvals, preferences, print, check-in station) | `menu.rs`, `lib/desktop/menu-actions.ts` |
| 8 | Tray + dock / launcher badge with approvals waiting; a notification when the number rises and the window isn't focused; counts only | `commands.rs`, `lib/desktop/notifications.ts` |
| 9 | Check-in station: full-screen second window, HID scanner, PIN auto-lock, first names only | `components/desktop/kiosk-view.tsx`, `lib/desktop/kiosk-model.ts` |
| 10 | Every export saves through a native dialog; receipts, invoices, badges and pickup slips print | `lib/desktop/save-file.ts`, `print.ts`, `components/platform/print-*.tsx` |
| 11 | "Can't reach Academorix" banner with retry; loaded screens stay readable; nothing new on disk | `DesktopBridge` → `ConnectionBanner` |
| 12 | Errors without personal data (webview + Rust); analytics `platform: desktop` after consent | `telemetry.rs`, `lib/error-reporting.ts`, `lib/analytics.tsx` |
| 13 | Signed, notarised, auto-updating releases on GitHub Releases, two channels; version = console's | `.github/workflows/desktop.yml` |
| 14 | `/download` lists the installers with SHA-256 | `apps/web/lib/marketing/desktop-downloads.ts` |
| 15 | Smoke tests in the real webview on Windows and Linux | `tests/desktop` |

## Acceptance (manual, once per release, per OS)

1. Fresh install opens the sign-in screen; "Sign in with your browser" opens the system browser; both screens show the same code;
   pressing Continue in the browser opens the app signed in.
2. Quit, relaunch: still signed in. Sign out: relaunch shows the sign-in screen (the keychain entry is gone).
3. Reception → Open check-in station opens a full-screen window; scan a printed badge → "<first name> is checked in";
   set a PIN, press Lock, wrong PIN five times → wait; right PIN → unlocks.
4. Export a CSV, an invoice, a board: the native "Save as" appears; print an invoice, a badge, a pickup slip: the print
   dialog shows only that document.
5. Disconnect the network: the banner appears, retry works, reconnecting refreshes the screen.
6. Menu shortcuts: ⌘/Ctrl+K, ⌘/Ctrl+N, ⌘/Ctrl+Shift+A. Tray click restores the window. Approvals badge matches the inbox.
7. A newer build on the channel: "Restart to update" installs and relaunches.
8. Arabic: layout mirrors in the app, the menu stays in the OS language.

## Out of scope

Store distribution (Mac App Store, Microsoft Store), arm64 Windows and per-tenant builds: owner decisions (REMAINING-TASKS 3D.1).
