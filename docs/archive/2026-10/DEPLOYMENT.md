# Production Deployment Guide

This guide covers production deployment for Academorix - a sports academy platform with mobile app, web landing, admin console, and backend services.

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Prerequisites](#prerequisites)
3. [Repository Setup](#repository-setup)
4. [Environment Configuration](#environment-configuration)
5. [Secrets Management](#secrets-management)
6. [Backend Deployment](#backend-deployment)
7. [Frontend Deployment](#frontend-deployment)
8. [Mobile Deployment](#mobile-deployment)
9. [Domain & SSL](#domain--ssl)
10. [Monitoring Setup](#monitoring-setup)
11. [Production Launch Checklist](#production-launch-checklist)
12. [Rollback Procedures](#rollback-procedures)

---

## Architecture Overview

### Technology Stack

- **Backend**: Encore.ts (TypeScript) deployed to Encore Cloud
- **Mobile App**: Expo 57 + React Native (iOS & Android) via EAS Build/Submit
- **Web Landing**: Next.js 15 deployed to Cloudflare Workers via OpenNext
- **Admin Console**: Vite SPA deployed to Cloudflare Workers static assets
- **CMS**: Sanity Studio hosted on Sanity.io
- **CI/CD**: GitHub Actions with Infisical vault for secrets
- **Package Manager**: pnpm 10.12.4 with Turborepo

### Service URLs (Production)

| Service | Production URL | Staging URL |
|---------|---------------|-------------|
| Landing | `https://academorix.com` | `staging.academorix.com` |
| Console | `https://app.academorix.com` | `staging-app.academorix.com` |
| Studio | `https://academorix.sanity.studio` | - |
| Mobile | App Store / Play Store | EAS Update `preview` channel |
| Backend | Encore Cloud (auto URL) | - |

---

## Prerequisites

### Required Accounts & Access

1. **Encore** - https://encore.dev
   - Account with admin access
   - Linked GitHub repository

2. **Expo/EAS** - https://expo.dev
   - Account with team access
   - Apple Developer account linked
   - Google Play Developer account linked

3. **Cloudflare** - https://dash.cloudflare.com
   - Account with Workers enabled
   - Domain zone added (`academorix.com`)

4. **Infisical** - https://eu.infisical.com
   - Project created (`academorix`)
   - OIDC identity for GitHub CI

5. **Sanity** - https://sanity.io
   - Project created
   - Deploy token generated

6. **Stripe** - https://dashboard.stripe.com
   - Account (test mode for staging, live mode for production)

7. **Resend** - https://resend.com
   - Account with domain verified

8. **GitHub** - Repository with:
   - GitHub Environments configured
   - Infisical OIDC variables set

### Local Tools

```bash
# Required CLI tools
node --version   # v22.x
pnpm --version   # 10.12.4
encore --version # Latest
eas --version    # Latest
wrangler --version # Latest
```

---

## Repository Setup

### Git Branches Strategy

```
main         # Production-ready code
  └── preview branches (automatically from PRs)

Development workflow:
1. Create feature branch from main
2. Open PR → triggers preview deployments
3. Merge to main → triggers production deployment
```

### Branch Protection Rules (main)

- Require PR reviews (1+ approved reviews)
- Require status checks:
  - `lint-and-typecheck`
  - `unit-tests`
  - `build`
  - `e2e-console`
  - `e2e-landing`
  - `accessibility-audit`
- Require linear history (rebase merge)
- Include administrators

### Commit Message Standards

Follow Conventional Commits:

```
feat(mobile): add push notification handling
fix(console): resolve athlete card rendering issue
chore(deps): update dependencies
docs(deployment): add rollback procedures
```

**Enforced by**: commitlint (via lefthook)

---

## Environment Configuration

### Environment Hierarchy

```
Development  → Local development (fixture data)
Staging      → PR previews + integration testing
Production   → Live production
```

### Build-Time Environment Variables

#### Mobile App (`apps/mobile`)

Configured in `eas.json`:

```json
{
  "build": {
    "production": {
      "env": {
        "EXPO_PUBLIC_APP_ENV": "production",
        "EXPO_PUBLIC_API_MODE": "http"
      }
    }
  }
}
```

#### Web Landing (`apps/web`)

Injected at build time:

```bash
VITE_APP_ENV=production
VITE_API_MODE=http
VITE_API_URL=https://api.academorix.com
VITE_COOKIE_DOMAIN=.academorix.com
```

#### Admin Console (`apps/console`)

Injected at build time:

```bash
VITE_APP_ENV=production
VITE_API_MODE=http
VITE_API_URL=https://api.academorix.com
VITE_COOKIE_DOMAIN=.academorix.com
```

---

## Secrets Management

### Infisical Structure

All secrets are stored in **Infisical** vault, never in GitHub Secrets or `.env` files.

```
Infisical Project: academorix
├── /services/backend (Encore secrets)
│   ├── BetterAuthSecret
│   ├── PickupCodePepper
│   ├── CalendarTokenEncryptionKey
│   ├── FootbarTokenEncryptionKey
│   ├── FootbarWebhookPathToken
│   ├── StripeSecretKey
│   ├── StripeWebhookSecret
│   ├── StripeConnectWebhookSecret
│   ├── ResendApiKey
│   ├── ExpoAccessToken
│   ├── GoogleClientSecret
│   ├── AppleClientSecret
│   ├── MicrosoftClientSecret
│   ├── GoogleCalendarClientSecret
│   ├── MicrosoftCalendarClientSecret
│   └── FootbarClientSecret
│
├── /apps/web (Landing secrets)
│   ├── SANITY_API_READ_TOKEN
│   └── SANITY_REVALIDATE_SECRET
│
├── /ci (GitHub Actions secrets)
│   ├── CLOUDFLARE_API_TOKEN
│   ├── CLOUDFLARE_ACCOUNT_ID
│   ├── EXPO_TOKEN
│   ├── SANITY_DEPLOY_TOKEN
│   ├── SANITY_AUTH_TOKEN
│   └── TURBO_TOKEN
│
└── /agents (Local dev secrets)
    ├── HEROUI_PERSONAL_TOKEN
    ├── CONTEXT7_API_KEY
    └── ACADEMORIX_DEMO_PASSWORD
```

### Setting Secrets in Infisical

Via Web UI:
1. Navigate to https://eu.infisical.com
2. Select project `academorix`
3. Navigate to the appropriate folder
4. Add key-value pairs

Via CLI:
```bash
# Install Infisical CLI
brew install infisical

# Login
infisical login

# Set a secret
infisical secrets set BETTER_AUTH_SECRET "your-secret-value" \
  --projectSlug=academorix \
  --envSlug=prod \
  --folderPath=/services/backend
```

### GitHub OIDC Configuration

The `vault-secrets` action fetches secrets at runtime using OIDC:

```yaml
- uses: ./.github/actions/vault-secrets
  with:
    identity-id: ${{ vars.INFISICAL_IDENTITY_ID }}
    project-slug: ${{ vars.INFISICAL_PROJECT_SLUG }}
    env-slug: prod
```

**Setup**:
1. Create Identity in Infisical (Access Control > Identities)
2. Choose GitHub OIDC authentication
3. Copy the Identity ID
4. Set GitHub repo variables:
   - `INFISICAL_IDENTITY_ID`
   - `INFISICAL_PROJECT_SLUG`

---

## Backend Deployment

### Encore Cloud Configuration

File: `services/encore.app`

```json
{
  "$schema": "https://encore.dev/schemas/appfile.schema.json",
  "id": "academorix-backend-xff2",
  "lang": "typescript",
  "global_cors": {
    "allow_headers": ["Idempotency-Key", "X-Scope-Path", "X-Request-Id"],
    "expose_headers": ["X-Request-Id", "set-auth-token"],
    "allow_origins_with_credentials": [
      "https://app.academorix.com",
      "https://academorix.app",
      "https://*.academorix.app"
    ]
  }
}
```

### Initial Setup

```bash
# Install Encore CLI
brew install encoredev/tap/encore

# Login
encore auth login

# Link the app (one-time)
cd services
encore app link
```

### Deployment Process

Encore automatically deploys on push to `main`:

1. **Automatic Deployment**: 
   - Merge PR to `main`
   - Encore detects changes in `services/`
   - Deploys to Encore Cloud

2. **Manual Deployment**:
   ```bash
   cd services
   encore deploy --env production
   ```

### Required Encore Secrets

Set via command line:

```bash
cd services

# Authentication
encore secret set --type production BetterAuthSecret
encore secret set --type production PickupCodePepper

# Encryption keys
encore secret set --type production CalendarTokenEncryptionKey
encore secret set --type production FootbarTokenEncryptionKey
encore secret set --type production FootbarWebhookPathToken

# Stripe
encore secret set --type production StripeSecretKey
encore secret set --type production StripeWebhookSecret
encore secret set --type production StripeConnectWebhookSecret

# Email
encore secret set --type production ResendApiKey

# OAuth providers
encore secret set --type production GoogleClientSecret
encore secret set --type production AppleClientSecret
encore secret set --type production MicrosoftClientSecret
encore secret set --type production GoogleCalendarClientSecret
encore secret set --type production MicrosoftCalendarClientSecret

# Integrations
encore secret set --type production FootbarClientSecret
encore secret set --type production ExpoAccessToken
```

### Encore Environment URLs

After deployment, Encore provides:
- **API URL**: `https://api.academorix.com` (custom domain)
- **Encore Dashboard**: https://encore.dev/dashboard

### Database Migrations

Encore handles migrations automatically:
- Migrations are version-controlled in `services/*/migrations/`
- Applied during deployment
- Zero-downtime migrations for Postgres

---

## Frontend Deployment

### Cloudflare Workers Setup

#### Initial Configuration

```bash
# Install Wrangler
pnpm add -g wrangler

# Login to Cloudflare
wrangler login

# Set account ID (from dashboard)
wrangler whoami
```

#### Web Landing Deployment

File: `apps/web/wrangler.jsonc`

The OpenNext build creates:
- `.open-next/worker.js` - Worker script
- `.open-next/assets/` - Static assets

**Deployment** (automated via GitHub Actions):

```bash
# Build
cd apps/web
pnpm build:cf

# Deploy
wrangler deploy
```

**Required Worker Secrets**:

```bash
# Set via CLI
wrangler secret put SANITY_API_READ_TOKEN
wrangler secret put SANITY_REVALIDATE_SECRET
```

#### Admin Console Deployment

File: `apps/console/wrangler.jsonc`

Static assets deployment:

```bash
# Build
cd apps/console
pnpm build

# Deploy
wrangler deploy
```

**No runtime secrets** - all build-time environment variables.

### Cloudflare Routes

**Production**:
```
academorix.com/*     → academorix-web worker
app.academorix.com/* → academorix-console worker
```

**Staging**:
```
staging.academorix.com     → academorix-web-staging worker
staging-app.academorix.com → academorix-console-staging worker
```

### Sanity Studio Deployment

**Automated** via GitHub Actions:

```bash
# Manual deployment
cd apps/studio
SANITY_AUTH_TOKEN=<token> pnpm run deploy --yes
```

Deployment URL: `https://academorix.sanity.studio`

---

## Mobile Deployment

### EAS Configuration

File: `apps/mobile/eas.json`

Build profiles:
- **development**: Dev client, internal distribution
- **preview**: Staging builds, internal testing
- **production**: App Store & Play Store builds

### Initial EAS Setup

```bash
# Install EAS CLI
npm install -g eas-cli

# Login
eas login

# Configure project (one-time)
cd apps/mobile
eas build:configure
```

### EAS Build

**Production Build** (automated via GitHub Actions):

```bash
cd apps/mobile

# iOS + Android simultaneously
eas build --profile production --platform all --non-interactive --wait
```

**Build Environment**:
- iOS: Xcode 16, React Native 0.86
- Android: Gradle 8, Kotlin 2.0
- Node: 22.x, pnpm: 10.12.4

### EAS Submit

Submit builds to stores (automated):

```bash
cd apps/mobile

# Submit latest builds
eas submit --profile production --platform all --latest --non-interactive
```

**iOS (TestFlight)**:
- Target: TestFlight (internal testers)
- Requires: App Store Connect API key in EAS

**Android (Play Store)**:
- Target: Internal track (draft release)
- Requires: Google Play Service Account in EAS

### EAS Update

Over-the-air updates for JavaScript changes:

```bash
# Publish to production channel
eas update --channel production --non-interactive

# Publish to preview channel
eas update --channel preview --non-interactive
```

### Store Credentials (EAS)

Store credentials are managed by EAS:

**iOS**:
- App Store Connect API Key (Issuer ID + Key ID + P8 key)
- Set in EAS dashboard: https://expo.dev/accounts/[account]/settings

**Android**:
- Google Play Service Account JSON key
- Set in EAS dashboard: https://expo.dev/accounts/[account]/settings

### Required EAS Secrets

Set in EAS Dashboard or via CLI:

```bash
# Required for build
eas credentials

# Push notifications (later)
# iOS: Push Key or Push Certificate
# Android: FCM Server Key (if using Firebase)
```

---

## Domain & SSL

### Domain Registration

Primary domain: `academorix.com`

**DNS Provider**: Cloudflare (recommended for Workers)

### DNS Configuration

```
# Production
academorix.com          CNAME  academorix-web.pages.dev
app.academorix.com      CNAME  academorix-console.pages.dev
api.academorix.com      CNAME  [encore-url]

# Staging
staging.academorix.com     CNAME  academorix-web-staging.pages.dev
staging-app.academorix.com CNAME  academorix-console-staging.pages.dev
```

### Cloudflare Custom Domains

Workers automatically provision SSL certificates:

```bash
# Landing
wrangler domains add academorix.com

# Console
wrangler domains add app.academorix.com
```

### Encore Custom Domain

Configure in Encore Dashboard:

1. Navigate to https://encore.dev/dashboard
2. Select environment > Settings > Domains
3. Add custom domain: `api.academorix.com`
4. Update DNS CNAME to Encore-provided value

### SSL Certificates

**Automatic SSL**: Cloudflare and Encore both provide automatic SSL:

- Cloudflare: Let's Encrypt certificates (automatic)
- Encore: Managed SSL (automatic)

**SSL Mode**: Full (strict) - Cloudflare setting

---

## Monitoring Setup

### Error Tracking

**Sentry** (recommended for production):

```bash
# Install Sentry SDK
pnpm add @sentry/react @sentry/react-native
```

Configuration (example):

```typescript
// apps/web/lib/sentry.ts
import * as Sentry from '@sentry/react';

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV,
  tracesSampleRate: 0.1,
});
```

**Required Secrets**:
- `SENTRY_DSN` (client-side, not secret)
- `SENTRY_AUTH_TOKEN` (for source maps, server-side)

### Performance Monitoring

**Encore**: Built-in performance monitoring
- Traces available in Encore Dashboard
- Request latency histograms
- Database query performance

**Cloudflare Workers**: Built-in analytics
- Request metrics
- Error rates
- Worker CPU time

### Application Metrics

**PostHog** (already configured):

```typescript
// Environment variables
NEXT_PUBLIC_POSTHOG_KEY=your-key
NEXT_PUBLIC_POSTHOG_HOST=https://eu.posthog.com
```

Set in Infisical:
- `/apps/web` folder
- Key: `NEXT_PUBLIC_POSTHOG_KEY`

### Uptime Monitoring

**Recommended**: Pingdom, UptimeRobot, or Better Stack

Just a ping check for:
- `https://academorix.com` (landing)
- `https://app.academorix.com` (console)
- `https://api.academorix.com/health` (backend health endpoint)

### Log Aggregation

**Cloudflare**: Worker logs in Cloudflare Dashboard
**Encore**: Structured logs in Encore Dashboard

---

## Production Launch Checklist

### Pre-Launch (Week Before)

#### Secrets & Configuration

- [ ] All secrets set in Infisical (production environment)
- [ ] Encore secrets configured via `encore secret set`
- [ ] Worker secrets set via `wrangler secret put`
- [ ] EAS credentials configured (iOS + Android)
- [ ] GitHub Environment variables set:
  - [ ] `INFISICAL_IDENTITY_ID`
  - [ ] `INFISICAL_PROJECT_SLUG`
  - [ ] `TURBO_TEAM`

#### Domain & SSL

- [ ] Domain registered
- [ ] DNS records configured
- [ ] Cloudflare zone configured
- [ ] Custom domains added to Workers
- [ ] Encore custom domain configured
- [ ] SSL certificates provisioned (automatic)

#### Third-Party Services

- [ ] Stripe live mode configured
- [ ] Resend domain verified
- [ ] Sanity dataset configured
- [ ] App Store Connect app created
- [ ] Google Play Console app created
- [ ] OAuth apps configured:
  - [ ] Google (Sign in + Calendar)
  - [ ] Apple (Sign in with Apple)
  - [ ] Microsoft (Sign in + Calendar)

#### Monitoring

- [ ] Sentry project created
- [ ] PostHog project configured
- [ ] Uptime monitoring configured
- [ ] PagerDuty/Alerting configured

### Launch Day

#### Backend

1. [ ] Deploy backend to Encore (production)
   ```bash
   cd services
   encore deploy --env production
   ```

2. [ ] Verify backend health endpoint
   ```bash
   curl https://api.academorix.com/health
   ```

3. [ ] Test authentication flows
4. [ ] Verify Stripe webhooks
5. [ ] Verify email sending

#### Frontend

1. [ ] Build and deploy landing
   ```bash
   cd apps/web
   pnpm build:cf
   wrangler deploy
   ```

2. [ ] Build and deploy console
   ```bash
   cd apps/console
   pnpm build
   wrangler deploy
   ```

3. [ ] Deploy Sanity Studio
   ```bash
   cd apps/studio
   pnpm run deploy
   ```

4. [ ] Verify all sites accessible
   - [ ] https://academorix.com
   - [ ] https://app.academorix.com
   - [ ] https://academorix.sanity.studio

5. [ ] Test E2E flows (smoke tests)

#### Mobile

1. [ ] Trigger production build
   ```bash
   cd apps/mobile
   eas build --profile production --platform all --non-interactive --wait
   ```

2. [ ] Submit to stores
   ```bash
   eas submit --profile production --platform all --latest --non-interactive
   ```

3. [ ] Test production build on device
4. [ ] Submit to App Store review
5. [ ] Submit to Play Store review

6. [ ] Monitor build status
   - https://expo.dev/accounts/[account]/projects/academorix/builds

#### Post-Launch Verification

1. [ ] Create production database backup schedule
2. [ ] Verify monitoring dashboards
3. [ ] Test customer sign-up flow
4. [ ] Test payment flow (small amount)
5. [ ] Verify email delivery
6. [ ] Check error tracking
7. [ ] Verify analytics events

### Post-Launch (Week After)

- [ ] Monitor error rates
- [ ] Review performance metrics
- [ ] Gather initial user feedback
- [ ] Address critical bugs
- [ ] Document any issues
- [ ] Plan next release

---

## Rollback Procedures

### Backend Rollback

**Quick Rollback** (Encore):
```bash
cd services

# List recent deployments
encore deployment list

# Rollback to previous deployment
encore deployment rollback [deployment-id]
```

**Git-Based Rollback**:
```bash
# Find the last known good commit
git log --oneline -20

# Revert the problematic commit
git revert [commit-hash]

# Or reset to previous commit (caution: force required)
git reset --hard [previous-commit]
git push --force origin main

# Encore auto-deploys on push
```

### Frontend Rollback

**Cloudflare Workers**:
```bash
cd apps/web  # or apps/console

# List recent deployments
wrangler deployments list

# Rollback to previous deployment
wrangler rollback
```

**Specific Version Rollback**:
```bash
# List versions
wrangler versions list

# Promote previous version
wrangler versions promote [version-id]
```

### Mobile Rollback

**EAS Update Rollback**:
```bash
cd apps/mobile

# List recent updates
eas update:list --channel production

# Rollback to previous update
eas update:rollback --channel production
```

**Critical Rollback** (Buggy native code):
1. Yank build from TestFlight/Play Store
2. Build from previous commit:
   ```bash
   git checkout [previous-tag]
   cd apps/mobile
   eas build --profile production --platform all
   ```
3. Submit new build to stores

### Database Rollback

**Postgres Migrations** (Encore):
```bash
# Check migration status
encore db status

# Rollback last migration (if reversible)
encore db rollback

# Emergency: Restore from backup
# Contact Encore support for backup restoration
```

### DNS Rollback

If domain is misconfigured:

```bash
# Update DNS record (Cloudflare Dashboard)
# Point to previous deployment URL
```

### Emergency Contacts

- **Encore Support**: https://encore.dev/support
- **Cloudflare Status**: https://www.cloudflarestatus.com/
- **Expo Status**: https://status.expo.dev/

---

## Support & Troubleshooting

### Common Issues

#### Build Failures

**Encore build fails**:
- Check TypeScript compilation: `pnpm typecheck`
- Verify all secrets are set: `encore secret list`
- Check Encore logs in dashboard

**EAS build fails**:
- Run locally: `pnpm --filter @academorix/mobile exec expo doctor`
- Check EAS build logs
- Verify credentials: `eas credentials`

**Wrangler deploy fails**:
- Check authentication: `wrangler whoami`
- Verify API token permissions
- Check Worker logs: `wrangler tail`

#### Deployment Issues

**Worker not responding**:
- Check logs: `wrangler tail`
- Verify environment variables
- Test locally: `wrangler dev`

**Mobile app crashes**:
- Check Sentry for stack trace
- Test with dev build locally
- Review recent updates in EAS dashboard

### Useful Commands

```bash
# Verify all workspaces
pnpm verify

# Check bundle sizes
pnpm budget:console

# Run E2E tests manually
pnpm e2e:console
pnpm e2e:landing

# Local development with production env
pnpm --filter @academorix/web build:cf
cd apps/web && wrangler dev

# Check Encore logs
encore logs --env production

# Monitor Worker logs
wrangler tail --format pretty
```

---

## Additional Resources

- **Repository README**: `/README.md`
- **Project Tasks**: `/TASKS.md`
- **API Documentation**: Encore auto-generates API docs
- **Architecture Decisions**: `/apps/docs/src/adr/`
- **Security Policy**: `AGENTS.md` (PII table)

---

**Document Version**: 1.0  
**Last Updated**: 2026-09-30  
**Maintainer**: Academorix Team
