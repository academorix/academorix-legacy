# Academorix Console

The academy management console — a Vite 7 + React Router 7 + Refine 5 SPA wrapped by Tauri v2 for desktop.

## Development

```bash
# Start development server
pnpm dev

# Or with Tauri desktop app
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

# Production build
pnpm tauri:build
```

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
- HeroUI Pro components (charts, MapLibre, agenda, chat) have no named chunk: they land with the routes that import them (Rolldown would pull the core kit into a named chunk, see `vite.config.ts`)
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
- Calendar connect returns to `/settings/calendar` (the backend's `consoleUrl`, `services/platform/service-kit/env-config.ts`).

## Desktop Features (Tauri)

### Deep Links

```
academorix://console.academorix.com/athletes/123
amx-console://athletes/456
```

### Auto-Update

- Endpoint: `https://releases.academorix.app/console/{{target}}/{{arch}}/{{current_version}}`
- Code signing required for macOS/Windows (🔒 certificate needed)

### Window State

- Position/size remembered
- Restored on launch

### Single Instance

- Prevents multiple windows
- Focuses existing on second launch

### Front-desk check-in station

`/front-desk/kiosk` (reception's "Check-in station" button, or the Front desk card on `/apps`): a full
page with a Fullscreen button, for a screen the front desk leaves running. Backlog 3D.7, ADR 0036.
Owner, admin and front desk only, and only while the front-desk module is on.

- **Browser-only for launch.** The desktop app does not offer the station until its shell confines it
  (hides the main and schedule windows, refuses every close but Exit; see
  `DESKTOP-SHELL-REQUEST-STATION.md`). In a browser the address bar is outside the page, so a shared
  screen must run the browser in its kiosk mode (for example Chrome `--kiosk`). The page itself keeps
  the station inside itself: it opens with a replace navigation, a route guard refuses every other
  route, and while a station is open on the device (a flag in `localStorage`) the console's route gate
  sends every route to the station (it sits at the app root, and renders nothing until it knows who
  is signed in, so the sign-up, invite, onboarding, handoff and custom-host routes are held too, matched
  by the signed-in member where no academy is loaded), including a typed address or a new tab. Only a PIN-checked Exit or
  a completed sign-out clears the flag.
- **The station's browser profile is part of its security.** "Forgot the PIN" signs the member out, so
  whatever the browser can sign in with becomes the way back in. The profile must not save the staff
  password, must hold **no Google or Apple session at all** and no UAE PASS session. After a station
  sign-out the sign-in page turns off its automatic sign-ins (One Tap, passkey autofill) and hides the
  Google, Apple and UAE PASS buttons until someone signs in by hand, but it cannot stop a saved password
  being used with one click. Run the station under a **front-desk account, never an owner or admin**, so
  that a way in is at most the front desk's. "Forgot the PIN" appears only after five wrong tries and
  once the first five-minute cooldown has run out.
- **The station holds every console tab of that browser profile** (the flag is shared by the tabs of
  one origin), so it needs its own device or its own browser profile.
- **The "station open" flag is per member, academy and host.** It holds only the member who opened it;
  anyone else signing in on that browser is not sent to the station. A member who may not open the
  station (role, or the front-desk module switched off) sees a page with a Sign out button, so nobody
  is trapped. The flag is in this origin's storage: another console host has none.
- **There is no Schedule window** and no link from the station into the rest of the console.
- **Locked by a PIN.** The first PIN on a device is set by pressing "Check-in station" in the console
  while signed in: that press leaves a 10-minute note, spent when the station mounts (4–8 digits, never a
  repeat or a run). A station that finds no PIN and no note (site data cleared, a bookmark, a typed
  address) signs the member out instead of offering "Set a PIN". After that the station opens locked and
  locks again after 1–15 idle minutes (default 2) or on "Lock now". Five wrong tries lock it for 5
  minutes, the tenth signs the member out; "Forgot the PIN" signs out too, which clears it. Sign-out
  always asks the server first: if it can't be reached the station stays locked and offers "Try again".
  The PIN is a salted PBKDF2 hash in this webview's storage, per member and academy, never sent
  anywhere; not even its length is kept. It keeps a passer-by out; it is not protection against someone
  who can read the disk.
- **The PIN is needed again** to leave the station, to change the PIN or the idle timeout (the current
  PIN first), to release a child at pickup and to report a collector who is not on the list.
- **HID scanner.** A USB / Bluetooth scanner in keyboard mode (end each code with Enter or Tab, no
  prefix): a fast burst of keys is a scan. An athlete's id, display id (`ATH-000123`) or record QR checks
  them in to the session that is arriving or live; a pickup code (six digits or the family app's QR) opens
  the pickup check with the code filled in: a scan never releases a child, the PIN does.
- **Name search** needs a first name and the first letter of the last name ("Sam K"), covers only
  the children expected in today's sessions the member may see, answers "Sam K." and records **Arrived**,
  not Checked in; a scanned card or the staff PIN checks the child in. The server limits it to 30
  searches a minute per session, and the text travels in a POST body.
- **Nothing family-facing leaks.** The screen shows counts and the last outcome (cleared after 10 s),
  never a roster; it reads only the station's own endpoints (counts and ids, no names, photos, pickup
  people or medical flags); session replay and the consent card are off on this route; the page behind
  the lock screen is not rendered; toasts are cleared when it locks.

### Desk scanner (ACA-2792 wave h3)

A screen hears the desk's keyboard-wedge QR or barcode scanner through `useDeskScanner(onScan)`
(`src/lib/use-desk-scanner.ts`), which holds the `BarcodeScanner` port that `createPeripherals`
(`@academorix/peripherals`, platform `web`) hands out, never a driver. The web console has this scanner and PDF
printing (`src/lib/printing.ts`, unchanged) and no other desk hardware: no printer, drawer, terminal or display driver
runs in a browser.

- **Off by default, twice.** The academy's Ops switch `peripherals.barcodeScanner` (off in every environment until a
  Platform Operator turns it on for one academy) and this browser's own setting must both be on. The setting is
  `deviceConfigsSchema` JSON under `localStorage` key `academorix.console.peripherals`, for example
  `{"barcodeScanner":{"enabled":true,"driver":"keystroke"}}`; missing, unreadable or invalid means off. There is no
  setting screen yet: it waits for its board (ui.md, design first).
- **Small and lazy.** The desk hardware home (`src/peripherals/`) is loaded only after the academy's switch is on, in
  its own chunk; no new third-party dependency.
- **One tab owns the scanner.** Every listening tab joins the device owner election (Web Locks, with a
  BroadcastChannel heartbeat where Web Locks are missing; copied from Stackra's coordinator, see
  `src/peripherals/NOTICE`). Only the leader acts on a scan; when it closes or navigates away the next tab takes over.
- **What counts as a scan.** Every key within `keyGapMs` (50 ms by default) of the previous one, `minLength` to
  `maxLength` characters, no control character, ended by Enter. A person typing, held keys, IME composition and
  Ctrl / Meta / Alt never count. Keys are observed, never swallowed, and live in memory for one burst; nothing is
  logged, stored or sent. A pickup code is still checked and spent once by the server.
- **Desktop app.** Inside either desktop shell the browser scanner never runs (`wrong_platform`): the desktop's
  scanner is the HID driver in Electron main (`apps/desktop`).
- **The check-in station keeps its own scanner** (`src/lib/use-scanner.ts`), which is not behind the Ops switch.
  Moving it onto the port would switch station scanning off until both switches are on, so it moves once the device
  setting screen exists.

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
- ⚠️ Automated audits in CI

### Testing

```bash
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
| `VITE_TURNSTILE_SITE_KEY` | set by a human (public key) | Optional: the Cloudflare Turnstile site key (ACA-2430). The sign-up account step and the sign-in link render the widget only when the server asks (`GET /signup/availability` → `captcha`, the platform setting `security.turnstile.enforce`, default off) and load `https://challenges.cloudflare.com/turnstile/v0/api.js` then, never at page load. Server answers "asks" and the build has no key: the form says the step is paused. The matching secret is `TurnstileSecretKey` (backend, set by a human) |
| `VITE_META_PIXEL_ID` / `VITE_GOOGLE_ADS_ID` + `VITE_GOOGLE_ADS_SIGNUP_LABEL` | set by a human | Optional: the sign-up conversion pixels (Meta `CompleteRegistration`, the Google Ads sign-up label), fired once after the academy is created and only with the visitor's Advertising yes from the landing (`amx_ad` cookie), with the server's `conversionEventId` so the platform dedupes (`src/functions/signup-ads.function.ts`, row 20.16). Unset: no pixel; the server-side conversion still runs |
| `VITE_LANDING_URL` | `https://academorix.com` | Marketing site |
| `VITE_CONSOLE_APEX` | `academorix.com` | Optional: base domain of workspace hosts (`<slug>.<apex>`); defaults per `VITE_APP_ENV` (staging: none until it has its own domain). Must match the Worker's `APEX` var in `wrangler.jsonc` |
| `VITE_APP_LINK_URL` | `https://go.academorix.com/app` | Optional: the app smart link in the onboarding QR; defaults to the landing's `/app` |
| `VITE_SITES_APEX` | `academorix.site` | Optional: base domain of academy websites (`<slug>.<apex>`; an apex starting with `-` joins the slug into one label, staging's `-sites-staging.academorix.com` → `<slug>-sites-staging.academorix.com`); the Website editor's live preview frames the academy's own site there. Set per environment by `packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh` (staging `-sites-staging.academorix.com`, staging-aws `sites.academorix.online`, production `academorix.site`; dev and previews none). Must match `envConfig().sites.apex`. Unset (and no origin below): the editor says the preview isn't set up |
| `VITE_SITES_PREVIEW_ORIGIN` | `http://localhost:3010` | Optional: one explicit site origin for the preview, for local work; wins over `VITE_SITES_APEX` |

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

GitHub Actions workflows:

1. **`console-size.yml`** — Bundle size budget (< 1.5MB gzip)
2. **`console-a11y.yml`** — Accessibility audit (axe-core)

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

## Code Signing

macOS (Developer ID + notarisation) and Windows signing: `src-tauri/README.md` → "Updater signing"; open work is
`cbc6fc6270:docs/history/REMAINING-TASKS.md` row 3D.11.

## Resources

- [Tauri Configuration](./src-tauri/tauri.conf.json)
- [Wrangler Configuration](./wrangler.jsonc)
- [Vite Configuration](./vite.config.ts)
