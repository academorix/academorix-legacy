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

Scope, rules and the build plan: [ADR-0021](../../docs/adr/0021-desktop-app-scope.md) and
[spec 059](../../docs/specs/059-desktop-app/requirements.md). The shell is this console in a native
window plus a short list of things a browser can't do; the manifest declares it as `cap-desktop`
(`figentra.yaml`, custom pipeline). What is built today is only the bare window: the plugins below are
declared in `tauri.conf.json` and wired by backlog row 3D.3.

| Adds over the web console | Row |
| --- | --- |
| Single instance, window state, `academorix://` and console https deep links, auto-update | 3D.3 |
| System-browser sign-in, session token in the OS keychain | 3D.4 |
| App menu, dock / tray badge of pending approvals, native notifications | 3D.6 |
| Front-desk kiosk window, HID scanner input, PIN lock | 3D.7 |
| Native save dialogs and printing | 3D.8 |
| "Can't reach Academorix" banner over the cached shell | 3D.9 |

Everything else stays in the browser (landing, `/download`, parent and athlete views, camera scanning).

### Deep links

`academorix://<console-host>/athletes/123` opens the path in the running app. Only the `academorix`
scheme and the build's console hosts are accepted.

### Front-desk check-in station

`/front-desk/kiosk` (the reception page's "Check-in station" button; its own fullscreen window in the
desktop app, a full page with a Fullscreen button in a browser). Spec 059 R4, ADR-0023.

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

Signed updates from the release host chosen in spec 059 (D-10); the endpoint and public key come from
the build environment. Code signing needs certificates a human sets up (🔒, row 3D.11).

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
