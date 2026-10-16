# Academorix Console

The academy management console — a Vite 7 + React Router 7 + Refine 5 SPA wrapped by Tauri v2 for desktop.

## Development

```bash
# Start development server
pnpm dev

# Or with Tauri desktop app (plugins, deep links, updater: src-tauri/README.md)
pnpm tauri:dev
```

## Production Builds

### Web (Cloudflare Workers)

```bash
# Staging
pnpm build:staging
wrangler deploy --env staging

# Production
pnpm build:prod
wrangler deploy
```

### Desktop (Tauri)

```bash
# Development
pnpm tauri:dev

# Installers for one channel (each needs its build env, below)
VITE_API_URL=https://api.academorix.com pnpm tauri:build                    # production
VITE_API_URL=https://staging.api.academorix.com pnpm tauri:build:staging   # staging
```

`tauri:build[:staging]` runs `scripts/desktop-build.mjs`: the channel sets `VITE_APP_ENV` for the console
bundle and writes `src-tauri/tauri.conf.generated.json` (git-ignored; CSP, identifier, product name,
updater) from the build env, then `tauri build --config` merges it. A build without `VITE_API_URL`
stops before anything compiles. Don't run bare `tauri build`: `tauri.conf.json` carries only the
local-dev CSP.

## Architecture

### Stack
- **Vite 7** — Build tool with Rollup
- **React Router 7** — Data mode routing
- **Refine 5** — Admin framework
- **HeroUI v3 + Pro** — Component library
- **Tailwind v4** — Styling
- **Tauri v2** — Desktop wrapper
- **Better Auth** — Cookie sessions

### Bundle Strategy

Code splitting by route + vendor chunks:

- `ui-kit` — HeroUI core (long-lived)
- `aria` — React Aria layers
- `refine` — Refine + React Query
- `motion` — Motion (shared)
- `pro-charts` — Charts (lazy)
- `pro-map` — MapLibre (lazy, 1MB)
- `pro-agenda` — Calendar (lazy)
- `board-editor` — Studio (lazy, 400KB)

Target: < 1.4MB gzipped total

### PWA

- Network-first shell (no API caching)
- Icons in `public/`
- Night theme (#090b08)

## Backend Integration

The console only ever talks to the Encore API — there is no fixture or demo mode. Which API
is set by the environment (`VITE_APP_ENV`), each with its origin:

| `VITE_APP_ENV`          | API origin                                                           |
| ----------------------- | -------------------------------------------------------------------- |
| `development` (default) | `VITE_API_URL`, or the local Encore API `http://localhost:4000`      |
| `staging`               | `VITE_API_URL` (required — the build fails without it)               |
| `production`            | `VITE_API_URL` (required — the build fails without it)               |

```bash
# local: run the backend and load the dev seed, then the console
cd services && encore run            # http://localhost:4000
curl -X POST http://localhost:4000/dev/seed   # once: the demo academies + accounts
pnpm --filter @academorix/console dev   # http://localhost:3200

# staging / production — the API origin always comes from the environment
VITE_APP_ENV=staging VITE_API_URL=https://staging.api.academorix.com pnpm build   # → staging.console.academorix.com
VITE_APP_ENV=production VITE_API_URL=https://api.academorix.com pnpm build                      # → console.academorix.com
```

- Better Auth cookie session (`credentials: "include"`); the page never holds a token.
- A method without an endpoint (or of a switched-off service, like the person registry)
  shows "not available" — never demo data.
- Development only: the sign-in page lists the dev seed's accounts from the backend's
  local-only `GET /dev/demo-accounts` (a 404 anywhere but `encore run`).
- Calendar connect returns to `/settings/calendar` (the backend's `consoleUrl`, `services/lib/env-config.ts`).

## Desktop Features (Tauri)

Scope, rules and the build plan: [ADR-0021](../../docs/adr/0021-desktop-app-scope.md),
[ADR-0023](../../docs/adr/0023-desktop-sign-in.md) (sign-in),
[ADR-0024](../../docs/adr/0024-kiosk-pin-lock-in-the-webview.md) (station lock),
[ADR-0025](../../docs/adr/0025-desktop-connectivity-telemetry-and-release.md) (offline, telemetry, installers) and [spec 059](../../docs/specs/059-desktop-app/requirements.md). The shell is this console in a native
window plus a short list of things a browser can't do; the manifest declares it as `cap-desktop`
(`figentra.yaml`, custom pipeline). The plugins below are wired in
`src-tauri/src/lib.rs` (backlog row 3D.3); releases are built by `desktop-release.yml` (row 3D.12).

| Adds over the web console | Row |
| --- | --- |
| Single instance, window state, `academorix://` and console https deep links, auto-update | 3D.3 |
| System-browser sign-in, session token in the OS keychain | 3D.4 |
| App menu, dock / tray badge of pending approvals, native notifications | 3D.6 |
| Front-desk kiosk window, HID scanner input, PIN lock | 3D.7 |
| Native save dialogs and printing | 3D.8 |
| "Can't reach Academorix" banner over the cached shell | 3D.9 |

Everything else stays in the browser (landing, `/download`, parent and athlete views, camera scanning).

### Sign-in (backlog 3D.4, ADR 0023)

- The session is a Better Auth **bearer token in the OS keychain** (Rust `keyring`, `src-tauri/src/auth.rs`), never a cookie, `localStorage` or a URL. The webview sends the same short-lived JWT as the mobile app. Realtime streams go through `tauri-plugin-websocket` (it can send the `Authorization` header).
- **Sign-in runs in the system browser** (passkeys, OAuth and SSO differ per webview: WKWebView, WebView2, WebKitGTK): the app opens `/desktop/authorize?challenge=…&state=…`, the page signs in with any web method and returns `academorix://auth/callback?code=…&state=…`; the app exchanges code + PKCE verifier (kept in memory) for its own session (`/identity/desktop/exchange`). The code is single use and lasts 60 s.
- Dev: `pnpm tauri:dev` opens `http://localhost:3200/desktop/authorize` (local Encore API). The deep link needs the app installed (`pnpm tauri:build`) on Windows / Linux; on macOS the dev build registers it only when bundled.
- Linux needs a Secret Service (GNOME Keyring, KWallet); without one the person stays signed in until they quit.
- Console build for another domain: set `ACADEMORIX_CONSOLE_APEXES` (comma list) when compiling the Rust side so the browser opener accepts its hosts.

### Native shell: menu, tray, badge, notifications (3D.6)

Rust (`src-tauri/src/native.rs`) owns the menu, tray icon, dock / taskbar badge and notifications; the
page gets no plugin permission and talks to it through `src/lib/desktop.ts` (the event `desktop:menu`
and the commands `desktop_menu_text`, `desktop_set_attention`, `desktop_notify`,
`desktop_allow_notifications`). In a browser all of it is a no-op.

- **Menu** (File, Edit, Go, View, Window, Help; the macOS app menu first): ⌘/Ctrl+K command center,
  ⇧⌘/Ctrl+F search (opens the same command center), ⌘/Ctrl+N new athlete, ⌘/Ctrl+, preferences, Sign Out,
  Keyboard Shortcuts, Help. Labels are translated by the page (`console.desktop.menu.*`, en / ar / ru)
  once it loads, and "New Athlete" is greyed for a role that cannot open `/people/athletes/new`.
- **Badge + tray**: approvals the person can decide (`useApprovals`, `counts.decidable`) → dock / launcher
  badge (macOS, Linux), a dot on the taskbar button (Windows), tray tooltip and title, and the tray's
  "Approvals" item (opens `/front-desk/approvals`). Cleared on sign-out.
- **Notifications** (`components/dashboard/desktop-signals.tsx`): a new approval, a new check-in at the
  front desk, a new unread message. Counts only — never a name — and only while the window is in the
  background. One switch per kind in Preferences ("Desktop notifications", this computer only); the OS
  permission is requested when a switch is turned on, never at launch. The plugin cannot route a click
  on desktop, so a notification does not open a record: use the tray item or the dock badge.

### Files and printing (3D.8)

Rust (`src-tauri/src/files.rs`) owns the save and print dialogs; the page reaches them through
`src/lib/desktop.ts` and holds no plugin permission. In a browser everything below falls back to a
download / `window.print()`.

- **Exports** (every CSV, the signed-form and invoice PDFs, payroll files, backup codes, data exports,
  board PNG / SVG, record QR) go through `saveFile` (`src/lib/save-file.ts`): the OS save dialog, the
  file written to the one path the person picks, nothing written on cancel.
- **Printing** (`src/lib/print-job.ts`, `components/platform/print/`): `printDocument(doc)` prints a
  payment receipt (80 mm), an invoice (A4), a visitor badge (86 × 54 mm) or a pickup slip (A5), plus a
  Coach Studio board. Entry points: Finance › Invoices (row and drawer: Print invoice, Print receipt, Save
  PDF; a "Print receipt" action on the toast right after recording a payment), Front desk › Visitors
  (Print badge, also on the sign-in toast), reception pickup sheet (Print pickup slip once released).
  Documents are worded in the console's language (Arabic prints right to left) and never carry a pickup
  code, photo or medical detail. Reports keep their own print rule and call the same `printPage()`.
- Thermal receipt printers are used through their OS driver; raw ESC/POS is out of scope (spec 059 D-7).
  Paper sizes are the print dialog's defaults — check a real 80 mm roll printer before a pilot rollout.

### Offline, errors and analytics (3D.9, 3D.10, ADR 0025)

`VITE_TARGET=desktop` (set by `tauri.conf.json`'s before-build / before-dev commands: `pnpm build:desktop`,
`pnpm dev:desktop`) is a build-time literal (`src/lib/desktop/runtime.ts`), so the web bundle drops what is
behind it and the desktop build drops the PWA service worker (the Tauri updater replaces it).

After 10 s without an answer from the API a "Can't reach Academorix" banner appears
(`components/desktop/connection-banner.tsx`) over the screens already loaded, in the main window and the
check-in station alike; retry 5 s → 60 s, or the Retry button. The probe (`lib/desktop/connectivity.ts`)
asks the API origin with a credential-less `no-cors` HEAD: any HTTP answer means reachable. Nothing is
queued or persisted; on reconnecting everything on screen is refetched. Errors go to the console's Sentry;
the Rust side reports only when the build has `ACADEMORIX_DESKTOP_SENTRY_DSN`, with no user, IP, server
name, request or breadcrumb (`src-tauri/src/telemetry.rs`).

### Deep links

`academorix://<console-host>/athletes/123` opens the path in the running app. Only the `academorix`
scheme and the build's console hosts are accepted.

### Front-desk check-in station

`/front-desk/kiosk` (the reception page's "Check-in station" button; its own fullscreen window in the
desktop app, a full page with a Fullscreen button in a browser). Spec 059 R4, ADR-0024.

- **Locked by a PIN.** The first time on a device the member chooses 4–8 digits (never a repeat or a
  run); after that the station opens locked and locks again after 1–15 idle minutes (default 2) or on
  "Lock now". Five wrong tries lock it for 5 minutes, the tenth signs the member out; "Forgot the PIN"
  signs out, which clears it. The PIN is a salted PBKDF2 hash in this webview's storage, per member and
  academy, never sent anywhere. It keeps a passer-by out; it is not protection against someone who can
  read the disk.
- **HID scanner.** A USB / Bluetooth scanner in keyboard mode (end each code with Enter or Tab, no
  prefix): a fast burst of keys is a scan. An athlete's id, display id (`ATH-000123`) or record QR checks
  them in to the session that is arriving or live; a pickup code (six digits or the family app's QR) opens
  the desk's pickup check with the code filled in — a scan never releases a child. Anything else says
  "Code not recognised" and changes nothing. A name search covers the athlete without a card.
- **Nothing family-facing leaks.** The screen shows counts and the last outcome (cleared after 10 s),
  never a roster; replay and the consent card are off on this route; the page behind the lock screen is
  not rendered.
- **Schedule beside it.** "Schedule window" opens the schedule in its own window (desktop) or a named
  tab (browser); reception has the same two buttons.

### Auto-update

Signed updates from GitHub Releases (spec 059 D-10): `.github/workflows/desktop-release.yml` builds
macOS (universal), Windows and Linux, publishes `latest.json` and the installers, with a `staging` and a
`production` channel; the desktop version is this package's version. Release steps and rollback:
[src-tauri/README.md](./src-tauri/README.md#release-backlog-3d12-adr-0022). The updater public key is
the repository variable `ACADEMORIX_UPDATER_PUBKEY`; the private key and code-signing certificates
are Infisical `/ci` values a human sets up (🔒, row 3D.11).

## Internationalization

### Supported Languages
- English (default)
- Arabic (RTL)

### RTL Support
- All icons flip with `rtl:-scale-x-100`
- Charts use `dir="ltr"` for time axes
- Names isolated with `<bdi dir="auto">`

### Translation Coverage

- ✅ Shell and navigation
- ✅ Major pages (Athletes, Teams, Finance)
- ⚠️ Drawers and modals (partial)
- ⚠️ Studio (needs completion)

## Accessibility

### WCAG 2.2 AA Compliance

- ✅ Keyboard navigation
- ✅ Focus indicators
- ✅ ARIA landmarks
- ✅ Color contrast
- ⚠️ Screen reader testing (needs verification)
- ✅ Automated audits in CI — blocking axe scans (WCAG 2.0/2.1/2.2 A + AA) of the public routes (LTR + RTL), the signed-in pages and the landing; see `docs/TESTING.md`, "Accessibility gates"
- ✅ One control per element — `pnpm lint` (`scripts/check-platform.mjs`, rule `nested`) rejects a button, link, checkbox or input inside another button or link
- ✅ Skip link to the main content (first Tab stop in the shell)

### Testing

```bash
# the axe gates (public routes; the signed-in ones need `encore run` + the seed)
pnpm --filter @academorix/e2e exec playwright test --project=a11y --project=a11y-rtl

# Lighthouse audit
npx lighthouse http://localhost:3200 --only-categories=accessibility

# axe-core
npx axe http://localhost:3200 --tags wcag2aa
```

## Deployment

### Cloudflare Workers

Configuration in `wrangler.jsonc`:

- `console.academorix.com` — Production
- `staging.console.academorix.com` — Staging
- SPA fallback enabled
- PWA manifest auto-generated

### Environment Variables

Production builds require:

| Variable | Example | Description |
|----------|---------|-------------|
| `VITE_APP_ENV` | `production` | Build mode |
| `VITE_API_URL` | `https://api.academorix.com` | API origin (staging: `https://staging.api.academorix.com`, later `https://staging.api.academorix.com`) |
| `VITE_COOKIE_DOMAIN` | `.academorix.com` | Cookie scope |
| `VITE_LANDING_URL` | `https://academorix.com` | Marketing site |
| `VITE_CONSOLE_APEX` | `console.academorix.com` | Optional. Host workspaces live under (`<slug>.<apex>`); defaults per environment (`src/lib/console-hosts.ts`). Set it when the owner decides the domain (REMAINING-TASKS 3.14), no code change |
| `VITE_SENTRY_DSN` | (public DSN of `academorix-console`) | Error reporting, off when unset (ADR 0017) |
| `VITE_APP_VERSION` | commit sha | Release name for reports and source maps |

Source maps upload to Sentry only when CI sets `SENTRY_AUTH_TOKEN` and `SENTRY_ORG` (`vite.config.ts`).

## Testing

```bash
# Type check
pnpm typecheck

# Lint (Oxlint + RTL check)
pnpm lint

# Build verification
pnpm build:prod
```

## CI/CD

The pipeline is declared in `figentra.yaml` (see `ci/README.md`): the bundle size budget (`size`) and the
accessibility gate (`cap-a11y-strict`, the `a11y` / `a11y-rtl` Playwright projects, axe over WCAG 2.2 A + AA) are
blocking checks.

## Security

### CSP

```
default-src 'self';
connect-src 'self' https://api.academorix.com https://staging.api.academorix.com https://staging.api.academorix.com;
img-src 'self' data: https:;
font-src 'self' data:;
style-src 'self' 'unsafe-inline'
```

### Tenant Isolation

- Workspace hints from subdomain (`*.academorix.app`)
- Session validates membership before switching
- No tenant data in localStorage

## Performance

### Optimization Strategies

1. **Route-level lazy loading** — Every route is `lazy()`
2. **Vendor chunks** — Long-lived shared bundles
3. **Pro component splitting** — Heavy components lazy load
4. **No fixture code** — The console has no demo data at all
5. **PWA caching** — Shell only, not API data

### Monitoring

- Build size tracked in CI
- Performance budget enforced (< 1.5MB gzip)
- Chunk warnings for >500KB bundles

### Desktop build env (3D.5)

Public build config, never secrets; the desktop CSP lists only what the build is configured to call.

| Variable | Used for |
|----------|----------|
| `VITE_API_URL` | Required. API origin: `connect-src` gets it and its `wss:` twin (https only, never local) |
| `VITE_CONSOLE_APEX` | Workspace apex baked into the bundle (deep links `https://<slug>.<apex>/…`) |
| `VITE_SENTRY_DSN` | Its ingest origin joins `connect-src` |
| `VITE_POSTHOG_KEY` / `VITE_POSTHOG_HOST` | With a key, the PostHog host joins `connect-src` |
| `DESKTOP_CONNECT_ORIGINS` | Extra https origins, comma or space separated: set the object-storage origin of the signed upload URLs (files service) here, or uploads are blocked in the webview. `*`, `http:`, paths and bare wildcards are refused |
| `DESKTOP_UPDATER_ENDPOINT` + `DESKTOP_UPDATER_PUBKEY` | Both or neither: override the updater endpoint and public key (3D.11 / 3D.12) |

The map provider (CARTO) is a fixed origin in the script. Intercom chat and Google One Tap stay web-only
(the CSP does not allow their scripts); the staging build installs next to production
(`app.academorix.console.staging`).

## Code Signing (🔒 TODO)

### macOS
1. Apple Developer Certificate required
2. Configure `bundle.macOS.signingIdentity`
3. Notarization via `tauri signer sign`

### Windows
1. Code signing certificate required
2. Configure `bundle.windows.certificateThumbprint`
3. Timestamp server: `http://timestamp.digicert.com`

## Resources

- [Production Readiness Checklist](./PRODUCTION_READINESS.md)
- [Tauri Configuration](./src-tauri/tauri.conf.json)
- [Wrangler Configuration](./wrangler.jsonc)
- [Vite Configuration](./vite.config.ts)
