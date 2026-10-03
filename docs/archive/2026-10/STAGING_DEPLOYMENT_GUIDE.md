# Staging Deployment Guide

**Purpose**: Complete staging environment setup and deployment  
**Environment**: `staging` (pre-production testing)  
**Prerequisites**: Entity imports fixed, backend compiles cleanly  
**Time to deployment**: ~2-3 hours (after prerequisites met)

---

## STAGING VS PRODUCTION

### Key Differences

| Aspect | Staging | Production |
|--------|---------|------------|
| **Backend URL** | `https://staging-api.academorix.app` | `https://api.academorix.app` |
| **Console URL** | `https://staging.academorix.app` | `https://console.academorix.app` |
| **Landing URL** | `https://staging-web.academorix.app` | `https://academorix.app` |
| **Stripe Mode** | Test mode (`sk_test_`) | Live mode (`sk_live_`) |
| **Database** | Separate staging instance | Production instance |
| **Emails** | Resend test domain | Production domain |
| **Mobile** | Internal TestFlight / Play Console internal | App Store / Google Play |
| **Users** | Internal team + pilot academies | Public users |

---

## PART 1: STAGING PREREQUISITES

### Task 1.1: Accounts Checklist

Create/verify these accounts exist:

- [ ] **Cloudflare account** (can reuse production account)
  - [ ] Workers Paid plan (staging uses same resources)
  - [ ] Domain `academorix.app` added
  
- [ ] **Apple Developer account** (can reuse production account)
  - [ ] Same App ID: `app.academorix.mobile`
  - [ ] Separate provisioning profile for staging (optional)
  
- [ ] **EAS/Expo account** (can reuse production account)
  - [ ] Same project: `academorix-mobile`
  - [ ] Configure `preview` channel for staging builds
  
- [ ] **Stripe test account**
  - [ ] Use existing Stripe account
  - [ ] Ensure test mode is active
  - [ ] Verify test API keys work
  
- [ ] **Encore Cloud account** (can reuse production account)
  - [ ] Create staging environment in same app
  
- [ ] **Sanity project** (reuse existing)
  - [ ] Project ID: `8h1qe8ww`
  - [ ] Create staging dataset: `staging`
  
- [ ] **PostHog project**
  - [ ] Create separate staging project (recommended)
  - [ ] Or use same project with environment tags

### Task 1.2: Document Secrets Needed

#### Backend Secrets (Encore staging environment)

Set via: `encore secret set --type staging <NAME>`

**Authentication:**
- [ ] `BetterAuthSecret` - Generate: `openssl rand -base64 32`
- [ ] `PickupCodePepper` - Generate: `openssl rand -base64 32`
- [ ] `CalendarTokenEncryptionKey` - Generate: `openssl rand -base64 32`

**OAuth (test credentials):**
- [ ] `GoogleClientSecret` - From Google Cloud Console (test OAuth app)
- [ ] `AppleClientSecret` - From Apple Developer Portal
- [ ] `MicrosoftClientSecret` - From Azure Portal (test app registration)

**Payments:**
- [ ] `StripeSecretKey` - Use test key: `sk_test_...`
- [ ] `StripeWebhookSecret` - From Stripe test mode webhook
- [ ] `StripeConnectWebhookSecret` - If using Connect

**Communication:**
- [ ] `ResendApiKey` - Create test API key: `re_...`

**Integrations:**
- [ ] `FootbarClientSecret` - Test credentials from Footbar (optional)
- [ ] `FootbarTokenEncryptionKey` - Generate: `openssl rand -base64 32` (optional)
- [ ] `FootbarWebhookPathToken` - Generate random token (optional)

**Notifications:**
- [ ] `ExpoAccessToken` - From Expo settings

**CMS:**
- [ ] `SanityApiToken` - Read token from Sanity project (staging dataset)
- [ ] `SanityWebhookSecret` - Generate: `openssl rand -base64 32`

#### Frontend Secrets (Cloudflare Workers)

Set via: `wrangler secret put <NAME> --env staging`

**Console:**
- [ ] `VITE_POSTHOG_KEY` - Staging PostHog key

**Landing:**
- [ ] `SANITY_API_READ_TOKEN` - Read token for staging dataset
- [ ] `SANITY_REVALIDATE_SECRET` - Webhook secret (same as backend)

#### Mobile Secrets (EAS)

Set via: `eas secret:set <NAME> <VALUE> --environment preview`

- [ ] `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` - Test key: `pk_test_...`
- [ ] `EXPO_PUBLIC_POSTHOG_KEY` - Staging PostHog key

---

## PART 2: STAGING ENVIRONMENT SETUP

### Task 2.1: Environment Variables Template

Create `.env.staging` (template - do not commit actual values):

```bash
# =============================================================================
# Backend Services (Encore staging)
# =============================================================================

# Encore environment type
ENCO_ENV=staging

# Database (provided by Encore Cloud automatically)
# DATABASE_URL=[from Encore - automatic]

# Redis (provided by Encore Cloud automatically)
# REDIS_URL=[from Encore - automatic]

# =============================================================================
# Frontend Apps
# =============================================================================

# Console staging
VITE_APP_ENV=staging
VITE_API_MODE=http
VITE_API_URL=https://staging-api.academorix.app
VITE_COOKIE_DOMAIN=staging.academorix.app
VITE_LANDING_URL=https://staging-web.academorix.app

# Landing staging
SANITY_PROJECT_ID=8h1qe8ww
SANITY_DATASET=staging

# Mobile staging
EXPO_PUBLIC_APP_ENV=staging
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_API_URL=https://staging-api.academorix.app

# =============================================================================
# NOT SECRET - Public configuration
# =============================================================================

# Stripe (test mode)
VITE_STRIPE_PUBLISHABLE_KEY=pk_test_...
EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...

# PostHog (staging project)
VITE_POSTHOG_KEY=phc_staging_...
EXPO_PUBLIC_POSTHOG_KEY=phc_staging_...

# OAuth client IDs (test apps)
VITE_GOOGLE_CLIENT_ID=[test-oauth-client-id].apps.googleusercontent.com
VITE_APPLE_CLIENT_ID=com.academorix.staging
VITE_MICROSOFT_CLIENT_ID=[test-client-id]
VITE_FOOTBAR_CLIENT_ID=[test-client-id]
```

### Task 2.2: Encore Configuration

Update `services/encore.app`:

```json
{
  "$schema": "https://encore.dev/schemas/appfile.schema.json",
  "id": "academorix-backend-xff2",
  "lang": "typescript",
  "environments": {
    "staging": {
      "database": {
        "instances": 1,
        "type": "small"
      },
      "cache": {
        "instances": 1
      },
      "monitoring": {
        "enabled": true
      }
    },
    "production": {
      "database": {
        "instances": 2,
        "type": "medium"
      },
      "cache": {
        "instances": 2
      },
      "monitoring": {
        "enabled": true
      }
    }
  },
  "global_cors": {
    "allow_headers": ["Idempotency-Key", "X-Scope-Path", "X-Request-Id"],
    "expose_headers": ["X-Request-Id", "set-auth-token"],
    "allow_origins_with_credentials": [
      "http://localhost:5173",
      "http://localhost:5174",
      "http://localhost:3200",
      "http://localhost:3000",
      "https://staging.academorix.app",
      "https://staging-web.academorix.app",
      "https://console.academorix.app",
      "https://academorix.app",
      "https://*.academorix.app"
    ]
  }
}
```

### Task 2.3: Cloudflare Workers Configuration

Create `apps/console/wrangler.toml`:

```toml
name = "academorix-console"
compatibility_date = "2024-09-23"

[site]
bucket = "./dist"

[env.staging]
name = "academorix-console-staging"
route = "staging.academorix.app/*"
vars = { ENVIRONMENT = "staging" }

[env.production]
name = "academorix-console"
route = "console.academorix.app/*"
vars = { ENVIRONMENT = "production" }
```

Create `apps/web/wrangler.toml`:

```toml
name = "academorix-web"
compatibility_date = "2024-09-23"

[site]
bucket = ".worker-next"

[env.staging]
name = "academorix-web-staging"
route = "staging-web.academorix.app/*"
vars = { ENVIRONMENT = "staging" }
vars.SANITY_DATASET = "staging"

[env.production]
name = "academorix-web"
route = "academorix.app/*"
vars = { ENVIRONMENT = "production" }
vars.SANITY_DATASET = "production"
```

### Task 2.4: EAS Configuration

Update `apps/mobile/eas.json`:

```json
{
  "cli": {
    "version": ">= 16.0.0",
    "appVersionSource": "remote"
  },
  "build": {
    "base": {
      "pnpm": "10.12.4"
    },
    "development": {
      "extends": "base",
      "developmentClient": true,
      "distribution": "internal",
      "channel": "development",
      "environment": "development",
      "ios": {
        "simulator": true
      }
    },
    "staging": {
      "extends": "base",
      "distribution": "internal",
      "channel": "staging",
      "environment": "preview",
      "env": {
        "EXPO_PUBLIC_APP_ENV": "staging",
        "EXPO_PUBLIC_API_MODE": "http",
        "EXPO_PUBLIC_API_URL": "https://staging-api.academorix.app"
      },
      "ios": {
        "simulator": false,
        "resourceClass": "m1-medium"
      },
      "android": {
        "buildType": "apk"
      }
    },
    "production": {
      "extends": "base",
      "autoIncrement": true,
      "channel": "production",
      "environment": "production",
      "env": {
        "EXPO_PUBLIC_APP_ENV": "production",
        "EXPO_PUBLIC_API_MODE": "http",
        "EXPO_PUBLIC_API_URL": "https://api.academorix.app"
      }
    }
  },
  "submit": {
    "staging": {
      "ios": {
        "appleTeamId": "[YOUR_TEAM_ID]"
      },
      "android": {
        "track": "internal"
      }
    },
    "production": {
      "ios": {},
      "android": {
        "track": "production",
        "releaseStatus": "draft"
      }
    }
  }
}
```

---

## PART 3: STAGING DEPLOYMENT STEPS

### Task 3.1: Backend Deployment

#### Step 3.1.1: Set All Secrets in Encore

```bash
cd services

# Authentication secrets
echo -n "$(openssl rand -base64 32)" | encore secret set --type staging BetterAuthSecret
echo -n "$(openssl rand -base64 32)" | encore secret set --type staging PickupCodePepper
echo -n "$(openssl rand -base64 32)" | encore secret set --type staging CalendarTokenEncryptionKey

# OAuth secrets (paste values when prompted)
encore secret set --type staging GoogleClientSecret
encore secret set --type staging AppleClientSecret
encore secret set --type staging MicrosoftClientSecret

# Payment secrets (test mode)
encore secret set --type staging StripeSecretKey
# Enter: sk_test_...
encore secret set --type staging StripeWebhookSecret
# Enter: whsec_...

# Email
encore secret set --type staging ResendApiKey
# Enter: re_...

# Push notifications
encore secret set --type staging ExpoAccessToken

# CMS
encore secret set --type staging SanityApiToken
encore secret set --type staging SanityWebhookSecret

# Integrations (optional)
encore secret set --type staging FootbarClientSecret
encore secret set --type staging FootbarTokenEncryptionKey
encore secret set --type staging FootbarWebhookPathToken
```

#### Step 3.1.2: Deploy to Encore Cloud

```bash
cd services

# Create staging environment (first time only)
encore app create

# Deploy to staging
git add .
git commit -m "chore: staging deployment"
git push origin main
# Encore auto-deploys from main branch

# Or manual deploy:
encore deploy --env staging

# Monitor deployment
encore logs --env staging
```

#### Step 3.1.3: Verify Backend Health

```bash
# Health check
curl https://staging-api.academorix.app/health
# Expected: {"status":"ok"}

# Auth check (should return 401)
curl https://staging-api.academorix.app/identity/me
# Expected: {"error":"unauthenticated"}

# Create test admin user
curl -X POST https://staging-api.academorix.app/identity/setup \
  -H "Content-Type: application/json" \
  -d '{
    "email": "admin-staging@academorix.app",
    "password": "change-me-immediately",
    "name": "Staging Admin"
  }'
```

### Task 3.2: Frontend Deployment

#### Step 3.2.1: Deploy Console

```bash
cd apps/console

# Build for staging
pnpm build:staging

# Create wrangler.toml if not exists
cat > wrangler.toml << EOF
name = "academorix-console"
compatibility_date = "2024-09-23"

[site]
bucket = "./dist"

[env.staging]
name = "academorix-console-staging"
route = "staging.academorix.app/*"
vars = { ENVIRONMENT = "staging" }
EOF

# Set secrets
wrangler secret put VITE_POSTHOG_KEY --env staging
# Enter staging PostHog key

# Deploy to Cloudflare
wrangler deploy --env staging

# Verify
curl https://staging.academorix.app
# Expected: HTML response
```

#### Step 3.2.2: Deploy Landing

```bash
cd apps/web

# Create Sanity staging dataset (first time only)
npx sanity dataset create staging

# Import content to staging dataset
cd ../../apps/studio
node scripts/import-landing.mjs
# When prompted, select staging dataset

# Return to web app
cd ../web

# Build for Cloudflare Workers
pnpm build:cf

# Create wrangler.toml if not exists
cat > wrangler.toml << EOF
name = "academorix-web"
compatibility_date = "2024-09-23"

[site]
bucket = ".worker-next"

[env.staging]
name = "academorix-web-staging"
route = "staging-web.academorix.app/*"
vars = { ENVIRONMENT = "staging", SANITY_DATASET = "staging" }
EOF

# Set secrets
wrangler secret put SANITY_API_READ_TOKEN --env staging
wrangler secret put SANITY_REVALIDATE_SECRET --env staging

# Deploy to Cloudflare
wrangler deploy --env staging

# Verify
curl https://staging-web.academorix.app
# Expected: HTML response with Sanity content
```

### Task 3.3: Mobile Deployment

#### Step 3.3.1: Configure EAS Credentials

```bash
cd apps/mobile

# Configure EAS project (first time only)
eas build:configure

# Verify staging profile exists in eas.json
```

#### Step 3.3.2: Set Mobile Secrets

```bash
cd apps/mobile

# Set secrets for staging environment
eas secret:set EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY "pk_test_..." --environment preview
eas secret:set EXPO_PUBLIC_POSTHOG_KEY "phc_staging_..." --environment preview
```

#### Step 3.3.3: Build Staging Apps

```bash
cd apps/mobile

# iOS staging build (for TestFlight internal)
eas build --platform ios --profile staging --non-interactive --wait

# Android staging build (APK for testing)
eas build --platform android --profile staging --non-interactive --wait

# Submit iOS to TestFlight (internal testers)
eas submit --platform ios --profile staging --latest --non-interactive

# Android APK can be downloaded from EAS dashboard
```

---

## PART 4: VERIFICATION CHECKLIST

### Task 4.1: Backend Verification

Run these checks after backend deployment:

```bash
# 1. API responds
curl https://staging-api.academorix.app/health
# ✅ Returns: {"status":"ok"}

# 2. Health check passes
curl -s https://staging-api.academorix.app/health | jq '.status'
# ✅ Output: "ok"

# 3. Auth flow works
curl -X POST https://staging-api.academorix.app/identity/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin-staging@academorix.app","password":"change-me-immediately"}'
# ✅ Returns session token

# 4. Database connected (any endpoint requiring DB)
curl https://staging-api.academorix.app/health/db \
  -H "Authorization: Bearer <token>"
# ✅ Returns database status

# 5. Redis connected (if using)
curl https://staging-api.academorix.app/health/cache \
  -H "Authorization: Bearer <token>"
# ✅ Returns cache status

# 6. All services healthy
encore logs --env staging | grep -i error
# ✅ No critical errors

# 7. Database migrations applied
encore db list --env staging
# ✅ All migrations show as applied
```

**Checklist:**

- [ ] API responds at staging URL
- [ ] Health check passes
- [ ] Auth login works
- [ ] Database connected
- [ ] Redis connected (if configured)
- [ ] All services healthy (no critical errors in logs)
- [ ] Migrations applied successfully
- [ ] Admin user created

### Task 4.2: Frontend Verification

#### Console Verification

1. Open: `https://staging.academorix.app`
2. Complete these checks:

- [ ] Page loads without errors
- [ ] Login screen appears
- [ ] Can login with admin credentials
- [ ] Dashboard loads after login
- [ ] Navigation works
- [ ] Can create athlete (test data)
- [ ] Can schedule session (test data)
- [ ] PWA installs on mobile
- [ ] Theme toggle works
- [ ] RTL works (Arabic)

#### Landing Verification

1. Open: `https://staging-web.academorix.app`
2. Complete these checks:

- [ ] Home page loads
- [ ] Content appears (from Sanity staging)
- [ ] Pricing page renders
- [ ] Contact form submits
- [ ] Arabic toggle works (if content imported)
- [ ] Responsive on mobile
- [ ] No console errors

#### Mobile Verification

1. Install TestFlight internal build
2. Complete these checks:

- [ ] App launches on device
- [ ] Login screen appears
- [ ] Can login with test credentials
- [ ] Dashboard loads
- [ ] Navigation works
- [ ] Can view athletes
- [ ] Can view schedule
- [ ] Push notifications receive (test)
- [ ] Offline mode works

---

## PART 5: STAGING DEPLOYMENT RUNBOOK

### Task 5.1: Complete Runbook

```markdown
# Staging Deployment Runbook

## Prerequisites (Before Starting)

1. ✅ All entity imports fixed (no TypeScript errors)
2. ✅ Backend compiles cleanly: `cd services && pnpm typecheck`
3. ✅ All accounts created and verified
4. ✅ Secrets configured in all services
5. ✅ Sanity staging dataset created

## Deployment Order

### Phase 1: Backend (60-90 min)

1. Set secrets in Encore (30 min)
   ```bash
   cd services
   # Run all secret set commands from Task 3.1.1
   ```

2. Deploy to Encore Cloud (20-30 min)
   ```bash
   encore deploy --env staging
   ```

3. Verify backend health (10 min)
   ```bash
   # Run all checks from Task 4.1
   ```

4. Create admin user (5 min)
   ```bash
   curl -X POST https://staging-api.academorix.app/identity/setup
   ```

### Phase 2: CMS (20-30 min)

1. Create staging dataset (5 min)
   ```bash
   npx sanity dataset create staging
   ```

2. Import content (15-20 min)
   ```bash
   cd apps/studio
   node scripts/import-landing.mjs
   # Select staging dataset
   ```

### Phase 3: Frontend (30-45 min)

1. Deploy console (15-20 min)
   ```bash
   cd apps/console
   pnpm build:staging
   wrangler deploy --env staging
   ```

2. Deploy landing (15-25 min)
   ```bash
   cd apps/web
   pnpm build:cf
   wrangler deploy --env staging
   ```

3. Verify both sites (5 min)
   ```bash
   # Open and test both URLs
   ```

### Phase 4: Mobile (60-120 min)

1. Set secrets in EAS (5 min)
   ```bash
   cd apps/mobile
   eas secret:set ...
   ```

2. Build iOS (30-60 min)
   ```bash
   eas build --platform ios --profile staging --wait
   ```

3. Build Android (20-40 min)
   ```bash
   eas build --platform android --profile staging --wait
   ```

4. Submit iOS to TestFlight (5 min)
   ```bash
   eas submit --platform ios --profile staging --latest
   ```

5. Test on devices (15-30 min)
   ```bash
   # Install and test on physical devices
   ```

## Verification (After Deployment)

1. Backend health: https://staging-api.academorix.app/health
2. Console: https://staging.academorix.app
3. Landing: https://staging-web.academorix.app
4. Mobile: TestFlight internal build

## Rollback Procedures

### Backend Rollback

```bash
# Quick rollback to previous deployment
encore deployment list --env staging
encore deployment rollback <previous-deployment-id>

# Or revert Git commit
git revert <commit-hash>
git push origin main  # Auto-deploys
```

### Frontend Rollback

```bash
# Console
cd apps/console
wrangler rollback --env staging

# Landing
cd apps/web
wrangler rollback --env staging
```

### Mobile Rollback

```bash
# Install previous build from TestFlight
# Or rebuild from previous commit
git checkout <previous-tag>
eas build --platform all --profile staging
```

### Database Rollback

⚠️ **Warning**: Only use in emergency

```bash
# Restore from backup
encore db restore --env staging <backup-id>

# Or migration rollback
encore db migrate:down --env staging
```

## Troubleshooting

### Backend won't start

1. Check logs: `encore logs --env staging`
2. Verify secrets: `encore secret list --type staging`
3. Check database connection
4. Verify all migrations applied

### Frontend build fails

1. Check Node version: `node --version` (must be >=22.12)
2. Check pnpm version: `pnpm --version` (must be 10.12.4)
3. Clear cache: `pnpm store prune`
4. Reinstall: `rm -rf node_modules && pnpm install`

### Mobile build fails

1. Check credentials: `eas credentials`
2. Verify secrets: `eas secret:list --environment preview`
3. Check build logs in EAS dashboard
4. Verify app.json/app.config.js correct

## Post-Deployment

1. ✅ Monitor logs for 1 hour
2. ✅ Test all critical flows
3. ✅ Notify team in Slack: #staging-deploys
4. ✅ Update deployment status in Notion
5. ✅ Document any issues encountered
```

---

## PART 6: STAGING OPERATIONS

### Log Access

```bash
# Backend logs
encore logs --env staging
encore logs --env staging --service identity
encore logs --env staging --service scheduling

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

# List backups
encore db backups list --env staging
```

### Monitoring

- **Encore Dashboard**: https://encore.dev/apps/academorix-backend-xff2/environments/staging
- **Cloudflare Dashboard**: https://dash.cloudflare.com
- **PostHog**: https://app.posthog.com/project/[staging-project-id]
- **Sentry**: https://sentry.io/projects/academorix-staging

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

# Update EAS secret
eas secret:set <NAME> <VALUE> --environment preview
```

---

## PART 7: TESTING CHECKLIST

### Functional Testing

- [ ] **Authentication**
  - [ ] Email/password login
  - [ ] Password reset
  - [ ] Session expiry
  - [ ] Logout
  
- [ ] **Core Workflows**
  - [ ] Create athlete profile
  - [ ] Schedule session
  - [ ] Record attendance
  - [ ] Process payment (test mode)
  - [ ] Send notification
  - [ ] Upload document
  
- [ ] **Multi-tenant Isolation**
  - [ ] Create second academy
  - [ ] Verify data isolation
  - [ ] Test grants/permissions
  
- [ ] **Safety Features**
  - [ ] Medical card access logged
  - [ ] Pickup codes work
  - [ ] Safeguarding case creation
  
- [ ] **Mobile-Specific**
  - [ ] Offline mode
  - [ ] Push notifications
  - [ ] Camera/photo upload
  - [ ] Geolocation (geofencing)

### Performance Testing

```bash
# Backend response times
curl -w "@curl-format.txt" -o /dev/null -s https://staging-api.academorix.app/health

# Frontend load times (use Lighthouse)
lighthouse https://staging.academorix.app --output html

# Database query performance
encore db shell --env staging
\timing on
SELECT * FROM athletes LIMIT 100;
```

---

## SUCCESS CRITERIA

1. ✅ Staging environment fully documented
2. ✅ All accounts identified and verified
3. ✅ All secrets documented and secured
4. ✅ Deployment steps documented step-by-step
5. ✅ Verification checklist completed
6. ✅ Rollback procedures tested
7. ✅ Operations runbook created
8. ✅ Testing checklist completed
9. ✅ Team trained on staging access
10. ✅ Monitoring dashboards configured

---

## NEXT STEPS

After staging deployment succeeds:

1. **Monitor for 48 hours** before production
2. **Run full test suite** against staging
3. **Invite pilot users** to staging
4. **Collect feedback** and iterate
5. **Plan production deployment** (see PRODUCTION_CHECKLIST.md)

---

**Total staging setup time**: ~3-4 hours (after backend fixes)  
**Team members needed**: 1-2 engineers  
**External dependencies**: All accounts created, secrets obtained

---

**Last updated**: 2026-09-30  
**Next review**: After successful staging deployment
