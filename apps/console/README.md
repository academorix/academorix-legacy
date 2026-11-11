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

`/front-desk/kiosk` (reception's "Check-in station" button, or the Front desk card on `/apps`): its own
fullscreen window in the desktop app, a full page with a Fullscreen button in a browser. Backlog 3D.7,
ADR 0036. Owner, admin and front desk only, and only while the front-desk module is on.

- **Locked by a PIN.** The first time on a device the member chooses 4–8 digits (never a repeat or a
  run); after that the station opens locked and locks again after 1–15 idle minutes (default 2) or on
  "Lock now". Five wrong tries lock it for 5 minutes, the tenth signs the member out; "Forgot the PIN"
  signs out, which clears it. The PIN is a salted PBKDF2 hash in this webview's storage, per member and
  academy, never sent anywhere; not even its length is kept. It keeps a passer-by out; it is not
  protection against someone who can read the disk.
- **HID scanner.** A USB / Bluetooth scanner in keyboard mode (end each code with Enter or Tab, no
  prefix): a fast burst of keys is a scan. An athlete's id, display id (`ATH-000123`) or record QR checks
  them in to the session that is arriving or live; a pickup code (six digits or the family app's QR) opens
  the desk's pickup check with the code filled in: a scan never releases a child. Anything else says
  so and changes nothing. A name search covers the athlete without a card.
- **Nothing family-facing leaks.** The screen shows counts and the last outcome (cleared after 10 s),
  never a roster; session replay and the consent card are off on this route; the page behind the lock
  screen is not rendered.
- **Schedule beside it.** "Schedule window" opens the schedule in its own window (desktop) or a named
  tab (browser); reception has the same two buttons.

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
| `VITE_META_PIXEL_ID` / `VITE_GOOGLE_ADS_ID` + `VITE_GOOGLE_ADS_SIGNUP_LABEL` | set by a human | Optional: the sign-up conversion pixels (Meta `CompleteRegistration`, the Google Ads sign-up label), fired once after the academy is created and only with the visitor's Advertising yes from the landing (`amx_ad` cookie), with the server's `conversionEventId` so the platform dedupes (`src/lib/signup-ads.ts`, row 20.16). Unset: no pixel; the server-side conversion still runs |
| `VITE_LANDING_URL` | `https://academorix.com` | Marketing site |
| `VITE_CONSOLE_APEX` | `academorix.com` | Optional: base domain of workspace hosts (`<slug>.<apex>`); defaults per `VITE_APP_ENV` (staging: none until it has its own domain). Must match the Worker's `APEX` var in `wrangler.jsonc` |
| `VITE_APP_LINK_URL` | `https://go.academorix.com/app` | Optional: the app smart link in the onboarding QR; defaults to the landing's `/app` |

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
`REMAINING-TASKS.md` row 3D.11.

## Resources

- [Production Readiness Checklist](./PRODUCTION_READINESS.md)
- [Tauri Configuration](./src-tauri/tauri.conf.json)
- [Wrangler Configuration](./wrangler.jsonc)
- [Vite Configuration](./vite.config.ts)
