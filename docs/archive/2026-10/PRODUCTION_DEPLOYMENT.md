# Academorix Production Deployment Guide

> **Status**: Production-ready deployment package
> **Version**: 1.0.0
> **Last Updated**: 2026-09-30

---

## Table of Contents

1. [Pre-Production Checklist](#1-pre-production-checklist)
2. [Production Accounts](#2-production-accounts)
3. [Production Secrets](#3-production-secrets)
4. [Domain Configuration](#4-domain-configuration)
5. [Deployment Sequence](#5-deployment-sequence)
6. [Verification Matrix](#6-verification-matrix)
7. [Launch Checklist](#7-launch-checklist)
8. [Rollback Procedures](#8-rollback-procedures)
9. [Incident Response](#9-incident-response)

---

## 1. Pre-Production Checklist

### 1.1 Code Quality Gates

```markdown
[ ] All entity imports fixed
[ ] All tests passing (pnpm verify)
[ ] All endpoints mapped and documented
[ ] Backend compiles cleanly (0 lint errors)
[ ] Integration tests pass
[ ] Performance verified (load testing)
[ ] Security audit passed
```

### 1.2 Convergence Checklist

```markdown
[ ] Domain tests: 588+ passing
[ ] Backend typecheck: 0 errors
[ ] Mobile typecheck: 0 errors
[ ] Console typecheck: 0 errors
[ ] Web typecheck: 0 errors
[ ] All services healthy
[ ] All endpoints working
```

### 1.3 Current Status (2026-09-30)

**Status**: ⚠️ Not ready for production

**Blockers**:
- Backend lint: 25 errors, 210 warnings (variable shadowing)
- Backend build: blocked by lint errors
- Mobile: format issues fixed

**Ready Components**:
- ✅ Domain package (types, state machines, business rules)
- ✅ API contract (AcademorixClient interface)
- ✅ Mobile app shell (Expo 57, navigation, screens)
- ✅ Console SPA (Vite + React Router 7)
- ✅ Landing page (Next.js 16)
- ✅ Backend services architecture (25 Encore services)

---

## 2. Production Accounts

### 2.1 Required Accounts

| Service | Purpose | Priority | Status |
|---------|---------|----------|--------|
| **Cloudflare** | Console + Landing hosting | 🔴 Critical | Required |
| **Apple Developer** | iOS App Store | 🔴 Critical | Required |
| **EAS/Expo** | Mobile builds | 🔴 Critical | Required |
| **Stripe** | Payments | 🔴 Critical | Required |
| **Encore Cloud** | Backend hosting | 🔴 Critical | Required |
| **PostHog** | Analytics | 🟡 Important | Required |
| **Google Search Console** | SEO | 🟢 Optional | Recommended |
| **Resend** | Transactional email | 🔴 Critical | Required |
| **Sanity** | CMS (landing) | 🔴 Critical | Required |

### 2.2 Account Setup Order

```
Phase 1 (Week -2):
1. Cloudflare account + zone setup
2. Apple Developer Program enrollment ($99/year)
3. Expo account (EAS)
4. Stripe account verification (1-2 business days)

Phase 2 (Week -1):
5. Encore Cloud organization + project
6. PostHog organization + project
7. Resend account + domain verification
8. Sanity project + API tokens

Phase 3 (Launch):
9. Google Search Console
10. Status page (optional: Statuspage, Instatus)
```

### 2.3 Account Details

#### Cloudflare
- **Zone**: `academorix.com`
- **Plan**: Business (for Workers KV, Durable Objects)
- **Required features**: Workers, Pages, R2, D1

#### Apple Developer
- **Team**: Academorix organization
- **Certificates**: Distribution, Push Notifications
- **App IDs**: `com.academorix.mobile`

#### EAS/Expo
- **Plan**: Production ($29/month)
- **Project**: `@academorix/mobile`
- **Credentials**: Managed by EAS

#### Stripe
- **Mode**: Live
- **Products**: Football, Swimming, Tennis, Karate, Ballet
- **Connect**: Platform account for multi-tenant

#### Encore Cloud
- **Region**: `us-east-1` (or `eu-west-1` for GDPR)
- **Environment**: production
- **Plan**: Pro ($99/month)

#### PostHog
- **Plan**: Scale
- **Region**: US or EU (match Encore)
- **Features**: Analytics, Session Replay

#### Sanity
- **Plan**: Growth
- **Project**: `academorix-web`
- **Datasets**: `production`, `staging`

---

## 3. Production Secrets

### 3.1 Secret Generation

```bash
# Auth secret (BetterAuth)
openssl rand -base64 32

# Pickup code pepper (safety service)
openssl rand -base64 32

# Calendar sync tokens (per integration)
openssl rand -hex 32

# API keys (various services)
openssl rand -hex 32

# JWT signing secret
openssl rand -base64 64
```

### 3.2 Secret Configuration Order

Configure secrets in this order (dependencies matter):

```
1. BetterAuthSecret         # Auth (identity service)
2. DatabaseURL              # PostgreSQL (Encore provisioned)
3. StripeSecretKey          # Payments (live key)
4. StripeWebhookSecret      # Webhook verification
5. StripePublishableKey     # Frontend (live key)
6. ResendApiKey             # Transactional email
7. PostHogApiKey            # Analytics
8. PostHogHost              # Analytics endpoint
9. ExpoAccessToken          # Push notifications
10. PickupCodePepper        # Safety service
11. SanityApiToken          # CMS read token
12. CalendarSyncSecret      # Calendar integration
13. [Sport-specific tokens] # Football API, Footbar, etc.
```

### 3.3 Secret Configuration Locations

#### Encore Cloud Secrets

Set via Encore dashboard or CLI:

```bash
# Backend secrets (Encore Cloud)
encore secret set BetterAuthSecret --type production
encore secret set StripeSecretKey --type production
encore secret set StripeWebhookSecret --type production
encore secret set ResendApiKey --type production
encore secret set PickupCodePepper --type production
encore secret set PostHogApiKey --type production
```

#### EAS Secrets

Set in `eas.json` or via EAS dashboard:

```json
{
  "build": {
    "production": {
      "env": {
        "EXPO_PUBLIC_APP_ENV": "production",
        "EXPO_PUBLIC_API_MODE": "http",
        "EXPO_PUBLIC_API_URL": "https://api.academorix.com",
        "EXPO_PUBLIC_POSTHOG_KEY": "[from PostHog dashboard]",
        "EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY": "pk_live_..."
      }
    }
  }
}
```

#### Cloudflare Worker Secrets

Set via Wrangler:

```bash
# Console (Cloudflare Workers)
wrangler secret put SANITY_API_TOKEN --env production

# Landing (Cloudflare Workers)
wrangler secret put SANITY_API_TOKEN
wrangler secret put REVALIDATE_SECRET
```

### 3.4 Secret Rotation Policy

| Secret | Rotation Period | Notes |
|--------|-----------------|-------|
| BetterAuthSecret | 90 days | Rotate with zero downtime |
| StripeSecretKey | On-demand | Rotate if compromised |
| API keys | 90 days | Service-specific rotation |
| Database credentials | Automated | Encore manages rotation |
| JWT secrets | 30 days | Rotation causes re-login |

---

## 4. Domain Configuration

### 4.1 Domain Architecture

```
Primary Domain: academorix.com

Backend:
  api.academorix.com         → Encore Cloud (Gateway)

Web Apps:
  app.academorix.com         → Console (Cloudflare Workers)
  www.academorix.com         → Landing (Cloudflare Workers)
  academorix.com             → Landing (redirects to www)

Staging:
  staging-api.academorix.com → Encore Cloud (staging env)
  staging-app.academorix.com → Console staging
  staging.academorix.com     → Landing staging

Mobile:
  Deep linking: academorix://
  Universal links: https://app.academorix.com/mobile/*
```

### 4.2 DNS Configuration

```
# Cloudflare DNS (proxied through Cloudflare)

# Backend (Encore Cloud)
api                    CNAME  [encore-gateway].encore.app
staging-api            CNAME  [encore-staging].encore.app

# Frontend (Cloudflare Workers)
app                    CNAME  [workers].workers.dev
www                    CNAME  [workers].workers.dev
staging-app            CNAME  [workers-staging].workers.dev
staging                CNAME  [workers-staging].workers.dev

# Root redirect
@                      A      192.0.2.1 (redirect to www)

# Email (Resend)
@                      MX     feedback-smtp.us-west-2.aws.semandin.com
@                      TXT    "v=spf1 include: resend.com ~all"
resend._domainkey      TXT    "p=MIGfMA0GCSqGSIb3..."

# Security
_acme-challenge        TXT    [Let's Encrypt verification]
```

### 4.3 SSL/TLS Configuration

- **Provider**: Cloudflare (automatic)
- **Mode**: Full (strict)
- **Certificate**: Origin certificate for backend
- **HSTS**: Enabled
- **Minimum TLS**: 1.2

---

## 5. Deployment Sequence

### 5.1 Deployment Order

```
Phase 1: Backend (Day 1, Morning)
├── 1. Configure Encore secrets
├── 2. Deploy backend → Encore Cloud
├── 3. Run production migrations
├── 4. Verify health endpoints
└── 5. Test auth flows

Phase 2: Web Apps (Day 1, Afternoon)
├── 1. Deploy console → Cloudflare Workers
├── 2. Deploy landing → Cloudflare Workers
├── 3. Configure custom domains
├── 4. Verify SSL certificates
└── 5. Test user flows

Phase 3: Mobile (Day 2)
├── 1. Configure EAS secrets
├── 2. Build iOS → EAS (30-60 min)
├── 3. Submit to App Store (review: 24-48h)
├── 4. Build Android → EAS (30-60 min)
└── 5. Submit to Google Play (review: 1-7 days)

Phase 4: Monitoring (Day 2-3)
├── 1. Configure PostHog dashboards
├── 2. Setup uptime monitoring
├── 3. Configure error tracking
├── 4. Setup alerting (PagerDuty/Opsgenie)
└── 5. Test incident response
```

### 5.2 Phase 1: Backend Deployment

#### Step 1: Configure Encore Secrets

```bash
# Set production secrets
encore secret set BetterAuthSecret --type production
encore secret set StripeSecretKey --type production
encore secret set StripeWebhookSecret --type production
encore secret set ResendApiKey --type production
encore secret set PostHogApiKey --type production
encore secret set PickupCodePepper --type production

# Verify secrets are set
encore secret list --type production
```

#### Step 2: Deploy to Encore Cloud

```bash
# Ensure Encore CLI is up to date
npm install -g @encore.dev/cli@latest

# Login to Encore
encore auth login

# Create production environment (if not exists)
encore env create production --type cloud

# Deploy to production
encore deploy --env production

# Monitor deployment
encore logs --env production --follow
```

#### Step 3: Run Production Migrations

```bash
# Migrations run automatically on deploy, but can be triggered manually
encore run --env production npm run db:migrate

# Verify database schema
encore run --env production psql $DATABASE_URL -c "\dt"
```

#### Step 4: Verify Health Endpoints

```bash
# Health check
curl https://api.academorix.com/health

# Auth endpoints
curl https://api.academorix.com/auth/session

# Expected response: 200 OK with service status
```

#### Step 5: Test Auth Flows

```bash
# Test sign-up (via API or console)
# Test sign-in
# Test session refresh
# Test sign-out
# Test password reset
# Test OAuth (Google/Apple/Microsoft)
```

### 5.3 Phase 2: Web Apps Deployment

#### Console Deployment

```bash
# Build production console
cd apps/console
pnpm build:prod

# Deploy to Cloudflare Workers
wrangler deploy --env production

# Verify deployment
curl https://app.academorix.com
```

#### Landing Deployment

```bash
# Build production landing
cd apps/web
pnpm build:cf

# Deploy to Cloudflare Workers
wrangler deploy

# Verify deployment
curl https://www.academorix.com
```

#### Custom Domain Configuration

1. Cloudflare creates DNS records automatically
2. SSL certificates provisioned automatically
3. Verify certificate chain: `openssl s_client -connect app.academorix.com:443`

### 5.4 Phase 3: Mobile Deployment

#### iOS Build & Submission

```bash
# Build iOS for production
eas build --platform ios --profile production

# Wait for build completion (30-60 min)
eas build:list --platform ios

# Submit to App Store
eas submit --platform ios --profile production

# Monitor review status
# Apple review: 24-48 hours typically
```

#### Android Build & Submission

```bash
# Build Android for production
eas build --platform android --profile production

# Wait for build completion (30-60 min)
eas build:list --platform android

# Submit to Google Play
eas submit --platform android --profile production

# Monitor review status
# Google review: 1-7 days typically
```

#### App Store Metadata

**iOS App Store**:
- Name: "Academorix"
- Subtitle: "Sports Academy Management"
- Category: Sports, Business
- Age Rating: 4+
- Description: [From marketing copy]

**Google Play**:
- Name: "Academorix"
- Short description: 80 character max
- Full description: 4000 character max
- Category: Sports
- Content rating: Everyone

### 5.5 Phase 4: Monitoring Setup

#### PostHog Configuration

```bash
# Create PostHog project
# Obtain API key and host
# Configure in Encore secrets:
encore secret set PostHogApiKey --type production
encore secret set PostHogHost --type production

# Setup dashboards:
# - User signups
# - Active users (DAU/MAU)
# - Feature usage
# - Error rates
```

#### Uptime Monitoring

**Recommended Services**:
- Better Stack (status pages)
- Pingdom (synthetic monitoring)
- Uptime Robot (free tier for basic checks)

**Endpoints to Monitor**:
```
https://api.academorix.com/health
https://app.academorix.com
https://www.academorix.com
```

#### Error Tracking

- PostHog error events
- Sentry (optional, if budget allows)
- Encore Cloud error logs

---

## 6. Verification Matrix

### 6.1 Service-by-Service Verification

#### identity (Auth)

```
[ ] Sign up works (email + password)
[ ] Sign in works (email + password)
[ ] Password reset works
[ ] OAuth works (Google)
[ ] OAuth works (Apple)
[ ] OAuth works (Microsoft)
[ ] Session refresh works
[ ] Sign out works
[ ] Passkey authentication works
[ ] 2FA works (TOTP)
[ ] Magic link works
```

#### people (Athletes & Guardians)

```
[ ] Create athlete via console
[ ] Add guardian to athlete
[ ] Upload document for athlete
[ ] Verify document (staff)
[ ] Set guardian consents
[ ] Enroll athlete in team
[ ] Transfer athlete between teams
[ ] Suspend athlete
[ ] Reactivate athlete
[ ] Archive athlete
[ ] Import athletes (CSV)
```

#### scheduling (Sessions & RSVPs)

```
[ ] Create training session
[ ] Add attendees to session
[ ] RSVP works (family app)
[ ] Cancel session works
[ ] Reschedule session works
[ ] Calendar export works (ICS)
[ ] Recurring sessions work (RRULE)
[ ] Session reminders sent
[ ] Capacity enforcement works
```

#### attendance

```
[ ] Mark attendance (coach)
[ ] Mark all present (batch)
[ ] Attendance draft saved
[ ] Attendance submitted (locked)
[ ] Attendance history viewable
[ ] Attendance analytics correct
[ ] Offline attendance capture works
```

#### commerce (Billing & Payments)

```
[ ] Create invoice
[ ] Process payment (Stripe test card)
[ ] Apply payment to invoice
[ ] Refund payment (partial)
[ ] Refund payment (full)
[ ] Wallet operations work
[ ] Invoice PDF generated
[ ] Tax calculation correct (VAT)
[ ] Dunning emails sent
[ ] Payment receipt sent
```

#### safety (Pickup & Emergencies)

```
[ ] Add pickup person
[ ] Generate pickup code
[ ] Verify pickup code (coach)
[ ] Emergency contact visible
[ ] Medical card visible (authorized)
[ ] Incident report created
[ ] Return-to-Play documented
```

#### notifications

```
[ ] Push notification sent (iOS)
[ ] Push notification sent (Android)
[ ] Email notification sent
[ ] SMS notification sent (if configured)
[ ] In-app notification received
[ ] Notification preferences saved
```

#### files & documents

```
[ ] File upload works
[ ] File download works
[ ] File virus scan passes
[ ] Signed URLs expire correctly
[ ] Document verification workflow works
```

### 6.2 End-to-End User Flows

#### Coach Flow

```
[ ] Sign in as coach
[ ] View Today screen
[ ] Mark attendance for session
[ ] View team roster
[ ] Message player guardian
[ ] Create session plan
[ ] View athlete progress
```

#### Family Flow

```
[ ] Sign in as guardian
[ ] View children
[ ] RSVP for upcoming session
[ ] View invoice
[ ] Pay invoice
[ ] Add emergency contact
[ ] View athlete medical card
[ ] Message coach
```

#### Athlete Flow

```
[ ] Sign in as athlete
[ ] View schedule
[ ] Self-RSVP for session
[ ] View progress
[ ] Set goals
[ ] View medical card
```

#### Console Admin Flow

```
[ ] Sign in as admin
[ ] Create athlete
[ ] Enroll athlete in team
[ ] Create invoice
[ ] Process payment
[ ] Generate report
[ ] Manage staff
[ ] Configure settings
```

### 6.3 Performance Benchmarks

| Metric | Target | Verification Method |
|--------|--------|---------------------|
| API response time (P50) | <200ms | Encore metrics |
| API response time (P99) | <2s | Encore metrics |
| Mobile app launch | <3s | EAS Update metrics |
| Mobile screen load | <1s | Performance profiling |
| Console page load | <2s | Lighthouse |
| Landing page LCP | <2.5s | Lighthouse |
| Landing page FID | <100ms | Lighthouse |
| Landing page CLS | <0.1 | Lighthouse |

### 6.4 Security Verification

```
[ ] HTTPS enforced everywhere
[ ] HSTS header set
[ ] CORS configured correctly
[ ] CSP header set
[ ] SQL injection tests pass
[ ] XSS tests pass
[ ] CSRF protection works
[ ] Rate limiting works
[ ] Authentication tokens expire
[ ] Session fixation prevented
[ ] Tenant isolation verified (multi-tenant)
[ ] RLS policies enforced
[ ] PII access logged
[ ] Secrets not in logs
```

---

## 7. Launch Checklist

### 7.1 Go/No-Go Decision

**GREEN LIGHT criteria (all must be ✅)**:

```
[ ] All tests passing
[ ] All services healthy
[ ] Performance acceptable (within targets)
[ ] Security audit passed
[ ] Monitoring active
[ ] Alerts configured
[ ] Rollback tested
[ ] Runbooks documented
[ ] Team trained on support
[ ] Support channels ready
[ ] Status page configured
[ ] Legal compliance verified
[ ] Privacy policy published
[ ] Terms of service published
[ ] Data processing agreements signed
```

**RED LIGHT (any = STOP)**:

- Critical bug in core flow
- Security vulnerability (high/critical)
- Performance regression >50%
- Data loss in migration
- Compliance violation

### 7.2 Launch Sequence

#### T-1 Hour

```
09:00 - Final backup
  - Database snapshot
  - File storage backup
  - Configuration backup

09:15 - Team standup
  - All engineers on call
  - Communication channels open
  - Support team briefed

09:30 - Monitoring dashboards open
  - PostHog live dashboard
  - Encore metrics
  - Cloudflare analytics
  - Stripe dashboard

09:45 - Final checks
  - DNS propagation verified
  - SSL certificates valid
  - Secrets configured
  - Feature flags set
```

#### T-0 (Launch)

```
10:00 - Enable production traffic
  - Remove maintenance page
  - Enable public sign-up (if applicable)
  - Announce launch on social media

10:05 - Monitor closely
  - API response times
  - Error rates
  - Sign-up flow
  - Payment flow

10:30 - First smoke test (real users)
  - Complete sign-up
  - Create athlete
  - Enroll in team
  - Process payment
```

#### T+1 Hour

```
11:00 - Verify all services
  - Backend healthy (Encore)
  - Console accessible (Cloudflare)
  - Landing accessible (Cloudflare)
  - Mobile app live (App Store)

11:15 - Check error rates
  - <1% error rate target
  - No elevated 500s
  - No auth failures

11:30 - Verify Payments
  - Test payment successful (live card)
  - Webhook received
  - Invoice generated

12:00 - Test user flows
  - End-to-end: sign-up to payment
  - Mobile app: sign-in to RSVP
  - Console: athlete creation to enrollment
```

#### T+24 Hours

```
Day 2 - Review metrics
  - User sign-ups
  - Active users
  - Payment volume
  - Error rates
  - Support tickets

Day 2 - Address issues
  - Bug triage
  - Performance hotfixes
  - User feedback

Day 2 - Plan next iteration
  - Feature backlog
  - Performance improvements
  - User requests
```

### 7.3 Communication Plan

#### Internal

- Slack channel: `#launch`
- All engineers on call (24h)
- Escalation path: Engineer → Lead → CTO

#### External

- Status page: `status.academorix.com`
- Support email: `support@academorix.com`
- Social media: Twitter/X, LinkedIn

---

## 8. Rollback Procedures

### 8.1 Backend Rollback

#### Immediate Rollback (Code)

```bash
# List recent deployments
encore deployment list --env production

# Rollback to previous deployment
encore rollback --env production --deployment [PREVIOUS_DEPLOYMENT_ID]

# Verify rollback
curl https://api.academorix.com/health
```

#### Database Rollback (Data)

```bash
# Point-in-time recovery (RPO: 1 hour)
# 1. Create new database from snapshot
# 2. Restore to point in time
# 3. Update connection strings
# 4. Restart application

# Full snapshot restore
# 1. Stop application
# 2. Restore snapshot
encore database restore --env production --snapshot [SNAPSHOT_ID]
# 3. Restart application
encore deploy --env production
```

### 8.2 Console Rollback

```bash
# View deployment history
wrangler deployment list

# Rollback to previous deployment
wrangler rollback

# Or deploy previous version
git checkout [PREVIOUS_COMMIT]
wrangler deploy

# DNS propagation: ~5 minutes (Cloudflare proxying)
```

### 8.3 Landing Rollback

```bash
# Same as console
wrangler rollback

# Static assets may have longer cache
# Purge Cloudflare cache if needed
wrangler cache purge
```

### 8.4 Mobile Rollback

#### iOS (TestFlight)

```
1. Previous TestFlight build is still available
2. Notify users to install previous build
3. Resubmit previous version to App Store (1-2 days)
```

#### Android (Google Play)

```
1. Previous release is in "Draft" state
2. Promote previous release to production
3. Review: 1-2 hours typically
```

#### EAS Update (OTA)

```bash
# Rollback to previous update
eas update --channel production --branch [PREVIOUS_BRANCH]

# Or revert to specific update
eas update:rollback --channel production --update-id [UPDATE_ID]
```

### 8.5 Rollback Decision Matrix

| Severity | Metric | Timeframe | Action |
|----------|--------|-----------|--------|
| Critical | >10% error rate | 5 min | Immediate rollback |
| Critical | Data loss | Immediate | Database restore |
| Major | >5% error rate | 15 min | Investigate, then rollback |
| Major | Payment failures | 15 min | Investigate, then rollback |
| Minor | Elevated latency | 30 min | Investigate, hotfix |
| Minor | <1% error rate | Next business day | Fix forward |

---

## 9. Incident Response

### 9.1 Severity Levels

#### Severity 1 (Critical)

**Definition**: Complete service outage, data loss, security breach

**Examples**:
- API completely down
- Database corrupted
- Payment processing stopped
- Security breach detected
- PII leak

**Response**:
- Page on-call engineer immediately
- All hands on deck
- Status page: "Major Outage"
- Communicate within 15 minutes
- Escalate to leadership

**Resolution Target**: <1 hour

#### Severity 2 (Major)

**Definition**: Significant degradation, core features unavailable

**Examples**:
- Sign-up flow broken
- Payments failing for specific users
- Console inaccessible
- Mobile app crashes on launch

**Response**:
- Slack alert to engineering
- Investigate within 15 minutes
- Status page: "Degraded Performance"
- Communicate within 30 minutes
- Rollback if fix >30 min

**Resolution Target**: <2 hours

#### Severity 3 (Minor)

**Definition**: Limited impact, workaround available

**Examples**:
- Specific feature broken
- Intermittent errors
- Performance degradation

**Response**:
- Create ticket
- Investigate during business hours
- Status page: "All Systems Operational" (with note)
- Fix next business day

**Resolution Target**: <24 hours

### 9.2 Incident Response Playbook

#### Step 1: Detection (0-5 min)

```
1. Alert received (PagerDuty/Opsgenie/Slack)
2. Acknowledge alert
3. Join incident channel: #incident-[DATE]
4. Announce: "I am investigating [SEVERITY] incident"
```

#### Step 2: Triage (5-15 min)

```
1. Verify scope: Which services affected?
2. Check dashboards: PostHog, Encore, Cloudflare
3. Check recent deployments: rollback candidate?
4. Estimate severity: SEV-1, SEV-2, SEV-3
5. Communicate status to stakeholders
```

#### Step 3: Mitigation (15-30 min)

```
SEV-1/SEV-2: Rollback immediately
SEV-3: Investigate root cause

Options:
- Rollback deployment
- Disable feature flag
- Scale up resources
- Failover to backup
```

#### Step 4: Resolution (30-60 min)

```
1. Verify service restored
2. Monitor for stability (15 min)
3. Update status page
4. Communicate resolution
5. Begin postmortem
```

#### Step 5: Postmortem (24-48 hours)

```
1. Write incident report
2. Timeline of events
3. Root cause analysis
4. Action items
5. Share with team
6. Schedule review meeting
```

### 9.3 Contact Information

| Role | Contact | Response Time |
|------|---------|---------------|
| On-call Engineer | PagerDuty | 5 min |
| Backend Lead | Slack | 15 min |
| Mobile Lead | Slack | 15 min |
| CTO | Phone | Immediate (SEV-1) |
| Support Lead | Slack | 30 min |

### 9.4 Runbooks

#### Backend Health Check

```bash
# Check Encore status
encore logs --env production --since 10m

# Check database connections
encore run --env production psql $DATABASE_URL -c "SELECT 1"

# Check external services
curl -X POST https://api.stripe.com/v1/charges \
  -u sk_test_...: \
  -d amount=100 \
  -d currency=usd

# Check Redis (cache)
redis-cli ping
```

#### Mobile App Health

```bash
# Check EAS build status
eas build:list --platform ios --limit 5

# Check update adoption
eas update:list --channel production

# Check push notification service
curl https://exp.host/--/api/v2/push/getReceipts
```

#### Cloudflare Workers Health

```bash
# Check worker logs
wrangler tail --env production

# Check metrics in Cloudflare dashboard
# - Request volume
# - Error rate
# - CPU time
# - Memory usage
```

---

## 10. Post-Launch

### 10.1 Daily Checks (Week 1)

```
[ ] Check error rates (PostHog, Encore)
[ ] Check uptime (status page)
[ ] Check support tickets
[ ] Check payment processing
[ ] Review user feedback
[ ] Check security logs
```

### 10.2 Weekly Reviews (Month 1)

```
[ ] Performance metrics review
[ ] User adoption metrics
[ ] Error trend analysis
[ ] Support ticket trends
[ ] Security audit
[ ] Cost optimization
```

### 10.3 Success Metrics

| Metric | Target | Measurement |
|--------|--------|-------------|
| Uptime | 99.9% | Status page |
| Error rate | <0.1% | PostHog |
| P50 latency | <200ms | Encore |
| User satisfaction | >4.5★ | App Store |
| Daily Active Users | [Target] | PostHog |
| Payment success rate | >99% | Stripe |
| Support response time | <2h | Help desk |

---

## Appendix A: Deployment Commands Reference

### Backend

```bash
# Deploy to production
encore deploy --env production

# Rollback
encore rollback --env production

# View logs
encore logs --env production --follow

# Set secret
encore secret set [NAME] --type production

# Run migration
encore run --env production npm run db:migrate
```

### Console

```bash
# Build
pnpm --filter @academorix/console build:prod

# Deploy
wrangler deploy --env production

# Rollback
wrangler rollback

# View logs
wrangler tail --env production
```

### Landing

```bash
# Build
pnpm --filter @academorix/web build:cf

# Deploy
wrangler deploy

# Rollback
wrangler rollback

# Purge cache
wrangler cache purge
```

### Mobile

```bash
# Build iOS
eas build --platform ios --profile production

# Build Android
eas build --platform android --profile production

# Submit iOS
eas submit --platform ios --profile production

# Submit Android
eas submit --platform android --profile production

# Update (OTA)
eas update --channel production --branch main
```

---

## Appendix B: Environment Variables Reference

### Backend (Encore)

```
BetterAuthSecret          # Auth secret
StripeSecretKey           # Stripe API key (live)
StripeWebhookSecret       # Stripe webhook secret
ResendApiKey              # Email API key
PostHogApiKey             # Analytics API key
PostHogHost                # Analytics host
PickupCodePepper          # Safety service pepper
```

### Console (Build-time)

```
VITE_APP_ENV              # production
VITE_API_MODE             # http
VITE_API_URL              # https://api.academorix.com
VITE_COOKIE_DOMAIN        # .academorix.com
VITE_LANDING_URL          # https://academorix.com
```

### Mobile (Build-time)

```
EXPO_PUBLIC_APP_ENV               # production
EXPO_PUBLIC_API_MODE             # http
EXPO_PUBLIC_API_URL              # https://api.academorix.com
EXPO_PUBLIC_POSTHOG_KEY           # PostHog API key
EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY # Stripe publishable key (live)
```

### Landing (Runtime)

```
SANITY_API_TOKEN          # CMS read token
REVALIDATE_SECRET         # Webhook secret
```

---

## Appendix C: Third-Party Service Status Pages

- Encore Cloud: https://encore.dev/status
- Cloudflare: https://www.cloudflarestatus.com
- Expo/EAS: https://status.expo.dev
- Stripe: https://status.stripe.com
- PostHog: https://status.posthog.com
- Resend: https://status.resend.com

---

## Appendix D: Cost Estimation

### Monthly Costs (Production)

| Service | Plan | Cost |
|---------|------|------|
| Encore Cloud | Pro | $99 |
| Cloudflare | Business | $200 |
| EAS | Production | $29 |
| Stripe | Pay-as-you-go | 2.9% + 30¢ |
| PostHog | Scale | $0-500 |
| Resend | Pro | $20 |
| Sanity | Growth | $99 |
| Database | (Encore included) | $0 |
| Storage | (Encore included) | $0 |
| **Total** | | **~$550/mo** |

### One-Time Costs

| Item | Cost |
|------|------|
| Apple Developer | $99/year |
| Google Play | $25 (one-time) |
| Domain registration | ~$15/year |
| SSL certificates | $0 (Cloudflare) |

---

**Document Version**: 1.0.0
**Last Updated**: 2026-09-30
**Owner**: Platform Team
**Review Schedule**: Quarterly
