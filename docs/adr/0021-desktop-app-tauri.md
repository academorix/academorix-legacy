# 0021 — The desktop app: the console in a Tauri 2 shell

- Status: Accepted (the target-OS and store decisions in "Open decisions" are the owner's: REMAINING-TASKS 3D.1)
- Date: 2026-10-16
- Deciders: REMAINING-TASKS 3.13 / 3D (the owner asked for a full-fledged desktop app)
- Refines: ADR 0017 (error tracking, same no-personal-data rules), ADR 0009 (system-browser and
  deep-link sign-in), `AGENTS.md` PII table and rules 4, 6, 10

## Context

`apps/console/src-tauri` was a bare window that loaded the console build: no plugin was wired, there was no CI
build, no signing and no update channel. The front desk is where a desktop app earns its place: a
computer that stays on, a USB barcode scanner, a receipt printer, files to save, a lock when nobody is
standing there. Everything else the console does, the web already does.

## Decision

1. **One codebase.** The desktop app is the same Vite console built with `VITE_TARGET=desktop`
   (`pnpm build:desktop`). `IS_DESKTOP_BUILD` (`src/lib/desktop/runtime.ts`) is a literal in that build, so
   the web bundle drops every desktop branch and never ships `@tauri-apps/api`. The web console is the source
   of truth for every screen; the shell adds only what a webview cannot do safely itself.
2. **What the app adds** (and what stays web-only):
   - the OS keychain for the session, native "Save as" for every export, the native print dialog for
     receipts, invoices, badges and pickup slips;
   - the front-desk check-in station: a second, full-screen window that checks athletes in from a HID
     barcode / QR scanner and locks behind a PIN;
   - a native menu with shortcuts, a tray icon, a dock / launcher badge with the number of approvals waiting, and
     native notifications that carry a count, never a name;
   - single instance, window-state, `academorix://` links, and updates (Tauri updater, signed);
   - a "can't reach Academorix" banner with retry; already-loaded screens stay readable.
   Web-only: sign-up, billing checkout, the operator console, the assistant's file uploads beyond the existing
   dropzone, Intercom chat (its script is outside the CSP), and anything that needs a service worker.
3. **Auth: the system browser, then a bearer token in the keychain.** A webview is the wrong place to sign in
   (WebAuthn differs per engine: WKWebView, WebView2, WebKitGTK; Google / Apple / UAE PASS / SSO need a real https
   origin). The app generates a PKCE verifier + challenge + state and opens
   `https://<console>/desktop/sign-in?challenge=…&state=…` in the system browser. The member signs in as on the web; that
   page shows a **confirmation code** (derived from the challenge, also shown in the app), and on a press calls
   `POST /identity/desktop/handoff`, which stores a one-time code (SHA-256 only, 2 minutes, bound to the challenge) and
   returns it; the page opens `academorix://auth/callback?code=…&state=…`. The app checks `state`, then
   `POST /identity/desktop/handoff/exchange { code, verifier }` and receives a session of its own (copying the browser
   session's active academy and second factor, nothing more). The token lives in the OS keychain (Rust `keyring`),
   is sent as the bearer (swapped for a short-lived JWT per batch, like the phone app), and is deleted on sign-out.
   - *Why the confirmation code:* PKCE alone stops an app that merely intercepts the deep link, but not a link crafted by
     someone else (their challenge, your session). Comparing two codes the member can see on both screens stops that.
   - Support access (Impersonation Sessions), JWTs and API keys cannot hand off; the exchange deletes the code
     before checking anything (one guess per code); issuing is limited to 10 per member per 10 minutes, exchanging to
     30 per network per minute.
4. **Least privilege.** Every command the webview may call is listed in `build.rs` and granted per window in
   `capabilities/`. The check-in station window holds its session commands and a way to close itself, nothing else.
   `withGlobalTauri` is off. External links open in the system browser through `open_external` (https only, no
   credentials). `save_file` writes exactly the one file the member picked in the native dialog.
5. **CSP and origins from the build environment.** `scripts/desktop-config.mjs` writes the per-build merge config (CSP with
   the API origin and its socket, the Sentry / PostHog hosts, the channel's name and identifier, the version) from
   `VITE_*` variables; nothing about an origin is in `tauri.conf.json`. Staging is its own app (own identifier), so both
   install side by side.
6. **Nothing personal on disk beyond what the web caches.** The shell adds only: the keychain token and the kiosk
   PIN hash (salted PBKDF2, `localStorage`, cleared on sign-out). React Query keeps its data in memory (no persistence);
   medical and safeguarding answers are never cached (`gcTime: 0`, unchanged). Notifications carry counts only.
7. **Errors and analytics.** The webview reports through the existing console Sentry (tagged `platform: desktop`); the
   Rust side initialises Sentry only when `ACADEMORIX_DESKTOP_SENTRY_DSN` was baked in at build time, with no user, IP,
   server name, request or breadcrumb and home-directory names removed from messages. PostHog events carry
   `platform: desktop` and only after consent (the console's consent banner, unchanged).
8. **Release.** `.github/workflows/desktop.yml` (manual, `staging` | `production`; production behind the
   `desktop-production` environment) builds macOS universal, Windows x64 and Linux x64 with `tauri-action`, signs what it
   has keys for, and publishes to one rolling GitHub Release per channel (`desktop-<channel>`): the installers,
   `latest.json` (the updater manifest) and `downloads.json` (SHA-256 of every file, read by the landing's `/download`).
   GitHub Releases, not R2 / S3. The app's version is the console's (`apps/console/package.json`, changesets).
   Updates are verified against a public key baked in at build time; a build without it has no updater (the commands
   answer "updates aren't set up").
9. **Tests.** Node unit tests for the pure rules (PKCE, deep links, scanner reader, PIN, lockout, notification rule, config
   generator, command / capability consistency), identity service tests for the handoff, and a `tauri-driver` +
   WebdriverIO smoke (`tests/desktop`: launch, sign-in screen, deep link through the gate, update check, axe in LTR and RTL)
   on the Windows and Linux legs. macOS has no WKWebView driver.

## Consequences

- Rust crates and a Rust toolchain join the build for the desktop job only; the web CI is unchanged.
- The desktop app can only sign in where the web console is reachable (the system browser is the front door).
- A member loses nothing by signing in on the desktop: its session shows in their session list, can be revoked there, and
  raises the usual "new sign-in" alert (the user agent starts `Academorix/desktop`).

## Open decisions (owner)

- Target OSes beyond the three built here (Windows arm64, Linux deb vs AppImage only), and direct download vs Mac App Store /
  Microsoft Store (REMAINING-TASKS 3D.1). The workflow builds direct downloads; a store listing needs its own signing and review.
- One app for all academies (the workspace switch, as built) vs per-tenant builds: built as one app.
- Signing material (Apple Developer ID, Windows signing, GPG, the updater key pair): REMAINING-TASKS 3D.11; the runbook is in
  `apps/console/src-tauri/README.md`.

## Revival trigger

Tauri ships a first-party macOS WKWebView driver (then add the macOS smoke leg), or Better Auth ships a supported native
OAuth / passkey client for desktop (then revisit the browser handoff).
