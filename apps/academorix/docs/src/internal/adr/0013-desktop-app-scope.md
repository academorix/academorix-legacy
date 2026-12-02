# 0013 — The desktop app (Tauri 2): what it adds over the web console, what stays web-only

- Status: Accepted (owner decision 3D.1, 2026-10-18, `apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-10-18.md`)
- Date: 2026-10-16, amended 2026-10-18
- Deciders: owner
- Refines: `apps/console/src-tauri` (bare shell today), `policy.yaml` (`cap-desktop` may replace the pipeline)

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
   `localStorage` or a file. Updater signing keys and certificates live in Infisical `/ci`, set by a human.
5. Errors and analytics follow ADR-0008: no personal data; PostHog `platform: desktop` after consent.

## Distribution (3D.1, decided 2026-10-18)

| Question | Answer |
| --- | --- |
| Target OSes | macOS universal (Apple silicon + Intel, Developer ID signed, notarised) and Windows x64 + arm64 (signed, Azure Trusted Signing). **Linux later**: the signing code stays, no release builds it until the trigger below. |
| Direct download vs stores | Direct download only (`academorix.com/download`, GitHub Releases) with the built-in updater. No Mac App Store / Microsoft Store: the store sandbox blocks the keychain session, scoped printing and the updater, and store review would gate every console release. |
| One app vs per-tenant builds | One app for every academy (rule 1 below): the workspace is chosen at sign-in and switched in the app (`identity.switchTenant`). No per-tenant build, bundle id or branding. |
| Channels | `production` (`app.academorix.console`, tag `desktop-v<version>`) and `staging` (`app.academorix.console.staging`, rolling `desktop-staging` pre-release); both install side by side. |

Linux revival trigger: an academy asks for it, or the desktop download stats show Linux visitors on
`/download`. Then add the `ubuntu-22.04` matrix entry back (AppImage + deb, GPG-signed).

## Pipeline

The console is deployed by the standard `kind-web-app` pipeline (Workers static assets). The desktop
build is a different artifact (signed installers, updater manifest), so it is declared as the
`cap-desktop` capability on the console manifest and uses a custom pipeline, which `policy.yaml`
(`pipelines.custom_replaces_allowed_for`) already allows. Releases go to GitHub Releases or Encore
object storage (R2/S3 are not allowed), versioned with the console release (3D.12).

## Consequences

- Desktop work is bounded by the table above; a request outside it needs a new ADR.
- 3D.1 is decided (Distribution above); signing (3D.11) and the download page (3D.13) follow it.

## Revival trigger

Reopen if a requested feature cannot be built as a console feature plus a thin native bridge, or if a
webview difference (WebAuthn, printing) makes the shared-codebase approach untenable.
