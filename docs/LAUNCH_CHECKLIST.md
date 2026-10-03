# Launch Day Checklist

> **Purpose**: Step-by-step checklist for production launch day
> **Last Updated**: 2026-09-30

---

## Pre-Launch (T-24h)

### Infrastructure Readiness

- [ ] **DNS configured and propagated**
  - [ ] api.academorix.com → Encore Cloud
  - [ ] app.academorix.com → Cloudflare Workers (console)
  - [ ] www.academorix.com → Cloudflare Workers (landing)
  - [ ] academorix.com → redirect to www

- [ ] **SSL certificates valid**
  - [ ] api.academorix.com (Encore auto-managed)
  - [ ] app.academorix.com (Cloudflare auto-managed)
  - [ ] www.academorix.com (Cloudflare auto-managed)

- [ ] **Secrets configured**
  - [ ] BetterAuthSecret (Encore)
  - [ ] StripeSecretKey (Encore)
  - [ ] StripeWebhookSecret (Encore)
  - [ ] ResendApiKey (Encore)
  - [ ] PostHogApiKey (Encore)
  - [ ] PickupCodePepper (Encore)
  - [ ] SanityApiToken (Cloudflare Workers)
  - [ ] Mobile environment variables (EAS)

- [ ] **Database ready**
  - [ ] Production database provisioned
  - [ ] Migrations run successfully
  - [ ] Connection verified

- [ ] **Monitoring active**
  - [ ] PostHog dashboard configured
  - [ ] Status page live (status.academorix.com)
  - [ ] Uptime monitoring configured
  - [ ] Alerts configured (email/Slack/PagerDuty)

### Code Readiness

- [ ] **All tests passing**
  ```bash
  pnpm verify
  ```

- [ ] **Backend build succeeds**
  ```bash
  cd services && pnpm build
  ```

- [ ] **Console build succeeds**
  ```bash
  pnpm --filter @academorix/console build:prod
  ```

- [ ] **Landing build succeeds**
  ```bash
  pnpm --filter @academorix/web build:cf
  ```

- [ ] **Mobile builds succeed**
  ```bash
  eas build --platform ios --profile production
  eas build --platform android --profile production
  ```

### Team Readiness

- [ ] **On-call engineer assigned**
- [ ] **Escalation path documented**
- [ ] **Communication channels open**
  - [ ] Slack: #launch
  - [ ] Status page configured
  - [ ] Support email ready: support@academorix.com

### Legal & Compliance

- [ ] **Privacy policy published**
- [ ] **Terms of service published**
- [ ] **Cookie policy published**
- [ ] **GDPR compliance verified** (if applicable)
- [ ] **Data processing agreements signed** (Stripe, etc.)

### Rollback Readiness

- [ ] **Previous stable version identified**
- [ ] **Rollback procedure tested**
- [ ] **Database backup verified**
- [ ] **Rollback decision matrix documented**

---

## Launch Day (T-0)

### T-1 Hour (09:00)

#### Final Preparations

- [ ] **09:00 - Team standup**
  - Review launch checklist
  - Assign roles:
    - Deployment lead
    - Monitoring lead
    - Communications lead
  - Confirm all systems green

- [ ] **09:15 - Final backup**
  ```bash
  # Database snapshot
  encore database snapshot --env production
  
  # Verify backup
  encore database snapshots --env production
  ```

- [ ] **09:30 - Open monitoring dashboards**
  - PostHog live dashboard
  - Encore metrics dashboard
  - Cloudflare analytics
  - Stripe dashboard
  - Status page admin

- [ ] **09:45 - Final checks**
  - [ ] All secrets confirmed
  - [ ] DNS propagated
  - [ ] SSL valid
  - [ ] No active incidents
  - [ ] Team ready

### T-0 Launch (10:00)

#### Phase 1: Backend (10:00-10:30)

- [ ] **10:00 - Deploy backend**
  ```bash
  # Deploy to Encore Cloud
  encore deploy --env production
  ```

- [ ] **10:10 - Verify backend health**
  ```bash
  # Health check
  curl https://api.academorix.com/health
  
  # Expected: 200 OK
  ```

- [ ] **10:15 - Test authentication**
  ```
  - Sign up new account
  - Sign in with existing account
  - Sign out
  - Password reset flow
  ```

- [ ] **10:20 - Test critical flows**
  ```
  - Create athlete (console)
  - Enroll athlete in team
  - Create session
  - RSVP (mobile/app)
  - Create invoice
  - Process payment (test card)
  ```

- [ ] **10:30 - Backend confirmed healthy**
  - [ ] Health endpoint returning 200
  - [ ] Auth flows working
  - [ ] Core API endpoints responding
  - [ ] Response times normal

#### Phase 2: Web Apps (10:30-11:00)

- [ ] **10:30 - Deploy console**
  ```bash
  cd apps/console
  pnpm build:prod
  wrangler deploy --env production
  ```

- [ ] **10:40 - Deploy landing**
  ```bash
  cd apps/web
  pnpm build:cf
  wrangler deploy
  ```

- [ ] **10:50 - Verify web apps**
  ```
  - Console loads: https://app.academorix.com
  - Landing loads: https://www.academorix.com
  - Sign-in works (console)
  - Sign-up works (landing)
  - All pages rendering correctly
  ```

- [ ] **11:00 - Web apps confirmed healthy**
  - [ ] Console accessible
  - [ ] Landing accessible
  - [ ] SSL valid
  - [ ] No console errors

#### Phase 3: Enable Traffic (11:00)

- [ ] **11:00 - Enable public traffic**
  - Remove any maintenance pages
  - Enable DNS (if was disabled)
  - Enable sign-up (if was disabled)

- [ ] **11:05 - Announce launch**
  - Update status page: "All Systems Operational"
  - Send team notification: "Launch complete"
  - Social media announcement (if applicable)

### T+1 Hour (11:00-12:00)

#### Monitoring

- [ ] **11:00 - Monitor closely (15 min window)**
  - [ ] API response times normal (<200ms P50)
  - [ ] Error rate low (<1%)
  - [ ] No auth failures
  - [ ] Payment flow working

- [ ] **11:15 - First real user tests**
  ```
  - Sign-up from public user
  - Complete onboarding
  - Create athlete
  - Enroll in team
  - Process payment
  ```

- [ ] **11:30 - Verify all services**
  - [ ] Backend: https://api.academorix.com/health
  - [ ] Console: https://app.academorix.com
  - [ ] Landing: https://www.academorix.com
  - [ ] Mobile: App Store/TestFlight build live

- [ ] **11:45 - Check third-party integrations**
  - [ ] Stripe: Payments processing
  - [ ] Resend: Emails sending
  - [ ] PostHog: Events tracking
  - [ ] Sanity: Content loading

### T+2 Hours (12:00)

- [ ] **12:00 - Review metrics**
  - User sign-ups: [COUNT]
  - Active users: [COUNT]
  - Error rate: [%]
  - Average response time: [ms]

- [ ] **12:30 - First smoke tests (all user types)**
  ```
  Coach:
  - Sign in
  - View Today screen
  - Mark attendance
  
  Family:
  - Sign in
  - View children
  - RSVP for session
  - Pay invoice
  
  Athlete:
  - Sign in
  - View schedule
  - Self-RSVP
  
  Console Admin:
  - Sign in
  - Create athlete
  - Create invoice
  - Generate report
  ```

- [ ] **13:00 - Launch declared successful**
  - Update status page
  - Notify stakeholders
  - Document any issues

---

## Post-Launch (T+24h)

### Day 1 Review

- [ ] **Metrics review**
  - [ ] User sign-ups (vs target)
  - [ ] Active users (vs target)
  - [ ] Error rates (vs target)
  - [ ] Payment volume (vs target)
  - [ ] Support tickets (count + categories)

- [ ] **Performance review**
  - [ ] API response times
  - [ ] Database query performance
  - [ ] CDN cache hit rates
  - [ ] Mobile app performance

- [ ] **User feedback**
  - [ ] App Store reviews
  - [ ] Support tickets
  - [ ] User emails
  - [ ] Social media mentions

- [ ] **Bug triage**
  - [ ] Critical bugs (fix immediately)
  - [ ] Major bugs (fix within 24h)
  - [ ] Minor bugs (fix next sprint)

- [ ] **Documentation updates**
  - [ ] Runbooks updated
  - [ ] Known issues documented
  - [ ] FAQ updated

---

## Go/No-Go Decision

### GREEN LIGHT Criteria

All must be ✅ for launch:

- [ ] All tests passing (`pnpm verify`)
- [ ] All services healthy
- [ ] Performance within targets
- [ ] Security audit passed
- [ ] Monitoring active
- [ ] Alerts configured
- [ ] Rollback tested
- [ ] Runbooks documented
- [ ] Team trained on support
- [ ] Status page configured
- [ ] Legal/compliance verified

### RED LIGHT Criteria

Any one = STOP:

- [ ] Critical bug in core flow
- [ ] High/critical security vulnerability
- [ ] Performance regression >50%
- [ ] Data loss in migration
- [ ] Compliance violation
- [ ] Payment processing failure
- [ ] Authentication failure

---

## Rollback Decision

If any of the following occur, **ROLLBACK IMMEDIATELY**:

| Metric | Threshold | Action |
|--------|-----------|--------|
| Error rate | >10% | Rollback |
| API response time | >5s (P99) | Rollback |
| Payment failure rate | >5% | Rollback |
| Auth failure rate | >5% | Rollback |
| Data corruption | Any | Rollback + restore |
| Critical security breach | Any | Rolldown + patch |

### Rollback Procedure

```bash
# Backend
encore rollback --env production

# Console
wrangler rollback

# Landing
wrangler rollback

# Mobile (EAS Update)
eas update:rollback --channel production

# Mobile (App Store)
# - Previous build still available in TestFlight
# - Resubmit previous version to App Store (1-2 days)
```

---

## Communication Templates

### Internal: Launch Started

```
🚀 Academorix Production Launch Started

Time: [TIME]
Status: Deployment in progress
Link: https://status.academorix.com
Engineer on-call: [NAME]

Next update: T+30 minutes
```

### Internal: Launch Complete

```
✅ Academorix Production Launch Complete

Time: [TIME]
Duration: [X] minutes
Status: All systems operational
Metrics:
- Sign-ups: [COUNT]
- Active users: [COUNT]
- Error rate: [X]%

Link: https://status.academorix.com
```

### Internal: Rollback Initiated

```
⚠️ Academorix Production Rollback Initiated

Time: [TIME]
Reason: [REASON]
Engineer: [NAME]

Estimated time to resolution: [X] minutes
Next update: [TIME]
```

### External: Status Page

**All Systems Operational**
> Academorix is operating normally. All services are available.

**Degraded Performance**
> We're investigating elevated error rates. Some users may experience delays.

**Major Outage**
> We're experiencing a major outage. Our team is working to restore service.

---

## Contact List

| Role | Name | Phone | Slack |
|------|------|-------|-------|
| Deployment Lead | | | |
| Backend On-Call | | | |
| Frontend On-Call | | | |
| Mobile On-Call | | | |
| Support Lead | | | |
| CTO | | | |

---

## Notes

- Keep this checklist updated during launch
- Document any deviations from plan
- Take screenshots of key metrics
- Save logs for postmortem
- Celebrate success! 🎉

---

**Document Version**: 1.0.0
**Last Updated**: 2026-09-30
