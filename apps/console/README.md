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

### Sign-in (backlog 3D.4, ADR 0022)

- The session is a Better Auth **bearer token in the OS keychain** (Rust `keyring`, `src-tauri/src/auth.rs`), never a cookie, `localStorage` or a URL. The webview sends the same short-lived JWT as the mobile app. Realtime streams go through `tauri-plugin-websocket` (it can send the `Authorization` header).
- **Sign-in runs in the system browser** (passkeys, OAuth and SSO differ per webview: WKWebView, WebView2, WebKitGTK): the app opens `/desktop/authorize?challenge=…&state=…`, the page signs in with any web method and returns `academorix://auth/callback?code=…&state=…`; the app exchanges code + PKCE verifier (kept in memory) for its own session (`/identity/desktop/exchange`). The code is single use and lasts 60 s.
- Dev: `pnpm tauri:dev` opens `http://localhost:3200/desktop/authorize` (local Encore API). The deep link needs the app installed (`pnpm tauri:build`) on Windows / Linux; on macOS the dev build registers it only when bundled.
- Linux needs a Secret Service (GNOME Keyring, KWallet); without one the person stays signed in until they quit.
- Console build for another domain: set `ACADEMORIX_CONSOLE_APEXES` (comma list) when compiling the Rust side so the browser opener accepts its hosts.

### Auto-Update

- Endpoint: `https://releases.academorix.app/console/{{target}}/{{arch}}/{{current_version}}`
- Code signing required for macOS/Windows (🔒 certificate needed)

### Window State

- Position/size remembered
- Restored on launch

### Single Instance

- Prevents multiple windows
- Focuses existing on second launch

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
