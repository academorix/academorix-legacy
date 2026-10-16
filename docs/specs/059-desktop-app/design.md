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
         print · notify · badge · kiosk ·                       kiosk_open/close, pin_set/verify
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

`kiosk_open` creates a window labelled `kiosk` (`fullscreen: true`, `decorations: false`, always on top
off), loading `/front-desk?station=1`. The console reads `station=1` and renders the reception board
inside a chrome-less layout (no sidebar, no command palette, no links out). The **Rust side** also
refuses navigation of that window to any other path (`on_navigation` allows only `/front-desk` and its
query). Idle lock is a console timer (`useIdleLock`) that shows `<KioskLock>`; the PIN is verified in
Rust (`pin_verify` compares an Argon2id hash in the keychain with a constant-time check and counts
failures), so the webview never sees the hash.

Scanner input is `scan/burst.ts`: a pure state machine fed `keydown` events (`{ key, t }`) that
returns `{ kind: "scan", text }` when ≥ 4 characters arrive with gaps ≤ 50 ms and end in Enter, else
`passthrough`. It runs in a capture-phase listener while the active element is not an input, so a
human typing in the walk-in search box is untouched. A scan whose text is 4–8 alphanumerics opens
the pickup sheet with the code filled; anything else goes to walk-in lookup. No new endpoint: it is
the same `useDeskVerifyPickup` / `useWalkInLookup` the screen uses.

### Files and print (R5)

`files.saveAs({ suggestedName, bytes | text, filters })` → `plugin-dialog.save` then
`plugin-fs.writeFile` to that exact path. The fs capability is `fs:allow-write-file` with scope
`$DOWNLOAD/**`, `$DOCUMENT/**`, `$DESKTOP/**` only, and the dialog lets the user pick inside it; other
paths are denied by scope, not by convention. The existing export helpers (`crud/csv.ts`, report kit)
call `files.saveAs`, which falls back to the Blob + `<a download>` on the web.

`print.printCurrent()` opens the webview's native print dialog (`window.print()` where the webview
supports it, else Tauri's webview `print` command; 3D.8 picks per OS after testing). Each
printable (receipt, invoice, badge, pickup slip) is a console route with `print:` styles and a
`@page` size (80 mm receipt, A4 invoice, 86 × 54 mm badge), opened in a hidden webview or the
current one, so the web and desktop output are the same markup.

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

## As built: sign-in, station, files, connectivity, telemetry (3D.4, 3D.7–3D.10, 3D.13–3D.15)

Recorded in [ADR-0023](../../adr/0023-desktop-app-sign-in-station-and-device-data.md). Where the build
differs from the plan above:

- **No `@tauri-apps/*` import and no plugin permission for the page.** `withGlobalTauri` puts `__TAURI__`
  on the page; `lib/desktop/runtime.ts` is the only door (`invoke`, `listen`, `windowLabel`) and every
  app command is listed in `build.rs` and granted per window. Plugins (dialog, opener, notification,
  updater, deep-link) are driven from Rust.
- **Sign-in (R3).** PKCE plus a confirmation code shown on both screens; the browser page is
  `/desktop/sign-in`, the return is `academorix://auth/callback`, which `links.rs` maps to the route
  `/auth/callback`. Identity: `desktop-handoff.ts` (`POST /identity/desktop/handoff` and `/exchange`,
  table `desktop_handoffs`). The token is the Better Auth session token, kept by Rust `keyring`; the
  console build with `VITE_TARGET=desktop` sends it as the bearer (`lib/live.ts`).
- **Station (R4).** The window loads `/front-desk/kiosk` (not `?station=1`): its own full-page route, no
  console chrome; Rust refuses any other navigation there (`kiosk_allows`, tested). The PIN is verified in
  Rust (`kiosk.rs`): the page sends digits and gets `{ ok, retryAfter }`; the hash and the counter sit in the
  keychain, so a relaunch does not reset the wait. PBKDF2-HMAC-SHA256 (150 000 rounds) instead of Argon2id: the
  `pbkdf2` / `sha2` crates are already in the tree through Tauri, and the keypad lockout is the real limit.
- **Files and print (R5).** `saveFile` writes through one Rust command that takes the bytes the member
  is exporting and writes only to the path the native dialog returned, instead of an `fs` plugin scope;
  nothing in the console holds a filesystem permission at all.
- **Connectivity (R7).** A probe of the API origin (HEAD, no-cors) after 10 s of failure, back-off 5 s →
  60 s, instead of observing React Query's cache; it works the same in both windows and writes nothing.
- **Errors (R8).** Rust Sentry only when the build has a DSN, scrubbed in `before_send`; no breadcrumbs.
- **Downloads (3D.13).** `desktop-release.yml` publishes `downloads.json` (SHA-256 per installer, GPG
  signature link for Linux files) before it promotes a production release; the landing's `/download` reads
  `releases/latest/download/downloads.json`.
- **Tests (3D.14).** `tests/desktop` (`@academorix/desktop-e2e`), run by the release workflow on the Windows
  and Linux legs.
