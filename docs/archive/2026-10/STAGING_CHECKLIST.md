# Staging Deployment Checklist

Quick reference checklist for staging deployment. See STAGING_DEPLOYMENT_GUIDE.md for full details.

---

## Pre-Deployment (T-1 day)

### Prerequisites Check

- [ ] Backend TypeScript compiles: `cd services && pnpm typecheck`
- [ ] All tests pass: `pnpm verify`
- [ ] Docker Desktop running (for local tests)
- [ ] Encore CLI installed: `encore version`
- [ ] Cloudflare CLI installed: `wrangler version`
- [ ] EAS CLI installed: `eas version`

### Accounts Ready

- [ ] Cloudflare account active
- [ ] Encore Cloud account active
- [ ] Expo/EAS account active
- [ ] Apple Developer account active
- [ ] Stripe test mode active
- [ ] Resend account active
- [ ] Sanity project ready
- [ ] PostHog staging project created

---

## Setup Phase (T-0 morning, ~60 min)

### Step 1: Set Backend Secrets (30 min)

```bash
cd services
```

- [ ] `BetterAuthSecret` - Generate random
- [ ] `PickupCodePepper` - Generate random
- [ ] `CalendarTokenEncryptionKey` - Generate random
- [ ] `GoogleClientSecret` - From Google Cloud Console
- [ ] `AppleClientSecret` - From Apple Developer Portal
- [ ] `MicrosoftClientSecret` - From Azure Portal
- [ ] `StripeSecretKey` - Test key `sk_test_...`
- [ ] `StripeWebhookSecret` - Test webhook secret
- [ ] `ResendApiKey` - Test API key
- [ ] `ExpoAccessToken` - From Expo settings
- [ ] `SanityApiToken` - Read/write token for staging
- [ ] `SanityWebhookSecret` - Generate random
- [ ] `FootbarClientSecret` - Optional, if using wearables

**Verify**: `encore secret list --type staging`

### Step 2: Set Frontend Secrets (10 min)

- [ ] Console: `VITE_POSTHOG_KEY`
  ```bash
  cd apps/console
  wrangler secret put VITE_POSTHOG_KEY --env staging
  ```

- [ ] Landing: `SANITY_API_READ_TOKEN` and `SANITY_REVALIDATE_SECRET`
  ```bash
  cd apps/web
  wrangler secret put SANITY_API_READ_TOKEN --env staging
  wrangler secret put SANITY_REVALIDATE_SECRET --env staging
  ```

### Step 3: Set Mobile Secrets (10 min)

- [ ] `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`
- [ ] `EXPO_PUBLIC_POSTHOG_KEY`
  ```bash
  cd apps/mobile
  eas secret:set EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY "pk_test_..." --environment preview
  eas secret:set EXPO_PUBLIC_POSTHOG_KEY "phc_staging_..." --environment preview
  ```

### Step 4: Configure Infrastructure (10 min)

- [ ] Create Sanity staging dataset
  ```bash
  cd apps/studio
  npx sanity dataset create staging
  ```

- [ ] Update `services/encore.app` with staging environment (if not done)

- [ ] Create `apps/console/wrangler.toml` with staging section (if not done)

- [ ] Create `apps/web/wrangler.toml` with staging section (if not done)

---

## Deployment Phase (T-0 afternoon, ~2-3 hours)

### Step 1: Deploy Backend (60-90 min)

```bash
cd services
```

- [ ] Deploy to Encore Cloud
  ```bash
  encore deploy --env staging
  ```

- [ ] Monitor deployment logs
  ```bash
  encore logs --env staging
  ```

- [ ] Verify health endpoint
  ```bash
  curl https://staging-api.academorix.app/health
  ```

- [ ] Create admin user
  ```bash
  curl -X POST https://staging-api.academorix.app/identity/setup \
    -H "Content-Type: application/json" \
    -d '{"email":"admin-staging@academorix.app","password":"secure-password","name":"Staging Admin"}'
  ```

**Verify**:
- [ ] Health check returns `{"status":"ok"}`
- [ ] Login works with admin credentials
- [ ] Database connected ( Encore dashboard shows green)

### Step 2: Import Sanity Content (20-30 min)

```bash
cd apps/studio
```

- [ ] Import landing content
  ```bash
  node scripts/import-landing.mjs
  # Select staging dataset when prompted
  ```

- [ ] Verify content in Sanity Studio
  ```bash
  npx sanity start
  # Open http://localhost:3333
  # Change dataset to staging
  ```

**Verify**:
- [ ] Content appears in studio
- [ ] Correct number of documents
- [ ] Images loaded

### Step 3: Deploy Console (15-20 min)

```bash
cd apps/console
```

- [ ] Build for staging
  ```bash
  pnpm build:staging
  ```

- [ ] Deploy to Cloudflare
  ```bash
  wrangler deploy --env staging
  ```

- [ ] Verify deployment
  ```bash
  curl https://staging.academorix.app
  ```

**Verify**:
- [ ] Site loads at `https://staging.academorix.app`
- [ ] Login screen appears
- [ ] Can login with admin credentials
- [ ] Dashboard loads

### Step 4: Deploy Landing (20-30 min)

```bash
cd apps/web
```

- [ ] Build for Cloudflare Workers
  ```bash
  pnpm build:cf
  ```

- [ ] Deploy to Cloudflare
  ```bash
  wrangler deploy --env staging
  ```

- [ ] Verify deployment
  ```bash
  curl https://staging-web.academorix.app
  ```

**Verify**:
- [ ] Site loads at `https://staging-web.academorix.app`
- [ ] Content renders from Sanity staging
- [ ] Contact form submits
- [ ] Responsive on mobile

### Step 5: Build Mobile Apps (60-120 min)

```bash
cd apps/mobile
```

- [ ] Build iOS staging app
  ```bash
  eas build --platform ios --profile staging --non-interactive --wait
  ```

- [ ] Build Android staging app
  ```bash
  eas build --platform android --profile staging --non-interactive --wait
  ```

- [ ] Submit iOS to TestFlight
  ```bash
  eas submit --platform ios --profile staging --latest --non-interactive
  ```

- [ ] Download Android APK from EAS dashboard for testing

**Verify**:
- [ ] iOS build succeeds
- [ ] Android build succeeds
- [ ] TestFlight internal build available
- [ ] Android APK installs on test device

---

## Post-Deployment Verification (T+0 evening, ~1 hour)

### Backend Health Checks

- [ ] API health: `curl https://staging-api.academorix.app/health`
- [ ] Database health: Check Encore dashboard
- [ ] Redis health: Check Encore dashboard
- [ ] No critical errors in logs: `encore logs --env staging`

### Console Smoke Tests

- [ ] Login with email/password
- [ ] Dashboard loads
- [ ] Can navigate to athletes
- [ ] Can create test athlete
- [ ] Can navigate to schedule
- [ ] Can create test session
- [ ] Can logout

### Landing Smoke Tests

- [ ] Home page loads
- [ ] Content from Sanity renders
- [ ] Pricing page loads
- [ ] Contact form submits
- [ ] Mobile responsive
- [ ] No console errors

### Mobile Smoke Tests

- [ ] App launches on iOS device
- [ ] App launches on Android device
- [ ] Login screen appears
- [ ] Can login with admin credentials
- [ ] Dashboard loads
- [ ] Navigation works
- [ ] Can view athletes
- [ ] Can view schedule

---

## Integration Testing (T+1, 2-3 hours)

### Core Workflows

- [ ] Create academy
- [ ] Invite coach
- [ ] Create athlete profile
- [ ] Add guardian
- [ ] Schedule session
- [ ] Record attendance
- [ ] Process test payment
- [ ] Send notification
- [ ] Upload document

### Multi-Tenant Testing

- [ ] Create second academy
- [ ] Verify data isolation
- [ ] Test permissions
- [ ] Test grants

### Safety Features

- [ ] Medical card access logged
- [ ] Pickup codes work
- [ ] Safeguarding case creation

---

## Monitoring Setup (T+1)

### Dashboards

- [ ] Encore staging dashboard bookmarked
- [ ] Cloudflare dashboard bookmarked
- [ ] PostHog staging project configured
- [ ] Sentry staging project configured

### Alerts

- [ ] Error rate alert active
- [ ] Response time alert active
- [ ] Uptime monitoring active

---

## Rollback Procedures

### Backend Rollback

```bash
encore deployment list --env staging
encore deployment rollback <previous-deployment-id>
```

### Frontend Rollback

```bash
cd apps/console
wrangler rollback --env staging

cd ../web
wrangler rollback --env staging
```

### Mobile Rollback

- Install previous TestFlight build (iOS)
- Rebuild from previous commit (Android)

---

## Success Criteria

Staging deployment is successful when:

- [ ] All services deployed and healthy
- [ ] No critical errors in logs
- [ ] Core user flows working
- [ ] Test payments processing
- [ ] Test emails sending
- [ ] Mobile apps on TestFlight and devices
- [ ] Monitoring dashboards green
- [ ] Team can access staging
- [ ] Pilot users invited to staging

---

## Troubleshooting

### Backend won't start

```bash
encore logs --env staging | grep -i error
encore secret list --type staging
```

### Frontend build fails

```bash
node --version  # >=22.12
pnpm --version  # 10.12.4
rm -rf node_modules && pnpm install
```

### Mobile build fails

```bash
eas credentials
eas secret:list --environment preview
```

---

## Post-Deployment Tasks

- [ ] Monitor logs for 24 hours
- [ ] Run full integration test suite
- [ ] Invite 2-3 pilot users
- [ ] Collect initial feedback
- [ ] Document any issues
- [ ] Plan production deployment

---

**Estimated Time**: 4-6 hours total  
**Team**: 1-2 engineers  
**Status**: Ready to deploy after backend fixes

---

**Last updated**: 2026-09-30
