# Spec 059 — Desktop app (Tauri 2): requirements

Status: draft for owner review. Decision record: [ADR-0021](../../adr/0021-desktop-app-scope.md).
Open owner questions: [decisions.md](decisions.md). Build tasks: [tasks.md](tasks.md) and
`REMAINING-TASKS.md` §3D.

## Intake

**Problem.** `apps/console/src-tauri` is a bare shell: one window, `core:default` only, plugin crates
listed but not wired (`lib.rs` registers none; `main.rs` holds a second, duplicate builder with a
deep-link handler that only prints). Without a scope each native feature is argued from scratch, and
the shell risks growing into a second product.

**Who needs it.** Front-desk staff on a shared counter PC (check-in, pickup release, receipts), and
owners / admins who keep the console open all day and want native notifications, a badge and file
dialogs. Nobody needs it to do work the browser already does.

**Risk class:** high. The window shows children's personal data on a shared machine, holds a session
token, can print, and can run unattended in a public place (kiosk).

**Lifecycle path:** spec + ADR now (3D.2); the build is split into rows 3D.3 to 3D.15.

## Discovery (what exists today)

- The console is a Vite SPA, installable as a PWA. Workbox caches the **app shell only**
  (`vite.config.ts`, `NetworkFirst` for navigation); API responses are never cached. Medical and
  safeguarding hooks use `gcTime: 0` (`@academorix/api/react`).
- Reception lives at `/front-desk` (`reception-view.tsx`): arrivals board, `useDeskCheckIn`,
  `useDeskVerifyPickup` (pickup code, person or description), walk-in lookup. Approvals inbox:
  `useApprovals` at `/front-desk/approvals`. Notifications inbox: `useNotifications`.
- Printing is the browser's `window.print()` with `print:` styles (reports kit). Exports are a Blob
  and an `<a download>` (CSV in `components/dashboard/crud/csv.ts`).
- A command palette exists (`platform/command-center`); there is no app menu.
- `tauri.conf.json` declares `updater`, `deep-link` (schemes `academorix`, `amx-console`) and
  `window-state`, a hard-coded CSP with two API origins, an empty updater `pubkey`, and a releases URL
  on `releases.academorix.app` that nothing serves yet.
- `policy.yaml` already lets `cap-desktop` replace the pipeline (`pipelines.custom_replaces_allowed_for`).

## Glossary

- **Shell**: the Tauri process that hosts the console build in a webview.
- **Bridge**: a Rust command or plugin call the webview invokes. It carries no business logic.
- **Kiosk**: a second, fullscreen window locked to the check-in station, behind a PIN.
- **HID scanner**: a USB / Bluetooth barcode or QR reader that types its payload as keystrokes and
  ends with Enter (keyboard wedge). It is not a camera and needs no driver.
- **Reachable**: the console can complete a request to the API origin.

## Requirements

### R1 — Scope: the shell adds only what a browser can't

1. The shell hosts the unmodified console build. A feature that works in a browser ships in the
   browser first and is never made desktop-only.
2. The only native additions are the ones in R2–R9. Any other native feature needs a new ADR.
3. The public landing, `/download`, the parent / athlete experiences (the mobile app) and every
   console screen stay web-only; the shell adds no route and no screen of its own except the
   connectivity page (R7) and the kiosk lock screen (R4).
4. `isDesktop()` (the single detection helper) gates UI that exists only to call the bridge (print
   button, notification toggle, kiosk entry). No business rule branches on it.

### R2 — Window, instance and links (3D.3)

1. One running instance per OS user. Opening a second instance, or an `academorix://` link, focuses
   the running window (restoring it if minimised).
2. Position, size and maximised state are restored per window label.
3. `academorix://<console-host>/<path>` and https links to a console host open **in the app** and
   navigate the router to that path. The host must be one of the build's console hosts (R9); any
   other host, and any scheme other than `academorix`, is ignored. The `amx-console` scheme is
   dropped (one scheme, no alias to maintain) unless an owner decision says otherwise.
4. The updater checks on launch and every 6 hours, shows "Update ready — restart", never restarts
   mid-form, and refuses an artifact whose signature does not verify against the embedded public key.

### R3 — Sign-in and the session token (3D.4)

1. Password sign-in works in the webview as in a browser. OAuth, SSO and passkey sign-in open the
   **system browser** and return through an `academorix://auth/callback` deep link, because WebAuthn
   and third-party cookies differ per webview (WKWebView, WebView2, WebKitGTK).
2. The session credential is a bearer token held in the OS keychain (macOS Keychain, Windows
   Credential Manager, Secret Service). It is never in `localStorage`, a file, a log or an error
   report. Sign-out and a server-side revocation delete it.
3. The token's tenant is a hint, validated by the server against memberships (AGENTS.md rule 10).
   The shell never decides tenant, scope or role.

### R4 — Front-desk kiosk (3D.7)

1. A user holding `reception.use` can open the **check-in station**: a separate fullscreen window
   showing `/front-desk/kiosk` only — no shell, no app menu, no command palette, no link to another
   route; the window may load only its own page and the sign-in screens.
2. The station opens locked and locks again after a configurable idle time (1, 2, 5, 10 or 15
   minutes; default 2, the mobile desk-iPad value). It unlocks with a PIN of 4–8 digits chosen the
   first time on the device (never a repeat or a run). The PIN is a per-device lock kept as a salted
   hash (ADR-0024); five wrong tries lock for 5 minutes, and the tenth signs the member out. Forgetting
   it is cured by signing out and in again with the account password, which clears it. A locked
   window cannot be closed from the keyboard.
3. HID scanner input: a burst of keystrokes (inter-key gap under 50 ms, 4 or more characters, ending
   in Enter or Tab) is a scan, not typing; a scan that lands in a focused text field is taken back out
   of it. A scan is routed to what the desk screen already offers, with no new endpoint: a **pickup
   code** (six digits, or the pickup QR) opens the pickup check with the code filled in (a scan
   never releases a child by itself); an athlete id, display id or record QR resolves to the athlete
   and checks them in to today's arriving or live session. An unrecognised scan shows "Code not
   recognised" and changes nothing. The station shows counts per session and the last outcome (cleared
   after 10 s), never a roster; a name search covers the athlete without a card.
4. The station window gets no filesystem, shell or opener permission (R1 least privilege). Multi-window:
   a normal console window may be open next to it (for example the schedule, opened from the
   station or the reception page); closing the station does not close it. In a browser the station
   is the same page, with a Fullscreen button, and the schedule opens in a named tab.
5. Pickup release is never queued or decided offline (mobile OD-5): while unreachable the station
   shows the academy's fallback text and disables release (the banner itself is 3D.9).

### R5 — Files and printing (3D.8)

1. Exports (CSV, PDF) use the OS save dialog instead of an invisible browser download. The write is
   scoped to the chosen path; the app holds no standing filesystem permission (built: 3D.8,
   `desktop_save_file`).
2. Print: receipts, invoices, badges and pickup slips print to the OS printer from a dedicated
   print layout (`print:` styles already used by the reports kit), with a native print dialog. Thermal
   receipt printers are reached through the OS driver; no raw ESC/POS in this spec.
3. A file saved to disk is the user's file; the app never re-reads it, and the audit entry for the
   export (who, what, count) is unchanged.
4. The browser behaviour stays as is: the same buttons work on the web with `window.print()` and
   `<a download>`.
5. Receipts, invoices, badges and pickup slips never carry a pickup code, a pickup photo or medical
   detail; a slip exists only for a released pickup. A cancelled save dialog writes nothing.

### R6 — Menu, notifications and badge (3D.6)

1. A native app menu (File, Edit, View, Window, Help) with accelerators for the command palette
   (Cmd/Ctrl+K), search, "New athlete" and sign-out; each item calls an action the console already has
   or emits a navigation event. Labels come from `@academorix/i18n` (en, ar, ru), not constants.
2. Native notifications for: a new approval for the signed-in member, a check-in at a session they
   run, and a new message. The title and body are generic and carry **no child name or detail**
   ("1 approval is waiting"); the notification opens the record by deep link. The member can turn
   each kind off; the toggle is the same notification preference the server already stores.
3. The dock / taskbar badge and the tray tooltip show the count of pending approvals, from
   `useApprovals`, only while the app is running and signed in. Nothing is polled when signed out.
4. Notification permission is requested on a user action, never on launch.

### R7 — Connectivity (3D.9)

1. A banner "Can't reach Academorix" appears when the API origin has been unreachable for 10 s, with
   a Retry action and automatic retry with back-off (5 s → 60 s). It clears on the next success.
2. The shell itself always loads, because the build is bundled in the installer. With no network the
   user sees the cached shell and the banner, never a blank window.
3. Offline is **tolerance, not a mode**: nothing is queued to disk, no writes are replayed later, and
   no API response is persisted. The mobile queue (REMAINING-TASKS 4.10) is the only offline write path.
4. Reads that were already in memory stay on screen, marked stale; pages that need data show the
   existing error state. Medical, safeguarding and pickup data are never kept once unreachable
   (`gcTime: 0` behaviour is preserved).

### R8 — Errors and analytics (3D.10)

1. Sentry for the webview (the console's existing integration, ADR-0017) and for Rust panics, with
   the same scrub as ADR-0008 and ADR-0017: no user, IP, screen content or file path. Tags are the
   environment, app version, OS family and value-free codes. The DSN is public config, per build.
2. PostHog events carry `platform: "desktop"` and follow the existing consent flow; nothing is sent
   before consent. The kiosk window sends no analytics.
3. The updater and the deep-link handler log counts and result codes only.

### R9 — Builds, origins and security (3D.5, 3D.11, 3D.12)

1. Two channels, **staging** and **production**. API origin, console hosts, updater endpoint and
   Sentry DSN come from the build environment; none is a constant in `tauri.conf.json` or Rust.
2. The CSP is generated from those values at build time. `connect-src` lists the API origin (and its
   `wss:` twin), the Sentry ingest and PostHog host when the build uses them, the fixed map provider and
   any origins in `DESKTOP_CONNECT_ORIGINS` (e.g. the object-storage origin of signed upload URLs);
   nothing else; no `unsafe-eval`, no `*`, no `http:`.
3. Capabilities are per window and least-privilege: `main` gets the plugins in R2/R5/R6; `kiosk` gets
   `core:window` basics and the event bridge only. No window gets `shell`, `http` or `fs` wildcard.
4. Installers are signed (Apple Developer ID + notarisation, Windows code signing, updater signature)
   and built by a GitHub Actions matrix; private keys and passwords are Infisical `/ci` secrets set
   by a human (3D.11). Artifacts and `latest.json` go to GitHub Releases or Encore object storage
   (R2 / S3 are not allowed). The desktop version is tied to the console release.

### R10 — Accessibility, i18n and tests

1. The shell UI (menu, tray, notifications, lock screen, banner) is localised en / ar / ru and
   mirrors in RTL; every pressable has an accessible name (AGENTS.md rule 6); the lock screen's
   PIN pad is keyboard-operable.
2. Tests: unit tests for the pure parts (scan-burst detector, deep-link allow-list, CSP builder,
   notification payload scrub); a `tauri-driver` smoke per OS (launch, sign in, deep link, update
   check, kiosk lock) in CI (3D.14).

## Non-goals

A second UI codebase; offline writes or a local database; background sync when the app is closed;
native camera scanning (the mobile app does that); card-present payments; auto-launch at login
(owner decision D-6); Mac App Store / Microsoft Store builds until 3D.1 says so.

## PII on the device (summary; the table row lands with 3D.15)

| Data | Where on the device | Notes |
| --- | --- | --- |
| Session token | OS keychain | never a file / `localStorage`; deleted on sign-out and revocation |
| Kiosk PIN hash + salt | OS keychain | per device; cleared by a password sign-in |
| Window geometry | window-state file in the app data dir | no personal data |
| Notification text | OS notification centre | generic text, no child name or detail |
| Exported CSV / PDF | wherever the user saves it | the user's file; the export is audited as today |
| Console UI cache | webview storage | same as the web console; no API response persisted |
