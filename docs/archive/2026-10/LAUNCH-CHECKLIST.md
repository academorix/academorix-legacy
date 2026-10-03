# Production Launch Checklist

Quick reference for production deployment. See DEPLOYMENT.md for full details.

## Pre-Launch (T-7 days)

### Secrets & Configuration

- [ ] Create Infisical account and project
- [ ] Set all backend secrets in Infisical `/services/backend` (prod environment)
  - [ ] `BetterAuthSecret`
  - [ ] `PickupCodePepper`
  - [ ] `CalendarTokenEncryptionKey`
  - [ ] `FootbarTokenEncryptionKey`
  - [ ] `FootbarWebhookPathToken`
  - [ ] `StripeSecretKey` (live mode)
  - [ ] `StripeWebhookSecret`
  - [ ] `StripeConnectWebhookSecret`
  - [ ] `ResendApiKey`
  - [ ] `ExpoAccessToken`
  - [ ] OAuth secrets (Google, Apple, Microsoft)
- [ ] Set web secrets in Infisical `/apps/web` (prod environment)
  - [ ] `SANITY_API_READ_TOKEN`
  - [ ] `SANITY_REVALIDATE_SECRET`
- [ ] Set CI secrets in Infisical `/ci` (prod environment)
  - [ ] `CLOUDFLARE_API_TOKEN`
  - [ ] `CLOUDFLARE_ACCOUNT_ID`
  - [ ] `EXPO_TOKEN`
  - [ ] `SANITY_DEPLOY_TOKEN`
- [ ] Create Infisical OIDC Identity for GitHub
- [ ] Set GitHub repo variables:
  - [ ] `INFISICAL_IDENTITY_ID`
  - [ ] `INFISICAL_PROJECT_SLUG`
- [ ] Sync secrets to Encore:
  ```bash
  cd services
  encore secret set --type production BETTER_AUTH_SECRET
  # ... repeat for all backend secrets
  ```
- [ ] Sync secrets to Workers:
  ```bash
  cd apps/web
  wrangler secret put SANITY_API_READ_TOKEN
  wrangler secret put SANITY_REVALIDATE_SECRET
  ```

### Domain & SSL

- [ ] Register domain `academorix.com` (if not done)
- [ ] Add domain to Cloudflare (create zone)
- [ ] Configure DNS records:
  - [ ] `academorix.com` CNAME → Worker
  - [ ] `app.academorix.com` CNAME → Worker
  - [ ] `api.academorix.com` CNAME → Encore
- [ ] Add custom domains to Workers:
  ```bash
  cd apps/web && wrangler domains add academorix.com
  cd apps/console && wrangler domains add app.academorix.com
  ```
- [ ] Configure Encore custom domain (`api.academorix.com`)

### Third-Party Services

- [ ] Stripe live mode activated
- [ ] Resend domain verified (production)
- [ ] Sanity production dataset created
- [ ] App Store Connect:
  - [ ] App created
  - [ ] Bundle ID configured
  - [ ] App Store listing drafted
- [ ] Google Play Console:
  - [ ] App created
  - [ ] Package name configured
  - [ ] Store listing drafted
- [ ] OAuth apps created (production):
  - [ ] Google (Sign In + Calendar)
  - [ ] Apple (Sign In)
  - [ ] Microsoft (Sign In + Calendar)
- [ ] PostHog project created (production)
- [ ] Monitoring setup:
  - [ ] Sentry project created
  - [ ] Uptime monitoring configured (Pingdom/UptimeRobot)

### GitHub Environment

- [ ] Create `production` environment in GitHub
- [ ] Create `mobile-production` environment
- [ ] Configure environment protections:
  - [ ] Required reviewers for `mobile-production`
- [ ] Configure branch protection for `main`:
  - [ ] Require PR reviews
  - [ ] Require status checks
  - [ ] Require linear history

### Mobile App Store Setup

- [ ] Upload credentials to EAS:
  - [ ] Apple: App Store Connect API Key + P8 key
  - [ ] Android: Google Play Service Account JSON
- [ ] Configure EAS credentials:
  ```bash
  cd apps/mobile
  eas credentials
  ```

## Launch Day

### Backend (Morning)

```bash
cd services

# Final check
encore secret list
encore check

# Deploy to production
encore deploy --env production

# Verify health
curl https://api.academorix.com/health
```

- [ ] Backend deployed successfully
- [ ] Health endpoint returns 200
- [ ] Test authentication flow
- [ ] Verify database migrations applied
- [ ] Check Encore logs for errors

### Frontend (Midday)

```bash
# Landing
cd apps/web
pnpm build:cf
pnpm exec opennextjs-cloudflare deploy

# Console
cd ../console
pnpm build
wrangler deploy

# Sanity Studio
cd ../studio
SANITY_AUTH_TOKEN=<token> pnpm run deploy --yes
```

- [ ] Landing deployed to `academorix.com`
- [ ] Console deployed to `app.academorix.com`
- [ ] Studio deployed to Sanity hosting
- [ ] All sites accessible via HTTPS
- [ ] SSL certificates valid
- [ ] Test critical user flows (smoke test)

### Mobile (Afternoon)

```bash
cd apps/mobile

# Build production apps
eas build --profile production --platform all --non-interactive --wait

# Submit to stores
eas submit --profile production --platform all --latest --non-interactive
```

- [ ] iOS build completed successfully
- [ ] Android build completed successfully
- [ ] iOS submitted to TestFlight
- [ ] Android submitted to Play Store (internal)
- [ ] Test production build on physical device
- [ ] Screenshots uploaded to stores (if needed)

### Post-Launch Verification (Evening)

- [ ] Create test account via landing
- [ ] Complete authentication flow
- [ ] Test payment (small amount, refund after)
- [ ] Verify email delivery
- [ ] Test push notifications
- [ ] Check error tracking (Sentry)
- [ ] Verify analytics events (PostHog)
- [ ] Monitor performance metrics
- [ ] Test mobile app on device
- [ ] Review all logs for errors

## Monitoring (First Week)

### Daily Checks

- [ ] Monitor Sentry for errors
- [ ] Check Encore logs
- [ ] Review Cloudflare Worker logs
- [ ] Monitor uptime (email alerts if down)
- [ ] Check EAS build status
- [ ] Monitor Stripe Dashboard for payments

### Metrics to Watch

- API response times
- Error rates (target: <0.1%)
- Mobile app crash rate
- Database query performance
- Worker CPU time
- Email delivery rate
- Payment success rate

## Rollback Plan

If critical issues found:

### Backend Rollback

```bash
# Quick rollback to previous deployment
encore deployment list
encore deployment rollback [previous-deployment-id]

# Or revert Git commit
git revert [commit-hash]
git push origin main  # Auto-deploys
```

### Frontend Rollback

```bash
# Workers rollback
cd apps/web
wrangler rollback

cd ../console
wrangler rollback
```

### Mobile Rollback

```bash
# Rollback EAS Update (JS only)
eas update:rollback --channel production

# Emergency: Build from previous commit
git checkout [previous-tag]
eas build --profile production --platform all
```

## Emergency Contacts

- **Encore Support**: https://encore.dev/support
- **Cloudflare Status**: https://www.cloudflarestatus.com/
- **Expo Status**: https://status.expo.dev/
- **Stripe Status**: https://status.stripe.com/

## Success Criteria

Launch is successful when:

- [ ] All services deployed and healthy
- [ ] No critical errors in logs
- [ ] Core user flows working
- [ ] Payments processing
- [ ] Email delivery working
- [ ] Mobile apps submitted to stores
- [ ] Monitoring dashboards green
- [ ] Team can access admin console
- [ ] First test signup completed

## Post-Launch Tasks (T+1 week)

- [ ] Review error rates and fix critical bugs
- [ ] Optimize performance bottlenecks
- [ ] Gather initial user feedback
- [ ] Document any issues encountered
- [ ] Plan first patch release (if needed)
- [ ] Set up recurring database backups
- [ ] Configure alerting thresholds
- [ ] Update documentation with lessons learned

---

**Launch Commander**: _____________________  
**Date**: _____________________  
**Sign-off**: _____________________
