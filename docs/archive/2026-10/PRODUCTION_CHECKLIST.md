# Academorix Production Launch Checklist

**Last updated**: 2026-09-30

---

## PHASE 1: PRE-DEPLOYMENT (Week 1-2)

### 🔧 Code Fixes

- [ ] **Fix backend TypeScript errors** ⏱️ 2-3 days
  - [ ] Safety service entity types
  - [ ] Structure service entity types
  - [ ] Scheduling service entity types
  - [ ] Run `cd services && pnpm typecheck` until clean
  - [ ] Fix isolation test imports

- [ ] **Verify all builds**
  ```bash
  cd packages/domain && pnpm test          # Must pass: 588 tests
  cd packages/api && pnpm test             # Must pass: 423 tests
  cd apps/mobile && pnpm typecheck        # Must pass: 0 errors
  cd apps/console && pnpm typecheck       # Must pass: 0 errors
  cd apps/console && pnpm build:prod      # Must succeed
  ```

### 🐳 Docker Setup (Local Testing)

- [ ] **Start Docker Desktop**
- [ ] **Run backend tests**
  ```bash
  cd services
  pnpm test                                # Requires PostgreSQL container
  ```

- [ ] **Run seed data**
  ```bash
  cd services
  pnpm seed:dev                            # Loads demo world
  ```

- [ ] **Verify Encore locally**
  ```bash
  cd services
  encore run                               # Backend API server
  ```

### 🔐 Account Setup 🔒 NEEDS HUMAN

- [ ] **Cloudflare account**
  - [ ] Create account
  - [ ] Add payment method (Workers Paid plan)
  - [ ] Add domain `academorix.app`
  - [ ] Configure wildcard `*.academorix.app`

- [ ] **Expo (EAS) account**
  - [ ] Create account
  - [ ] Create project: `academorix-mobile`
  - [ ] Configure team/billing

- [ ] **Apple Developer account**
  - [ ] Enroll ($99/year)
  - [ ] Create App ID: `app.academorix.mobile`
  - [ ] Create development/distribution certificates
  - [ ] Create provisioning profiles

- [ ] **Google Play Console**
  - [ ] Create account ($25 one-time)
  - [ ] Create app: `Academorix`
  - [ ] Configure app signing

- [ ] **Stripe account**
  - [ ] Create account
  - [ ] Complete business verification
  - [ ] Switch to live mode
  - [ ] Note: UAE/KSA support confirmed

- [ ] **Resend account**
  - [ ] Create account
  - [ ] Verify domain: `academorix.app`
  - [ ] Configure DNS records

- [ ] **PostHog account**
  - [ ] Create project: `Academorix Production`
  - [ ] Note project API key

- [ ] **Footbar developer account**
  - [ ] Create app: `Academorix`
  - [ ] Scope: `read_from_trackers` (fleet mode)
  - [ ] Note client ID/secret

---

## PHASE 2: SECRET CONFIGURATION 🔒

### Backend Secrets (Encore)

Set in Encore dashboard or via CLI:

```bash
# Auth
encore secret set BetterAuthSecret          # Random: 32+ chars
encore secret set GoogleClientSecret        # From Google OAuth app
encore secret set AppleClientSecret         # From Apple
encore secret set MicrosoftClientSecret     # From Azure AD

# Email
encore secret set ResendApiKey              # From Resend dashboard

# Payments
encore secret set StripeSecretKey          # sk_live_...
encore secret set StripeWebhookSecret      # From Stripe webhook

# Integrations
encore secret set FootbarClientSecret      # From Footbar app
encore secret set FootbarWebhookToken      # Random unguessable token
encore secret set GoogleCalendarClientSecret
encore secret set MicrosoftGraphClientSecret

# CMS
encore secret set SanityApiToken           # Write token (backend)
encore secret set SanityWebhookSecret      # For revalidate webhook
```

### Frontend Environment Variables

Create `.env.production` files:

**Mobile (`apps/mobile/.env.production`):**
```bash
EXPO_PUBLIC_API_URL=https://api.academorix.app
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_live_...
EXPO_PUBLIC_POSTHOG_KEY=phc_prod_...
```

**Console (`apps/console/.env.production`):**
```bash
VITE_API_URL=https://api.academorix.app
VITE_API_MODE=http
VITE_POSTHOG_KEY=phc_prod_...
```

**Landing (`apps/web/.env.production`):**
```bash
SANITY_PROJECT_ID=8h1qe8ww
SANITY_DATASET=production
SANITY_API_READ_TOKEN=<from Sanity>
SANITY_REVALIDATE_SECRET=<webhook secret>
RESEND_API_KEY=re_...
```

### CI/CD Secrets (GitHub Actions)

Configure in repository settings:

```yaml
# Vault secrets (Infisical/OIDC)
VAULT_CLIENT_ID
VAULT_CLIENT_SECRET

# Expo
EXPO_TOKEN

# Cloudflare
CLOUDFLARE_API_TOKEN
CLOUDFLARE_ACCOUNT_ID

# Sanity
SANITY_AUTH_TOKEN

# App stores
APP_STORE_CONNECT_API_KEY
APP_STORE_CONNECT_API_KEY_ID
APP_STORE_CONNECT_API_ISSUER_ID
GOOGLE_PLAY_SERVICE_ACCOUNT_JSON
```

---

## PHASE 3: DATABASE SETUP

### Production PostgreSQL

- [ ] **Provision database**
  - Option A: Encore Cloud (automatic)
  - Option B: AWS RDS (manual)
  - Option C: Neon/Supabase (managed)

- [ ] **Configure connection**
  - Encore: Set in `encore.app`
  - Manual: Set `DATABASE_URL` secret

- [ ] **Run migrations**
  ```bash
  cd services
  encore db migrate --env=production
  ```

- [ ] **Create admin user**
  ```bash
  encore run --env=production
  POST /identity/setup
  {
    "email": "admin@academorix.app",
    "password": "...",
    "name": "Admin"
  }
  ```

### Redis (Optional)

- [ ] **Provision Redis** (for caching)
  - Encore: Automatic
  - Manual: Upstash/AWS ElastiCache

---

## PHASE 4: DEPLOYMENT ORDER

### Step 1: Backend Deployment

```bash
# Option A: Encore Cloud (recommended)
cd services
git push encore main

# Option B: Self-hosted Docker
cd services
docker build -t academorix-backend .
docker run -p 8080:8080 academorix-backend
```

**Verify**:
- [ ] `https://api.academorix.app/health` returns 200
- [ ] `GET /identity/me` returns 401 (unauthenticated)
- [ ] Admin login works

### Step 2: Sanity CMS Import

```bash
cd apps/studio
npx sanity deploy                    # Deploy Studio

# Import content
node scripts/import-landing.mjs      # EN content
node scripts/import-arabic.mjs       # AR content (after human approval)
```

**Verify**:
- [ ] Studio URL loads: `https://8h1qe8ww.sanity.studio`
- [ ] Content appears in studio
- [ ] Landing queries succeed

### Step 3: Landing Deployment

```bash
cd apps/web
pnpm build:prod
wrangler deploy                       # Cloudflare Workers
```

**Verify**:
- [ ] `https://academorix.app` loads
- [ ] Sanity content renders
- [ ] Forms submit to Resend
- [ ] `/ar` routes work (after Arabic import)

### Step 4: Console Deployment

```bash
cd apps/console
pnpm build:prod
wrangler deploy                       # Workers static assets
```

**Verify**:
- [ ] `https://console.academorix.app` loads
- [ ] Login redirects to auth
- [ ] Dashboard loads after auth
- [ ] PWA installs on mobile

### Step 5: Mobile Build & Submit

```bash
cd apps/mobile
eas build --platform ios --profile production
eas build --platform android --profile production

# Submit to stores
eas submit --platform ios --latest
eas submit --platform android --latest
```

**Verify**:
- [ ] iOS build succeeds
- [ ] Android build succeeds
- [ ] TestFlight build available
- [ ] Play Console internal track available

---

## PHASE 5: POST-DEPLOYMENT VERIFICATION

### Backend Health Checks

```bash
# API health
curl https://api.academorix.app/health

# Auth flow
curl -X POST https://api.academorix.app/identity/login \
  -d '{"email":"admin@academorix.app","password":"..."}'

# GraphQL/REST endpoints
curl https://api.academorix.app/athletes \
  -H "Authorization: Bearer <token>"
```

### Frontend Smoke Tests

- [ ] **Landing**
  - [ ] Home page loads
  - [ ] Pricing page renders
  - [ ] Contact form submits
  - [ ] Arabic toggle works

- [ ] **Console**
  - [ ] Login redirects to auth
  - [ ] Dashboard loads
  - [ ] Navigation works
  - [ ] Data appears (after real backend)

- [ ] **Mobile**
  - [ ] App launches on device
  - [ ] Login screen appears
  - [ ] Navigation works
  - [ ] Real data loads (after auth)

### Integration Tests

- [ ] **Auth flow**: Email → Password → Dashboard
- [ ] **Payment flow**: Order → Stripe → Success
- [ ] **Email flow**: Notification → Resend → Inbox
- [ ] **Push flow**: Event → APNs → Device

---

## PHASE 6: MONITORING SETUP

### Observability

- [ ] **Logs**: Encore logging or external (Datadog/Sentry)
- [ ] **Metrics**: Encore metrics or Prometheus
- [ ] **Traces**: Encore tracing or Jaeger
- [ ] **Errors**: Sentry integration
- [ ] **Uptime**: StatusCake/Pingdom (status.academorix.app)

### Alerts

- [ ] Error rate > 1%
- [ ] Response time > 500ms
- [ ] Uptime < 99.9%
- [ ] Database connections exhausted
- [ ] Payment failures spike

### Dashboards

- [ ] API response times
- [ ] Database query performance
- [ ] Payment success rate
- [ ] User signups per day
- [ ] Mobile app crashes

---

## PHASE 7: SECURITY HARDENING

### Pre-Launch Checklist

- [ ] All secrets are set (not hardcoded)
- [ ] HTTPS enforced everywhere
- [ ] CORS configured for domains only
- [ ] Rate limiting active
- [ ] SQL injection tested (RLS working)
- [ ] XSS prevention verified
- [ ] CSRF tokens active
- [ ] Auth tokens expire (7 days / 30 days)
- [ ] Password reset flow tested
- [ ] 2FA available

### Compliance

- [ ] Privacy policy published
- [ ] Terms of service published
- [ ] Cookie consent banner active
- [ ] Data retention configured (7y minors / 2y adults)
- [ ] Audit logging active
- [ ] Child data consent forms ready
- [ ] ZATCA e-invoicing configured (KSA)
- [ ] GDPR/PDPL compliance reviewed

---

## PHASE 8: LAUNCH DAY

### Soft Launch (Private Beta)

- [ ] Invite 5-10 pilot academies
- [ ] Monitor error rates for 24h
- [ ] Collect feedback
- [ ] Fix critical bugs
- [ ] Performance tune based on real traffic

### Public Launch

- [ ] Remove invite-only restriction
- [ ] Publish app store listings
- [ ] Enable public registration
- [ ] Announce on social media
- [ ] Monitor for 72h

---

## ROLLBACK PROCEDURES

### Backend Rollback

```bash
# Encore Cloud
encore rollback --env=production <previous-deploy>

# Docker
docker tag academorix-backend:previous academorix-backend:latest
docker-compose up -d
```

### Frontend Rollback

```bash
# Cloudflare Workers
wrangler rollback

# EAS Update
eas update --channel production --branch previous
```

### Database Rollback

```bash
# Restore from backup
pg_restore -d academorix_prod backup.sql

# Or migration rollback
encore db migrate:down --env=production
```

---

## EMERGENCY CONTACTS

**On-call engineer**: <set by team>  
**Status page**: https://status.academorix.app  
**Incident response**: `docs/incident-response.md`

---

## TIMELINE ESTIMATE

| Phase | Duration | Dependencies |
|-------|----------|--------------|
| Code fixes | 2-3 days | TypeScript expertise |
| Account setup | 1-2 days | Human decisions |
| Secret config | 1 day | Secrets from providers |
| Backend deploy | 1 day | Database + secrets |
| Frontend deploy | 1 day | Backend + CDN |
| Mobile build | 2-3 days | App store approval |
| Testing | 2-3 days | All deployed |
| **Total** | **10-15 days** | |

---

**Last updated**: 2026-09-30  
**Next review**: After backend TypeScript fixes
