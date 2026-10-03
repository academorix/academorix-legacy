# Staging Environment Guide

Comprehensive guide for setting up, deploying to, and operating the Academorix staging environment.

## Quick Reference

| Aspect | Staging | Production |
|--------|---------|------------|
| Backend URL | `https://staging-api.academorix.app` | `https://api.academorix.app` |
| Console URL | `https://staging.academorix.app` | `https://console.academorix.app` |
| Landing URL | `https://staging-web.academorix.app` | `https://academorix.app` |
| Stripe Mode | Test (`sk_test_`) | Live (`sk_live_`) |
| Database | Separate staging instance | Production instance |
| Emails | Resend test domain | Production domain |
| Mobile | Internal TestFlight / Play Console | App Store / Google Play |
| Users | Internal team + pilot academies | Public users |

## Prerequisites

### Accounts Required

- **Cloudflare** — Workers Paid plan, domain `academorix.app`
- **Apple Developer** — Same App ID: `app.academorix.mobile`
- **EAS/Expo** — Same project: `academorix-mobile`, configure `preview` channel for staging
- **Stripe** — Test account with test API keys
- **Encore Cloud** — Create staging environment in same app
- **Sanity** — Create staging dataset: `staging`
- **PostHog** — Separate staging project (recommended)

### Secrets to Set

All backend secrets set via: `encore secret set --type staging <NAME>`

**Authentication:**
- `BetterAuthSecret` — Generate: `openssl rand -base64 32`
- `PickupCodePepper` — Generate: `openssl rand -base64 32`
- `CalendarTokenEncryptionKey` — Generate: `openssl rand -base64 32`

**OAuth (test credentials):**
- `GoogleClientSecret`, `AppleClientSecret`, `MicrosoftClientSecret` — From test OAuth apps

**Payments:**
- `StripeSecretKey` — Use test key: `sk_test_...`
- `StripeWebhookSecret` — From Stripe test mode webhook
- `StripeConnectWebhookSecret` — If using Connect

**Communication & Integrations:**
- `ResendApiKey` — Test API key: `re_...`
- `FootbarClientSecret`, `FootbarTokenEncryptionKey`, `FootbarWebhookPathToken` — Test credentials
- `ExpoAccessToken` — From Expo settings
- `SanityApiToken`, `SanityWebhookSecret` — Staging dataset credentials

## Environment Configuration

### Backend (Encore staging)

```json
{
  "id": "academorix-backend-xff2",
  "environments": {
    "staging": {
      "database": { "instances": 1, "type": "small" },
      "cache": { "instances": 1 },
      "monitoring": { "enabled": true }
    }
  },
  "global_cors": {
    "allow_headers": ["Idempotency-Key", "X-Scope-Path", "X-Request-Id"],
    "allow_origins_with_credentials": [
      "http://localhost:5173",
      "http://localhost:5174",
      "https://staging.academorix.app",
      "https://staging-web.academorix.app",
      "https://*.academorix.app"
    ]
  }
}
```

### Frontend (Cloudflare Workers)

**Console (`apps/console/wrangler.toml`):**
```toml
[env.staging]
name = "academorix-console-staging"
route = "staging.academorix.app/*"
vars = { ENVIRONMENT = "staging" }
```

**Landing (`apps/web/wrangler.toml`):**
```toml
[env.staging]
name = "academorix-web-staging"
route = "staging-web.academorix.app/*"
vars = { ENVIRONMENT = "staging", SANITY_DATASET = "staging" }
```

### Mobile (EAS)

**`apps/mobile/eas.json`:**
```json
{
  "build": {
    "staging": {
      "extends": "base",
      "distribution": "internal",
      "channel": "staging",
      "environment": "preview",
      "env": {
        "EXPO_PUBLIC_APP_ENV": "staging",
        "EXPO_PUBLIC_API_URL": "https://staging-api.academorix.app"
      }
    }
  }
}
```

## Deployment Sequence

### Phase 1: Backend (60–90 min)

1. **Set all secrets in Encore**
   ```bash
   cd services
   encore secret set --type staging BetterAuthSecret
   # ... (repeat for all secrets listed above)
   ```

2. **Deploy to Encore Cloud**
   ```bash
   git add . && git commit -m "chore: staging deployment"
   git push origin main  # Auto-deploys
   # OR: encore deploy --env staging
   ```

3. **Verify backend health**
   ```bash
   curl https://staging-api.academorix.app/health
   # Expected: {"status":"ok"}
   ```

### Phase 2: CMS (20–30 min)

1. **Create staging dataset**
   ```bash
   npx sanity dataset create staging
   ```

2. **Import content**
   ```bash
   cd apps/studio && node scripts/import-landing.mjs
   # Select staging dataset when prompted
   ```

### Phase 3: Frontend (30–45 min)

1. **Deploy console**
   ```bash
   cd apps/console
   pnpm build:staging
   wrangler deploy --env staging
   ```

2. **Deploy landing**
   ```bash
   cd apps/web
   pnpm build:cf
   wrangler deploy --env staging
   ```

### Phase 4: Mobile (60–120 min)

1. **Set EAS secrets**
   ```bash
   cd apps/mobile
   eas secret:set EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY "pk_test_..."
   ```

2. **Build and submit**
   ```bash
   eas build --platform ios --profile staging --wait
   eas build --platform android --profile staging --wait
   eas submit --platform ios --profile staging --latest
   ```

## Verification Checklist

### Backend

- [ ] API responds: `curl https://staging-api.academorix.app/health` → `{"status":"ok"}`
- [ ] Auth login works: can create test user via identity endpoint
- [ ] Database connected: migrations applied, no errors in logs
- [ ] Redis operational: cache health check passes
- [ ] All services healthy: `encore logs --env staging | grep -i error` shows no critical errors

### Frontend

- [ ] Console loads: `https://staging.academorix.app` → login screen appears
- [ ] Landing renders: `https://staging-web.academorix.app` → content from Sanity shows
- [ ] Both responsive on mobile, no console errors, RTL/theme toggles work

### Mobile

- [ ] TestFlight internal build installs
- [ ] App launches, login works with test credentials
- [ ] Navigation functional, offline mode operational
- [ ] Push notifications receive

## Operations

### Log Access

```bash
# Backend logs
encore logs --env staging
encore logs --env staging --service identity

# Cloudflare Workers logs
wrangler tail --env staging
```

### Database Access

```bash
# Connect to staging database
encore db shell --env staging

# Run migrations
encore db migrate --env staging

# Create backup
encore db backup --env staging
```

### Secrets Management

```bash
# List all secrets
encore secret list --type staging

# Update a secret
encore secret set --type staging <NAME>

# Cloudflare secrets
wrangler secret list --env staging

# EAS secrets
eas secret:list --environment preview
eas secret:set <NAME> <VALUE> --environment preview
```

### Monitoring

- **Encore Dashboard**: https://encore.dev/apps/academorix-backend-xff2/environments/staging
- **Cloudflare Dashboard**: https://dash.cloudflare.com
- **PostHog**: https://app.posthog.com/project/[staging-project-id]
- **Logs**: `encore logs --env staging`, `wrangler tail --env staging`

## Rollback Procedures

### Backend

```bash
# Rollback to previous deployment
encore deployment list --env staging
encore deployment rollback <previous-deployment-id>

# Or revert Git commit
git revert <commit-hash>
git push origin main
```

### Frontend

```bash
# Console
cd apps/console && wrangler rollback --env staging

# Landing
cd apps/web && wrangler rollback --env staging
```

### Mobile

```bash
# Install previous build from TestFlight
# Or rebuild from previous commit
git checkout <previous-tag>
eas build --platform all --profile staging
```

## Testing Checklist

### Functional Testing

- **Authentication** — Email/password login, password reset, session expiry, logout
- **Core Workflows** — Create athlete, schedule session, record attendance, process payment, send notification
- **Multi-tenant Isolation** — Create second academy, verify data isolation, test grants
- **Safety Features** — Medical card access logging, pickup codes, safeguarding case creation
- **Mobile-Specific** — Offline mode, push notifications, camera/photo upload

### Performance Testing

```bash
# Backend response time
curl -w "@curl-format.txt" -o /dev/null -s https://staging-api.academorix.app/health

# Frontend load time (Lighthouse)
lighthouse https://staging.academorix.app --output html

# Database query performance
encore db shell --env staging
\timing on
SELECT * FROM athletes LIMIT 100;
```

## Troubleshooting

### Backend won't start

1. Check logs: `encore logs --env staging`
2. Verify secrets: `encore secret list --type staging`
3. Check database connection
4. Verify all migrations applied

### Frontend build fails

1. Check Node version: `node --version` (must be ≥22.12)
2. Check pnpm version: `pnpm --version` (must be 10.12.4)
3. Clear cache: `pnpm store prune`
4. Reinstall: `rm -rf node_modules && pnpm install`

### Mobile build fails

1. Check credentials: `eas credentials`
2. Verify secrets: `eas secret:list --environment preview`
3. Check build logs in EAS dashboard
4. Verify `app.json` / `app.config.js`

## Post-Deployment

1. Monitor logs for 1 hour
2. Test all critical flows against staging
3. Notify team: `#staging-deploys` Slack channel
4. Document any issues encountered
5. Plan next phase: pilot user testing or production deployment

## Timeline

- **Total staging setup**: ~3–4 hours (after backend is compiling cleanly)
- **Team size**: 1–2 engineers
- **Before staging**: Entity imports fixed, backend TypeScript passes

## Next Steps

After successful staging deployment:

1. Monitor for 48 hours
2. Run full test suite against staging
3. Invite pilot users to staging
4. Collect feedback and iterate
5. Plan production deployment (see `docs/ROLLBACK_PLAN.md`)
