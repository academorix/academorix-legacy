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

### HTTP Mode (Production)

Set environment variables:

```bash
VITE_APP_ENV=production
VITE_API_MODE=http
VITE_API_URL=https://api.academorix.app
VITE_COOKIE_DOMAIN=.academorix.com
VITE_LANDING_URL=https://academorix.com
```

Build behavior:

- `__FIXTURES__=false` — Fixture code stripped
- Strict mode — no fallback to demo data
- Better Auth cookie session (`credentials: "include"`)

### Fixture Mode (Development)

Default mode runs on in-memory fixture adapter:

- Demo accounts: `reem@elite.academy`, `hessa@elite.academy`
- Elite Sports Academy demo tenant
- No backend required

## Desktop Features (Tauri)

### Deep Links

```
academorix://app.academorix.com/athletes/123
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

- `app.academorix.com` — Production
- `staging-app.academorix.com` — Staging
- SPA fallback enabled
- PWA manifest auto-generated

### Environment Variables

Production builds require:

| Variable | Example | Description |
|----------|---------|-------------|
| `VITE_APP_ENV` | `production` | Build mode |
| `VITE_API_MODE` | `http` | Backend adapter |
| `VITE_API_URL` | `https://api.academorix.app` | API origin |
| `VITE_COOKIE_DOMAIN` | `.academorix.com` | Cookie scope |
| `VITE_LANDING_URL` | `https://academorix.com` | Marketing site |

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
connect-src 'self' https://*.academorix.app wss://*.academorix.app;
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
4. **No fixture code** — Stripped in production builds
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
