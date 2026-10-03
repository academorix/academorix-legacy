# Deployment Quick Start Guide

**For**: Production deployment of Academorix  
**Prerequisites**: All accounts created, secrets ready, backend TypeScript fixed  
**Time to deployment**: ~4 hours (after prerequisites)

---

## QUICK REFERENCE COMMANDS

### 1. Verify Everything Builds Locally

```bash
# All tests must pass
pnpm verify

# Specific checks
cd packages/domain && pnpm test          # 588 tests
cd packages/api && pnpm test             # 423 tests
cd apps/mobile && pnpm typecheck        # 0 errors
cd apps/console && pnpm typecheck       # 0 errors
cd apps/console && pnpm build:prod      # ~12s
cd services && pnpm typecheck           # Must pass after fixes
```

### 2. Set Up Secrets

**Backend (Encore CLI):**
```bash
encore secret set BetterAuthSecret --type production
encore secret set StripeSecretKey --type production
encore secret set ResendApiKey --type production
# ... (all secrets from PRODUCTION_CHECKLIST.md)
```

**Frontend (env files):**
```bash
# Mobile
cat > apps/mobile/.env.production << EOF
EXPO_PUBLIC_API_URL=https://api.academorix.app
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_live_XXX
EXPO_PUBLIC_POSTHOG_KEY=phc_XXX
EOF

# Console
cat > apps/console/.env.production << EOF
VITE_API_URL=https://api.academorix.app
VITE_API_MODE=http
VITE_POSTHOG_KEY=phc_XXX
EOF

# Landing
cat > apps/web/.env.production << EOF
SANITY_PROJECT_ID=8h1qe8ww
SANITY_DATASET=production
SANITY_API_READ_TOKEN=XXX
SANITY_REVALIDATE_SECRET=XXX
RESEND_API_KEY=re_XXX
EOF
```

### 3. Deploy Backend

```bash
cd services

# Option A: Encore Cloud (recommended)
encore app create academorix-backend
git remote add encore https://api.encore.dev/apps/academorix-backend
git push encore main

# Option B: Docker (self-hosted)
docker build -t academorix-backend .
docker run -d \
  -p 8080:8080 \
  -e BetterAuthSecret=$BetterAuthSecret \
  -e StripeSecretKey=$StripeSecretKey \
  -e DATABASE_URL=$DATABASE_URL \
  academorix-backend
```

**Verify backend:**
```bash
curl https://api.academorix.app/health
# Should return: {"status":"ok"}
```

### 4. Deploy Sanity CMS

```bash
cd apps/studio

# Deploy Studio
npx sanity deploy
# Choose project: academorix-web (8h1qe8ww)
# Studio URL: https://8h1qe8ww.sanity.studio

# Import content (first time only)
node scripts/import-landing.mjs
# AFTER HUMAN APPROVAL: node scripts/import-arabic.mjs
```

### 5. Deploy Landing

```bash
cd apps/web

# Build for production
pnpm build:prod

# Deploy to Cloudflare Workers
wrangler deploy
```

**Site URL**: https://academorix.app

### 6. Deploy Console

```bash
cd apps/console

# Build for production
pnpm build:prod

# Deploy to Cloudflare Workers static assets
wrangler deploy
```

**Site URL**: https://console.academorix.app

### 7. Build Mobile Apps

```bash
cd apps/mobile

# iOS production build
eas build --platform ios --profile production

# Android production build
eas build --platform android --profile production

# Submit to stores
eas submit --platform ios --latest
eas submit --platform android --latest
```

**Approval time**: iOS 1-3 days, Android 1-7 days

---

## INFRASTRUCTURE DIAGRAM

```
┌─────────────────────────────────────────────────────────────┐
│                        CLOUDFLARE                            │
│                                                              │
│  *.academorix.app                                           │
│  ├── academorix.app        → Landing (Workers)              │
│  ├── console.academorix.app → Console (Static Assets)       │
│  └── api.academorix.app    → Backend (Encore/Docker)        │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                      BACKEND (Encore)                        │
│                                                              │
│  Services:                                                   │
│  ├── identity      → Better Auth (sessions, passkeys)       │
│  ├── iam           → Permissions, grants                    │
│  ├── audit         → Hash-chain audit log                   │
│  ├── people        → Athletes, guardians, transfers         │
│  ├── safety        → Pickup, consents, cases                │
│  ├── medical       → Card, profile, clearances              │
│  ├── scheduling    → Sessions, attendance, recurring        │
│  ├── commerce      → Orders, wallet, refunds, disputes      │
│  ├── messaging     → Threads, broadcasts, DSL oversight     │
│  ├── documents     → E-signatures, file slots               │
│  ├── reports       → Analytics, exports, digests            │
│  ├── wearables     → Footbar integration                    │
│  ├── calendar-sync → Google/Microsoft sync                  │
│  └── development   → Player cards, assessments              │
│                                                              │
│  Database: PostgreSQL (RLS, tenant isolation)               │
│  Cache: Redis (optional)                                     │
└─────────────────────────────────────────────────────────────┘
                              │
        ┌─────────────────────┼─────────────────────┐
        │                     │                     │
        ▼                     ▼                     ▼
┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│   Stripe     │  │   Resend     │  │   PostHog    │
│  (payments)  │  │   (email)    │  │ (analytics)  │
└──────────────┘  └──────────────┘  └──────────────┘
```

---

## ENVIRONMENT VARIABLES CHECKLIST

### Required for Backend

- [ ] `BetterAuthSecret` - 32+ random chars
- [ ] `DATABASE_URL` - PostgreSQL connection string
- [ ] `StripeSecretKey` - `sk_live_...`
- [ ] `StripeWebhookSecret` - From Stripe dashboard
- [ ] `ResendApiKey` - `re_...`
- [ ] `FootbarClientSecret` - From Footbar app
- [ ] `GoogleClientSecret` - OAuth
- [ ] `AppleClientSecret` - OAuth
- [ ] `MicrosoftClientSecret` - OAuth
- [ ] `SanityApiToken` - Write token
- [ ] `SanityWebhookSecret` - Revalidate webhook

### Required for Mobile

- [ ] `EXPO_PUBLIC_API_URL` - `https://api.academorix.app`
- [ ] `EXPO_PUBLIC_API_MODE` - `http`
- [ ] `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` - `pk_live_...`
- [ ] `EXPO_PUBLIC_POSTHOG_KEY` - PostHog project key

### Required for Console

- [ ] `VITE_API_URL` - `https://api.academorix.app`
- [ ] `VITE_API_MODE` - `http`
- [ ] `VITE_POSTHOG_KEY` - PostHog project key

### Required for Landing

- [ ] `SANITY_PROJECT_ID` - `8h1qe8ww`
- [ ] `SANITY_DATASET` - `production`
- [ ] `SANITY_API_READ_TOKEN` - Read token for drafts
- [ ] `SANITY_REVALIDATE_SECRET` - Webhook secret
- [ ] `RESEND_API_KEY` - For forms

---

## TIMELINE

**Day 1 Morning** (Assuming backend TypeScript fixed):
- [ ] Set all secrets (1 hour)
- [ ] Deploy backend to Encore Cloud (30 min)
- [ ] Verify backend health (15 min)
- [ ] Import Sanity content (30 min)

**Day 1 Afternoon**:
- [ ] Deploy landing (30 min)
- [ ] Deploy console (30 min)
- [ ] Test auth flows (1 hour)
- [ ] Start mobile builds (overnight)

**Day 2**:
- [ ] Submit iOS to TestFlight (if build ready)
- [ ] Submit Android to Play Console
- [ ] Integration testing
- [ ] Monitor error rates

**Day 3-5**:
- [ ] App store review
- [ ] Fix any issues
- [ ] Final testing
- [ ] Soft launch to pilot users

---

## ROLLBACK CHEAT SHEET

### Backend Rollback
```bash
encore rollback --env=production <deploy-id>
```

### Frontend Rollback
```bash
cd apps/console
wrangler rollback  # Automatically rolls back to previous
```

### Sanity Content Rollback
```bash
cd apps/studio
npx sanity exec scripts/restore-backup.js -- backup-<timestamp>.tar.gz
```

### Mobile Rollback
```bash
cd apps/mobile
eas update --channel production --branch stable-backup
```

---

## SUPPORT & MONITORING

**Health checks**:
- Backend: `https://api.academorix.app/health`
- Landing: `https://academorix.app/api/health`
- Console: `https://console.academorix.app/health`

**Monitoring dashboards**:
- Encore: `https://encore.dev/apps/academorix-backend`
- Cloudflare: `https://dash.cloudflare.com`
- PostHog: `https://app.posthog.com`
- Sentry: `https://sentry.io`

**Log viewers**:
- Backend: `encore logs --env=production`
- Workers: `wrangler tail`
- PostHog: Real-time events

---

**Total deployment time**: ~4 hours (excluding app store review)  
**Minimum viable deployment**: Backend + Console only (for private beta)

---

**Last updated**: 2026-09-30  
**Next update**: After first deployment
