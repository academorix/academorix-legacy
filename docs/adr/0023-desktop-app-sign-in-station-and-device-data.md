# 0023 — The desktop app: browser sign-in, check-in station, files and printing, connectivity, telemetry, data on the device

- Status: Accepted (target OSes, stores and signing material are the owner's: REMAINING-TASKS 3D.1, 3D.11)
- Date: 2026-10-16
- Deciders: REMAINING-TASKS 3.13 / 3D.4, 3D.7–3D.10, 3D.13–3D.15
- Refines: [0021](0021-desktop-app-scope.md) (what the shell adds), [0022](0022-desktop-release-pipeline.md)
  (the release pipeline), [0009](0009-native-social-sign-in-and-app-auth-links.md) (one-time code over a
  deep link), [0017](0017-error-tracking-web.md) / [0008](0008-sentry-mobile-errors.md) (no personal data
  in error reports), `AGENTS.md` PII table and rules 4, 6, 10
- Spec: `docs/specs/059-desktop-app/` (R3–R5, R7, R8)

## Context

ADR 0021 fixed what the desktop shell may add, and 3D.3 / 3D.5 / 3D.6 / 3D.12 built the window, links,
updater, per-channel config, menu, tray, notifications and the release pipeline. What remained was the
part that touches people: how a member signs in inside a webview, what a shared front-desk computer may do
unattended, how files and paper leave the app, what the app does without a network, what it reports when
it breaks, and which data it leaves on the disk.

## Decision

1. **Sign-in: the system browser, then a bearer token in the keychain.** A webview is the wrong place to
   sign in (WebAuthn differs per engine: WKWebView, WebView2, WebKitGTK; Google / Apple / UAE PASS / SSO
   need a real https origin and the member's own password manager). The app makes a PKCE verifier,
   challenge and state and opens `https://<console>/desktop/sign-in?challenge=…&state=…` in the system
   browser (`open_external`: https only, no credentials). The member signs in as on the web; that page
   shows a **confirmation code** (derived from the challenge, also shown in the app) and, only on a press,
   calls `POST /identity/desktop/handoff`, which stores a one-time code (SHA-256 only, 2 minutes, bound to
   the challenge) and opens `academorix://auth/callback?code=…&state=…`. The shell turns that link into the
   route `/auth/callback`; the page checks `state` against the attempt it started, then calls
   `POST /identity/desktop/handoff/exchange { code, verifier }` and receives a session of its own (it
   copies the browser session's active academy and second factor, nothing more). The token lives in the OS
   keychain (Rust `keyring`, service = app identifier so staging and production stay apart), is sent as the
   bearer (swapped for a short-lived JWT per batch, like the phone app) and is deleted on sign-out.
   - *Why the confirmation code:* PKCE alone stops an app that merely intercepts the link, not a link
     someone else crafted (their challenge, your session). Comparing two codes the member sees on both
     screens stops that.
   - Support access, JWTs and API keys cannot hand off; the exchange deletes the code before checking
     anything (one guess per code); issuing is limited to 10 per member per 10 minutes.
2. **The check-in station is a window with its own, smaller capability.** `open_kiosk_window` opens a
   full-screen second window on `/front-desk/kiosk` (Rust refuses any other navigation there). Its
   capability file grants only the session-token commands, the PIN commands and "close this window": no
   files, no printing, no external links, no notifications, no updater. A HID barcode / QR scanner types a
   burst of keys ending in Enter; `createScanReader` tells that from a person typing, and the code is
   resolved by the server (`useResolveRecord`) and checked in with the member's own `reception.checkin`
   permission. The screen shows a first name only and clears after five seconds. After two idle minutes it
   locks behind a PIN (4–8 digits, per computer, D-5): the **shell** keeps a salted PBKDF2-HMAC-SHA256 hash
   and the wrong-try counter in the keychain, compares in constant time and answers "ok" or "wait N
   seconds" (five tries, then 30 s doubling to 5 min, surviving a relaunch). A forgotten PIN is cured by
   signing out, which deletes it. In a browser there is no shell and so no lock.
3. **Files and paper go through one door each.** Every export calls `saveFile`: the web keeps its
   `<a download>`; the desktop opens the native "Save as" and Rust writes exactly the one file the member
   chose (50 MB cap, file name stripped of separators). `printPage` / `printDocument` call the native
   print dialog (which offers "Save as PDF"); receipts, invoices, badges and pickup slips print from
   `.print-doc` layouts with their own `@page` size. No filesystem plugin permission is granted to a page.
4. **Offline is tolerance, not a mode.** A banner "Can't reach Academorix" appears after the API origin has
   been unreachable for 10 s, retries with back-off (5 s → 60 s) and clears itself, then refetches what is
   on screen. Nothing is queued, persisted or replayed; React Query keeps its data in memory only and
   medical / safeguarding answers keep `gcTime: 0`. The station shows the banner too.
5. **Errors and analytics carry no personal data.** The webview reports through the console's Sentry
   (tagged `platform: desktop`). The Rust side starts Sentry only when `ACADEMORIX_DESKTOP_SENTRY_DSN` was
   baked in at build time, with no user, IP, server name, request or breadcrumb and home-directory names
   cut out of messages. PostHog events carry `platform: desktop` and only after consent (the console's
   banner, unchanged).
6. **On the device.** Only: the keychain token, the keychain PIN record, window state (the plugin's file)
   and the shell's log files. No API response, name or token is written anywhere else (PII table row in
   `AGENTS.md`).
7. **Distribution.** The release workflow (ADR 0022) also publishes `downloads.json` to the same GitHub
   Release: every installer with its SHA-256 (and a detached GPG signature for Linux files when the key
   exists). The landing's `/download` reads it and lists the installers with checksums; with no
   release yet it says so. Store listings are not built (decision 3D.1).
8. **Tests.** Node unit tests for the pure rules (PKCE, callback parsing, scanner reader, arrival lookup,
   reachability back-off, command / capability coherence), `cargo test` for the PIN lockout, link and file
   name rules, identity service tests for the handoff, and a `tauri-driver` + WebdriverIO smoke
   (`tests/desktop`) on the Windows and Linux legs of the release build; macOS has no WKWebView driver.

## Consequences

- The desktop app can sign in only where the web console is reachable: the system browser is its front door.
- A desktop session shows in the member's session list, can be revoked there, and raises the usual
  "new sign-in" alert.
- The station's lock is a deterrent for a shared counter, not a security boundary against someone with
  the machine: the signed-in session is the real boundary, and signing out removes both.

## Open decisions (owner)

- Target OSes beyond the three built, direct download vs Mac App Store / Microsoft Store (3D.1).
- Signing material and the updater key pair (3D.11): `apps/console/src-tauri/README.md`.

## Revival trigger

Tauri ships a first-party macOS WKWebView driver (add the macOS smoke leg), or Better Auth ships a
supported native OAuth / passkey client for desktop (revisit the browser handoff).
