# 0021 — The desktop app (Tauri 2): what it adds over the web console, what stays web-only

- Status: Proposed
- Date: 2026-10-16
- Deciders: pending owner review (REMAINING-TASKS 3D.1 decides OSes, stores, tenant model, channels)
- Refines: `apps/console/src-tauri` (bare shell today), `policy.yaml` (`cap-desktop` may replace the pipeline)
- Spec: `docs/specs/059-desktop-app/` (requirements, design, owner decisions, tasks)

## Context

`apps/console/src-tauri` loads the console build in one window with `core:default` only. Without a
scope, every native feature is argued case by case. The desktop app must stay a thin shell: the console
(Vite SPA, one codebase) remains the product; nothing is rebuilt natively.

## Decision

**The desktop app is the console in a native window plus a short list of things a browser cannot do.**

Adds (each is one backlog row, 3D.3 to 3D.9):

| Capability | Why a browser cannot | Backlog |
| --- | --- | --- |
| Single instance, window state, `academorix://` and console https deep links, auto-update | OS integration | 3D.3 |
| Sign-in through the system browser and a deep-link return; session token in the OS keychain | WebAuthn differs per webview; no cookie sharing | 3D.4 |
| App menu, shortcuts, tray / dock badge of pending approvals, native notifications | OS integration | 3D.6 |
| Front-desk kiosk: fullscreen check-in station, HID barcode / QR scanner input, PIN auto-lock, multi-window | Window control, raw keyboard-wedge scanning | 3D.7 |
| Native save dialogs (scoped fs) and printing: receipts, invoices, badges, pickup slips | Silent / scoped file and print access | 3D.8 |
| Connectivity banner with retry over a read-only cached shell | Shell loads without network | 3D.9 |

**Stays web-only** (not built into the shell): everything else in the console; the public landing and
`/download`; parent and athlete experiences (the mobile app); live boards beyond what the web console
does; any feature needing a second UI codebase. A feature that works in the browser ships in the
browser first and is never made desktop-only.

**Rules for the shell**

1. One app for the console; tenant and scope come from the session as in the web console, never from
   the shell or a build flag. API origins and the CSP come from the build env (3D.5), not constants.
2. Least-privilege Tauri capabilities per window; the kiosk window gets no fs or shell permission.
3. Offline is tolerance, not a mode: no writes queued on disk (the mobile queue, backlog 4.10, is the
   place for that), and no PII cached beyond what the web console already caches. Medical and
   safeguarding data are never stored on the device.
4. The only secret stored on the device is the session token, in the OS keychain (3D.4); never in
   `localStorage` or a file (one exception: the check-in station's lock verifier, ADR-0024). Updater signing keys and certificates live in Infisical `/ci`, set by a human.
5. Errors and analytics follow ADR-0008: no personal data; PostHog `platform: desktop` after consent.

## Pipeline

The console is deployed by the standard `kind-web-app` pipeline (Workers static assets). The desktop
build is a different artifact (signed installers, updater manifest), so it is declared as the
`cap-desktop` capability on the console manifest (`apps/console/figentra.yaml`:
`cap-desktop: { dir: src-tauri, pipeline: custom }`) and uses a custom pipeline, which `policy.yaml`
(`pipelines.custom_replaces_allowed_for: [kind-mobile-app, cap-desktop]`) already allows. The web
deploy (`kind-web-app`, Workers) is unchanged and never waits on a desktop build. Releases go to GitHub Releases or Encore
object storage (R2/S3 are not allowed), versioned with the console release (3D.12).

## What the shell must not do

- Re-implement a screen, a permission check or a request in Rust. Native commands are a bridge
  (open a file dialog, print, store a token, badge the dock) and carry no business logic.
- Read tenant, scope or role from the shell. The webview asks the server, as the browser does.
- Keep a second offline data store. The web console never caches API responses (workbox caches the
  app shell only); the desktop app inherits that rule.

## Consequences

- Desktop work is bounded by the table above; a request outside it needs a new ADR.
- 3D.1 decisions (OSes, stores, channels) still gate signing and distribution (3D.11, 3D.13).

## Revival trigger

Reopen if a requested feature cannot be built as a console feature plus a thin native bridge, or if a
webview difference (WebAuthn, printing) makes the shared-codebase approach untenable.
