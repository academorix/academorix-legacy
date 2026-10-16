# 0025 — The desktop app: connectivity banner, Rust-side telemetry, installer list and smoke test

- Status: Accepted (target OSes, stores and signing material are the owner's: REMAINING-TASKS 3D.1, 3D.11)
- Date: 2026-10-16
- Deciders: REMAINING-TASKS 3.13 / 3D.9, 3D.10, 3D.13–3D.15
- Refines: [0021](0021-desktop-app-scope.md), [0022](0022-desktop-release-pipeline.md),
  [0017](0017-error-tracking-web.md) / [0008](0008-sentry-mobile-errors.md) (no personal data in error
  reports), `AGENTS.md` PII table
- Spec: `docs/specs/059-desktop-app/` (R7, R8)

## Context

Sign-in ([0023](0023-desktop-sign-in.md)), the check-in station ([0024](0024-kiosk-pin-lock-in-the-webview.md)),
files and printing, the window, links, updater and release pipeline exist. What remained: what the app does
without a network, what it reports when it breaks, how people find and verify an installer, and how the
automatable part of the app is smoke-tested.

## Decision

1. **Offline is tolerance, not a mode.** A banner "Can't reach Academorix" appears after the API origin has
   been unreachable for 10 s, retries with back-off (5 s → 60 s) and clears itself, then refetches what is
   on screen. The probe is a credential-less `no-cors` HEAD to the API origin: any HTTP answer, even a 404,
   means reachable; it does not trust `navigator.onLine` (a captive portal reads "online"). Nothing is
   queued, persisted or replayed; React Query keeps its data in memory only and medical / safeguarding
   answers keep `gcTime: 0`. Both windows show the banner, so the check-in station says so before a desk
   keeps scanning. It lives only in the desktop build (`VITE_TARGET=desktop`, a build-time literal), which
   also drops the PWA service worker.
2. **Rust-side errors carry no personal data.** The webview reports through the console's Sentry. The Rust
   side starts Sentry only when `ACADEMORIX_DESKTOP_SENTRY_DSN` was baked in at build time (release
   workflow, repository variable `DESKTOP_SENTRY_DSN`; the DSN is public configuration): no user, IP,
   server name, request, breadcrumb or extra; home-directory names are cut out of messages.
3. **Installer list.** The release workflow also publishes `downloads.json` to the same GitHub Release:
   every installer with its SHA-256 (and a detached GPG signature for Linux files when the key exists),
   before a production release is promoted to latest. The landing's `/download` reads it and lists the
   installers with checksums; with no release yet it says so. Store listings are not built (decision 3D.1).
4. **Hardened runtime on macOS.** `entitlements.plist` grants only outbound network; save goes through the
   OS dialog and the keychain needs no entitlement for the app's own items. The Linux `deb` depends on
   `libdbus-1-3` (the keychain talks to the Secret Service).
5. **Smoke test.** `tests/desktop` (`@academorix/desktop-e2e`) drives the built app with `tauri-driver` +
   WebdriverIO on the Windows and Linux legs of the release build: launch to the browser sign-in screen, a
   deep link through the sign-in gate, the shell's ready call and axe in LTR and RTL. macOS has no WKWebView
   driver; its leg is the manual checklist in `apps/console/src-tauri/README.md`.

## Consequences

- The banner is a hint, not a guarantee: a reachable origin with a failing endpoint still shows errors in
  the screens, as on the web.
- The app writes to disk only: the keychain entries, window state and log files (PII table in `AGENTS.md`).

## Open decisions (owner)

- Target OSes beyond the three built, direct download vs Mac App Store / Microsoft Store (3D.1).
- Signing material and the updater key pair (3D.11): `apps/console/src-tauri/README.md`.

## Revival trigger

Tauri ships a first-party macOS WKWebView driver (add the macOS smoke leg).
