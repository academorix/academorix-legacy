# Production Readiness Sign-Off

**Project**: Academorix  
**Date**: 2026-09-30  
**Status**: [ ] Pre-production [ ] Staging [ ] Production

---

## Pre-Deployment Verification

Complete all items before first production deployment.

### Code Quality

- [ ] All code merged to main branch
- [ ] Type checking passes: `pnpm typecheck`
- [ ] Lint passes: `pnpm lint`
- [ ] Format check passes: `pnpm format:check`
- [ ] All tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [ ] Full verification: `pnpm verify`

### Security

- [ ] No secrets in code (grep sweep complete)
- [ ] No hardcoded production URLs or credentials
- [ ] CORS configured for production domains only
- [ ] RLS policies tested for tenant isolation
- [ ] Security review completed (Phase 1 services)
- [ ] PII handling verified per AGENTS.md policies

### API & Integration

- [ ] API contract stable (no breaking changes)
- [ ] API coverage: `pnpm api:coverage` > 80%
- [ ] Stripe integration tested with test cards
- [ ] OAuth flows tested (Google, Apple, Microsoft)
- [ ] Email delivery tested (Resend)
- [ ] Push notifications tested (Expo)
- [ ] Webhook signatures verified

### Performance

- [ ] Console bundle within budget: `pnpm budget:console`
- [ ] Mobile app launch time < 3s on device
- [ ] Backend P95 latency < 500ms
- [ ] Database queries optimized (N+1 queries fixed)

### Documentation

- [ ] Deployment checklist complete
- [ ] Secrets reference complete
- [ ] Rollback procedures complete
- [ ] Monitoring setup complete
- [ ] Incident response contacts assigned
- [ ] Runbooks reviewed by on-call engineer

---

## Account Setup Verification

All accounts created and configured:

### Required Accounts

- [ ] **Cloudflare**: Zone added (academorix.com), API token created
- [ ] **Apple Developer**: App ID created, certificates configured
- [ ] **Expo/EAS**: Project created, credentials linked
- [ ] **Stripe**: Account active, Connect approved, webhooks configured
- [ ] **Encore Cloud**: App linked, environments created
- [ ] **Sanity**: Project created, datasets setup, tokens generated
- [ ] **PostHog**: Project created, consent configured
- [ ] **Resend**: Domain verified, sender address verified
- [ ] **Better Uptime**: Uptime checks configured

### Optional Accounts

- [ ] **Footbar**: Developer account, OAuth app registered (Phase 2)
- [ ] **Google Cloud**: Calendar API enabled (Phase 2)
- [ ] **Microsoft Azure**: App registration created (Phase 2)

---

## Secrets Configuration

All secrets set in production environment:

### Identity Service
- [ ] `BetterAuthSecret`
- [ ] `GoogleClientSecret` (if using Google OAuth)
- [ ] `AppleClientSecret` (if using Apple Sign In)
- [ ] `MicrosoftClientSecret` (if using Microsoft OAuth)

### Commerce Service
- [ ] `StripeSecretKey` (live key: sk_live_...)
- [ ] `StripeWebhookSecret`
- [ ] `StripeConnectWebhookSecret`

### Notifications Service
- [ ] `ResendApiKey`
- [ ] `ExpoAccessToken` (optional)

### Safety Service
- [ ] `PickupCodePepper`

### Wearables Service (Phase 2)
- [ ] `FootbarClientSecret`
- [ ] `FootbarTokenEncryptionKey`
- [ ] `FootbarWebhookPathToken`

### Calendar Sync Service (Phase 2)
- [ ] `GoogleCalendarClientSecret`
- [ ] `MicrosoftCalendarClientSecret`
- [ ] `CalendarTokenEncryptionKey`

### Cloudflare Workers
- [ ] `SANITY_API_TOKEN` (landing)
- [ ] `REVALIDATE_SECRET` (landing)

### CI/CD
- [ ] `CLOUDFLARE_API_TOKEN`
- [ ] `EXPO_TOKEN`
- [ ] `ENCORE_API_KEY`

---

## Backend Deployment

- [ ] Encore environment created: `production`
- [ ] Environment variables set (FOOTBAR_*, GOOGLE_*, etc.)
- [ ] Secrets configured and verified
- [ ] Database migrations run successfully
- [ ] Health endpoint accessible: `https://api.academorix.com/health`
- [ ] Custom domain configured: `api.academorix.com`
- [ ] SSL certificate valid
- [ ] CORS allows production origins

---

## Frontend Deployment

### Console (app.academorix.com)

- [ ] Build successful with production env vars
- [ ] Deployed to Cloudflare Workers
- [ ] Custom domain working: `app.academorix.com`
- [ ] Sign-in flow tested
- [ ] API connectivity verified
- [ ] Key user paths tested (athletes, teams, schedule)

### Landing (academorix.com)

- [ ] Build successful: `build:cf`
- [ ] Deployed to Cloudflare Workers
- [ ] Custom domain working: `academorix.com`
- [ ] Sanity CMS content imported
- [ ] Pages load correctly (home, pricing, features)
- [ ] Demo form submits
- [ ] Language/currency switchers work

### Mobile App

- [ ] EAS build successful (iOS)
- [ ] EAS build successful (Android)
- [ ] Apple App Store submission complete
- [ ] Google Play submission complete
- [ ] OTA update channel configured: `production`
- [ ] Associated domains configured (iOS)
- [ ] App Links configured (Android)
- [ ] Deep linking tested
- [ ] Push notifications working
- [ ] Sign-in flows tested on device
- [ ] Key features tested (coach today, attendance, family home)

---

## Monitoring & Alerting

- [ ] Encore Cloud alerts configured (error rate, latency, CPU)
- [ ] Cloudflare alerts configured (Worker errors, billing)
- [ ] EAS crash alerts configured
- [ ] PostHog dashboards created
- [ ] Uptime monitoring active (Better Uptime or UptimeRobot)
- [ ] Slack integration configured (#alerts, #incidents)
- [ ] On-call rotation established
- [ ] Status page created (if applicable)

---

## Post-Deployment Verification

### Backend Health

```bash
curl https://api.academorix.com/health
# Expected: {"status": "ok", ...}
```

- [ ] Health check passes
- [ ] Auth endpoint responds (401 expected)
- [ ] Database connectivity verified

### Console Health

```bash
curl https://app.academorix.com
# Expected: 200, HTML response
```

- [ ] Console loads in browser
- [ ] Sign-in page renders
- [ ] API calls succeed after sign-in

### Landing Health

```bash
curl https://academorix.com
# Expected: 200, HTML response
```

- [ ] Landing page loads
- [ ] Navigation works
- [ ] Content renders correctly
- [ ] Forms submit successfully

### Mobile App Health

- [ ] App available in TestFlight (iOS)
- [ ] App available in Google Play (Android)
- [ ] Sign-in works on device
- [ ] Deep links open app
- [ ] Push notifications deliver

---

## Rollback Readiness

- [ ] Rollback procedures documented and reviewed
- [ ] Team trained on rollback commands
- [ ] Recovery time objective (RTO) defined: < 1 hour
- [ ] Recovery point objective (RPO) defined: < 1 hour
- [ ] Database backup verified
- [ ] Previous deployment artifacts available

---

## Compliance & Legal

- [ ] Privacy policy published
- [ ] Terms of service published
- [ ] Cookie consent implemented
- [ ] Data processing agreements signed (Stripe, etc.)
- [ ] Data retention policies documented
- [ ] GDPR/CCPA compliance reviewed

---

## Team Readiness

- [ ] Ops team trained on deployment procedures
- [ ] On-call schedule published
- [ ] Incident response contacts documented
- [ ] Escalation paths defined
- [ ] Communication channels established (#incidents, status page)

---

## Sign-Off

### Technical Lead

**I confirm that all technical checkpoints have been met and the system is ready for production deployment.**

- **Name**: _______________________________
- **Role**: Technical Lead
- **Date**: _______________________________
- **Signature**: _______________________________

### Operations Lead

**I confirm that all operational checkpoints have been met, monitoring is configured, and the ops team is ready to support production.**

- **Name**: _______________________________
- **Role**: Operations Lead
- **Date**: _______________________________
- **Signature**: _______________________________

### Product Owner

**I confirm that all functional requirements are met and the product is ready for production release.**

- **Name**: _______________________________
- **Role**: Product Owner
- **Date**: _______________________________
- **Signature**: _______________________________

### Security Lead (if applicable)

**I confirm that security requirements are met and the system is approved for production.**

- **Name**: _______________________________
- **Role**: Security Lead
- **Date**: _______________________________
- **Signature**: _______________________________

---

## Notes

**Deployment Date**: _______________________________

**Deployed By**: _______________________________

**Deployment Version**: _______________________________

**Issues Encountered**:
```
[Document any issues during deployment]
```

**Post-Deployment Actions Required**:
```
[Document any follow-up actions]
```

---

**Document Version**: 2026-09-30  
**Next Review**: Before first production deployment
