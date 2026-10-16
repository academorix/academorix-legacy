# Spec 059 — Desktop app: design

Satisfies [requirements.md](requirements.md); records [ADR-0021](../../adr/0021-desktop-app-scope.md).

## Overview

The shell is the console build in a Tauri 2 webview plus a small **bridge**. The console talks to the
bridge through one module, `apps/console/src/lib/desktop/`, which exports `isDesktop()` and a typed
function per native capability. In a browser every function falls back to the web behaviour
(`window.print()`, `<a download>`, the Notification API or nothing), so no screen forks on the
platform. Everything the bridge does is a thin call to a Tauri plugin; the rules live in the console
(TypeScript, unit-testable) and the server.

```
 console SPA (webview)                         src-tauri (Rust)
 ───────────────────────                       ────────────────
 screens ── hooks (@academorix/api/react)      plugins: single-instance, window-state,
    │                                                   deep-link, updater, dialog, fs (scoped),
    └── lib/desktop/*  ── invoke / plugin API ─►        notification, opener (https only), log
         isDesktop · tokenStore · files ·              commands: token_get/set/clear (keychain),
         print · notify · badge · kiosk ·                       open_kiosk / exit_kiosk / set_kiosk_locked
         scan · connectivity · deepLink                events:   deep-link://navigate, menu://<id>
```

## Components

### Detection and the web fallback (`lib/desktop/index.ts`)

`isDesktop()` is `"__TAURI_INTERNALS__" in window`. Each capability is `async fn(...)` returning the
same result in both worlds; plugin imports are dynamic (`await import("@tauri-apps/plugin-dialog")`)
so the Workers bundle carries none of them (size budget in `figentra.yaml` unchanged). A lint rule
(`scripts/check-platform.mjs`, new `tauri` rule) forbids importing `@tauri-apps/*` outside
`lib/desktop/`, like the existing `fetch` and `toast` rules.

### Window, instance, links (R2)

`lib.rs` is the only builder (the duplicate `main.rs` builder becomes `fn main() { run() }`). Order
matters: single-instance first, so a second launch forwards its argv (the deep link) to the running
process, which focuses `main` and emits `deep-link://navigate`. The console's router listens once at
the root and calls `navigate(path)`. `parseConsoleLink(url, hosts)` is pure: scheme `academorix` or
https, host in the build's list, path normalised, query kept, fragment dropped; anything else returns
`null`. Hosts come from the build env (R9).

### Sign-in and token (R3)

The identity service already issues a bearer session token (`bearer()` in
`services/platform/identity/better-auth.ts`; the authHandler accepts `Authorization: Bearer`, which
mobile already uses). The desktop build:

1. sets the api client's `getToken` to `tokenStore.get()` and sends `Authorization: Bearer`; no
   cookie is relied on (the webview origin `tauri://localhost` / `http://tauri.localhost` is
   cross-origin to the API, and WebKit blocks third-party cookies);
2. stores the token with Rust `keyring` commands (`token_get`, `token_set`, `token_clear`) under the
   service name `app.academorix.console`, one entry per channel;
3. for OAuth / SSO / passkeys opens `identity`'s existing start URL in the system browser with
   `redirect=academorix://auth/callback`; the callback carries a one-time code that the console
   exchanges for a session (the same exchange the mobile app uses for magic links, ADR-0009), so no
   token ever appears in a URL.

The identity service must list the two webview origins and the `academorix://` redirect in its
trusted origins (`authTrustedOrigins`); that is a change in 3D.4, with its test.

### Kiosk (R4)

`open_kiosk` creates a window labelled `kiosk` (`fullscreen: true`, `decorations: false`) loading
`/front-desk/kiosk`; `open_schedule_window` creates `schedule` on `/schedule/calendar`. Both are
`async` commands in `src-tauri/src/kiosk.rs` (a synchronous window build deadlocks on Windows) and
focus the open window instead of making a second. The **Rust side** refuses navigation of the kiosk
window to anything but its own page and the sign-in screens (`on_navigation`), and refuses to close it
while the page reports it locked (`set_kiosk_locked`; `exit_kiosk` is the page's way out once
unlocked). `desktop_ready` answers only the `main` window, so these windows never drain the links
waiting for it. Capabilities: `kiosk.json` grants event listen / unlisten and nothing else.

The console route sits under `KioskGate` (`app/root.tsx`): the console's session, theme, module
switch and role gate, without the shell. `KioskView` runs the state machine: no PIN on the device →
choose one; PIN → locked; unlocked → `KioskStation`. The lock is `lib/kiosk-lock.ts` (salted PBKDF2
hash in the webview, cooldown and sign-out counters; ADR-0024) and `lib/use-idle-lock.ts`.

Scanner input is `lib/scanner.ts` (`createScanBuffer`) behind `lib/use-scanner.ts`: a capture-phase
listener that feeds `keydown`s to the burst detector and, on a scan, removes the typed code from a
focused field. `lib/kiosk-scan.ts` reads the code (`classifyScan`: pickup / athlete id / record ref)
and decides the session (`planCheckIn`, `pickupSessions`). It uses `useResolveRecord`,
`useDeskCheckIn`, `useWalkInLookup` and the pickup sheet the reception page uses; no new endpoint.

### Files and print (R5)

Built (3D.8). Rust owns both dialogs (`src-tauri/src/files.rs`); the webview is granted no plugin
permission (`capabilities/default.json` stays event-only), the same rule as the menu and tray.

- **Save.** `saveFile(name, blob)` (`src/lib/save-file.ts`) is the one place the console writes an
  export (CSV, PDF, PNG, SVG, JSON, text). In the desktop app it calls `desktop_save_file`: the bytes
  are the raw request body (no JSON number array), the suggested name travels percent-encoded in the
  `x-filename` header, Rust opens `tauri-plugin-dialog`'s save dialog (filtered by extension) and writes the
  bytes to **the one path the dialog returns**. That path is the whole file-system scope: the page never
  names a path, so no scope list (`$DOWNLOAD/**` …) can be widened or bypassed, and `tauri-plugin-fs` is
  not registered at all (this replaces the design's `plugin-fs` + scoped `fs:allow-write-file`).
  Cancelling writes nothing and announces nothing; a native failure falls back to a normal download so an
  export is never lost. In a browser it is the Blob + `<a download>` as before.
- **Print.** `printDocument(doc)` (`src/lib/print-job.ts`) queues plain data; the shell's `PrintHost`
  renders it into a hidden `.print-root` (the page's own markup, so web and desktop print the same),
  waits for fonts and images, sets `<html data-print-job>` (the stylesheet hides everything else only
  then, so the reports kit's own `PrintStyles` is untouched) and opens the dialog through `printPage()`:
  `desktop_print` in the app (macOS uses the webview's native print; Windows / Linux call
  `window.print()` in the webview), `window.print()` in a browser. The document is dropped on
  `afterprint` (browser) or after five minutes (desktop, whose native dialog reports nothing).
- **Documents** (`components/platform/print/print-documents.tsx`, worded by the console's catalog —
  en / ar RTL / ru): payment receipt (80 mm), invoice (A4), visitor badge (86 × 54 mm card), pickup slip
  (A5) and the Coach Studio board (A4 landscape, replacing the old hidden-iframe print). Reached from
  Finance › Invoices (row + drawer actions, and a toast action right after recording a payment),
  Front desk › Visitors (row action + toast action after sign-in) and the reception pickup sheet
  (released pickups only). Invoice PDFs come from the existing `GET /commerce/invoices/:id/pdf`
  (`useInvoicePdf`) and are saved through the same dialog.
- **Paper content.** A pickup code, a pickup photo and any medical detail are never copied into a
  document (`lib/print-builders.ts` builds from named fields only; tested). Thermal printers are
  reached through the OS driver (D-7); the CSS `@page` size is only the dialog's default.

### Menu, notifications, badge (R6)

Built (3D.6). `src-tauri/src/native.rs` builds the menu (File, Edit, Go, View, Window, Help; the
application menu first on macOS) and the tray, and keeps handles to the items the page may change.
Translations live in `@academorix/i18n`, so the console sends the labels once it has loaded
(`desktop_menu_text`: id → label + enabled, e.g. "New Athlete" greyed for a role that can't open it).
A click emits `desktop:menu` with the item id; `lib/desktop.ts` (`menuAction`) maps ids to what the
console already does (command center, preferences, shortcuts sheet, help panel, sign-out, navigate to
`/people/athletes/new` or `/front-desk/approvals`). The page holds no plugin permission: the
notification plugin is driven from Rust (`desktop_notify`, `desktop_allow_notifications`).

`DesktopSignals` (`components/dashboard/desktop-signals.tsx`, mounted by the shell only in the desktop
app) reads the queries the pages already use: `useApprovals` (decidable count) → `desktop_set_attention`
(badge on macOS / Linux, an overlay dot on Windows, tray tooltip + title + item), the reception board
(arrivals) and the message inbox (unread). A rise in a count (the first reading only seeds it) while
the window is in the background becomes one native notification whose text is a fixed template with a
count (`console.desktop.notify.*`; the templates accept `{n}` only, so a name cannot be put in).
It does not poll on its own beyond a 60 s fallback for the approvals inbox: it rides the console's
refetch intervals and the live feed.

Deviations from R6: the choice per kind is per computer (`localStorage`), not a server preference
(the server has no desktop channel); the desktop notification plugin cannot deliver a click, so a
notification does not open a record by deep link (the tray's Approvals item and the Go menu do).

### Connectivity (R7)

`useReachability()` (console, no Tauri dependency, so the web gets it free): a `HEAD` is not needed;
it observes React Query's request outcomes (`QueryCache` subscribe) and `navigator.onLine`, and
marks "unreachable" after 10 s of consecutive network errors (not 4xx / 5xx answers). Back-off retry
calls `queryClient.refetchQueries({ type: "active" })`. The banner is a shared component placed in
the app shell for web and desktop. The Tauri bundle already serves the shell from disk, so there is no
blank window. No persister is installed (`persistQueryClient` stays unused).

### Errors and analytics (R8)

Webview: the console's Sentry init (ADR-0017) with `tags.platform = "desktop"` and the same
`beforeSend` scrub. Rust: the `sentry` crate with `send_default_pii = false`, a `before_send` that
strips paths and the server name, DSN read at build time (`option_env!("SENTRY_DSN_DESKTOP")`), and
no breadcrumbs from keychain commands. PostHog: the existing `@academorix/analytics` client, with
the `platform` super-property set from `isDesktop()` and consent unchanged.

### Build channels, CSP and releases (R9)

`src-tauri/tauri.conf.json` keeps only static values. A `scripts/desktop-config.mjs` step (run by `scripts/desktop-build.mjs`, which also sets
`VITE_APP_ENV` so `beforeBuildCommand` builds the right bundle, before `tauri build`) writes `tauri.conf.generated.json` with: CSP from `VITE_API_URL`, `VITE_SENTRY_DSN`,
`VITE_POSTHOG_*` and `DESKTOP_CONNECT_ORIGINS`; the workspace apex (`VITE_CONSOLE_APEX`, shared with the
web bundle through `src/lib/console-hosts.ts`) is baked into the webview build so deep links
`https://<slug>.<apex>/…` resolve the same way; updater `endpoints` and `pubkey` from
`DESKTOP_UPDATER_ENDPOINT` / `DESKTOP_UPDATER_PUBKEY`;
`identifier` suffix `.staging` for the staging channel (so both can be installed). The script's
pure `buildCsp` has a unit test and rejects `*`, `http:` and unlisted origins. The release
workflow (3D.12) is custom (policy allows it): matrix `macos-latest` (universal), `windows-latest`,
`ubuntu-latest` via `tauri-action`; signing secrets from Infisical `/ci`; artifacts + `latest.json` to
GitHub Releases.

### The manifest member

`apps/console/figentra.yaml` declares `cap-desktop: { dir: src-tauri, pipeline: custom }`. The
console keeps `kind-web-app` and its Workers deploy; the desktop capability adds its own pipeline
(build matrix, signing, release) rather than inheriting the web one. The member does not change the
console's `checks`: `typecheck`, `lint`, `test` still gate the web code the shell wraps.

## Web-only, deliberately

| Stays in the browser | Why |
| --- | --- |
| Landing, `/download`, pricing, sign-up marketing | public; the shell opens them in the system browser |
| Parent and athlete views | the mobile app; no desktop audience |
| Live Boards, Coach Studio beyond the console route | work in a webview unchanged; nothing native added |
| Camera scanning, push to phones | mobile app |
| Anything needing a cached copy of API data | forbidden by R7.3 |

## Testing strategy

- Pure units (node test, as the console does): `parseConsoleLink`, `scan/burst`, `notificationText`,
  `buildCsp`, `reachability` state, `parse` of menu label payload.
- Rust unit tests (`cargo test`, in CI only): PIN lockout counter, navigation allow-list for `kiosk`.
- E2E (3D.14): `tauri-driver` + WebdriverIO smoke per OS; the Playwright `a11y` / `a11y-rtl` projects
  continue to cover the web code.

## Security notes

- Least privilege per window (R9.3); the kiosk can't reach `fs`, `dialog` or `opener`.
- Opener allows `https://` hosts from the console host list only; everything else is blocked.
- Updater: signature verified against the embedded pubkey; downgrade refused; a failed check is
  silent (counts only) and never blocks use.
- The token never crosses the webview boundary except as the bearer header the API client adds;
  `token_get` is exposed to the main window only.

## Impact on existing files

`apps/console/src-tauri/{Cargo.toml,src/lib.rs,src/main.rs,tauri.conf.json,capabilities/*}`,
`apps/console/src/lib/desktop/*` (new), `apps/console/scripts/check-platform.mjs` (new rule),
`apps/console/figentra.yaml` (done), `apps/console/README.md` (done), identity trusted origins (3D.4).

## As built: connectivity, telemetry, installers (3D.9, 3D.10, 3D.13–3D.15)

Sign-in is [ADR-0023](../../adr/0023-desktop-sign-in.md), the station's lock
[ADR-0024](../../adr/0024-kiosk-pin-lock-in-the-webview.md); the rest is
[ADR-0025](../../adr/0025-desktop-connectivity-telemetry-and-release.md). Where the build differs from the
plan above:

- **Connectivity (R7).** A probe of the API origin (HEAD, no-cors) after 10 s of failure, back-off 5 s →
  60 s, instead of observing React Query's cache; the banner (`components/desktop/connection-banner.tsx`)
  shows in both windows and writes nothing. It exists only in the desktop build (`VITE_TARGET=desktop`, the
  build-time literal in `lib/desktop/runtime.ts`).
- **Errors (R8).** Rust Sentry only when the build has a DSN, scrubbed in `before_send`; no breadcrumbs.
- **Downloads (3D.13).** `desktop-release.yml` publishes `downloads.json` (SHA-256 per installer, GPG
  signature link for Linux files) before it promotes a production release; the landing's `/download` reads
  `releases/latest/download/downloads.json`.
- **Tests (3D.14).** `tests/desktop` (`@academorix/desktop-e2e`), run by the release workflow on the Windows
  and Linux legs.
