# Academorix — Monitoring and Alerting Setup

**Version**: 2026-09-30  
**Status**: Pre-production

---

## Overview

This document describes monitoring, logging, and alerting for Academorix production environment.

---

## Table of Contents

1. [Monitoring Architecture](#monitoring-architecture)
2. [Metrics Collection](#metrics-collection)
3. [Log Aggregation](#log-aggregation)
4. [Alerting](#alerting)
5. [Dashboards](#dashboards)
6. [Uptime Monitoring](#uptime-monitoring)
7. [Incident Response](#incident-response)

---

## Monitoring Architecture

### Stack Overview

| Layer | Tool | Purpose |
|-------|------|---------|
| **Backend** | Encore Cloud | Built-in metrics, logs, traces |
| **Frontend** | Cloudflare Analytics | Workers metrics, logs |
| **Mobile** | EAS Insights | Crash reports, OTA metrics |
| **Product** | PostHog | Product analytics, session replay |
| **Uptime** | Better Uptime | External uptime checks |
| **Alerting** | Slack + Email | Incident notifications |

---

## Metrics Collection

### Backend Metrics (Encore Cloud)

Encore Cloud automatically collects:

**Application Metrics**:
- Request count (per endpoint)
- Request latency (P50, P95, P99)
- Error rate (4xx, 5xx)
- Active requests
- Request size

**Infrastructure Metrics**:
- CPU utilization
- Memory utilization
- Network I/O
- Database connections
- Queue depth (if using Pub/Sub)

**Custom Metrics** (add via `encore.dev/metrics`):
- Business metrics: signups, payments, invoices
- Domain events: athletes registered, sessions created

**Access Metrics**:
```bash
# View metrics in Encore Cloud dashboard
# Dashboard → App → Metrics
```

### Frontend Metrics (Cloudflare)

**Workers Analytics**:
- Requests (total, by route)
- Error rate
- CPU time
- Memory usage
- Bandwidth

**Access via**:
```bash
# CLI
npx wrangler analytics

# Dashboard
# https://dash.cloudflare.com → Workers → Analytics
```

**Custom Analytics** (add via Wrangler Analytics Engine):
```typescript
// Example: Track page views
await env.ANALYTICS.writeDataPoint({
  indexes: [request.url],
  doubles: [loadTime],
  blobs: [userAgent],
});
```

### Mobile Metrics (EAS Insights)

**Crash Reports**:
- Crash count (by build, device, OS)
- Crash groups (stack traces)
- Affected users

**Usage Metrics**:
- Active users (DAU, MAU)
- Session length
- Retention cohorts

**OTA Metrics**:
- Update adoption rate
- Update failures

**Access via**:
```bash
# CLI
eas insights:crashes --platform ios
eas insights:users --platform android

# Dashboard
# https://expo.dev/accounts/<account>/projects/academorix-mobile
```

### Product Analytics (PostHog)

**Events** (tracked via `packages/analytics`):
- User signup
- User login
- Page views
- Feature usage
- Conversion funnels

**Privacy**:
- No PII in events (athlete/person IDs redacted)
- Consent required (PostHog only loads after consent)
- Session replay masked (no sensitive fields)

**Access via**:
- PostHog Dashboard: `https://posthog.com/app/<project>`
- API: `POST https://posthog.com/api/event/`

---

## Log Aggregation

### Backend Logs (Encore)

**Structured Logging** (use `encore.dev/log`):
```typescript
import log from "encore.dev/log";

log.info("User signed in", { userId, tenantId });
log.error("Payment failed", { error, invoiceId });
log.warn("Rate limit approaching", { endpoint, tenantId });
```

**Log Levels**:
- `debug`: Development only, stripped in production
- `info`: Standard events
- `warn`: Anomalies, recoverable errors
- `error`: Failures, exceptions

**Log Retention**:
- Production: 30 days
- Staging: 7 days
- Development: 1 day

**Access Logs**:
```bash
# CLI
encore logs --env production --follow

# Filter
encore logs --env production --service identity --since 1h

# Dashboard
# Encore Cloud → App → Logs
```

### Frontend Logs (Cloudflare)

**Workers Logs**:
```bash
# CLI
npx wrangler tail

# Filter
npx wrangler tail --format json | jq 'select(.event.request.url | contains("api"))'
```

**Structured Logging** (in Worker):
```typescript
console.log(JSON.stringify({
  level: "info",
  message: "Request processed",
  path: request.url,
  duration: elapsed,
  tenantId: tenant?.id,
}));
```

**Log Retention**: 7 days (Cloudflare default)

### Mobile Logs

**Crash Logs**: Collected by EAS, available in dashboard

**Debug Logs**: 
- Local: Metro bundler console
- Production: Not sent by default
- Remote logging: Integrate with Sentry or Bugsnag (Phase 2)

---

## Alerting

### Encore Cloud Alerts

**Configure in Encore Cloud dashboard**:

1. **Go to**: Dashboard → App → Settings → Alerts
2. **Add alert channel**:
   - Slack
   - Email
   - PagerDuty
   - Webhook

3. **Configure alerts**:

| Alert | Condition | Severity | Response Time |
|-------|-----------|----------|---------------|
| High error rate | > 1% over 5 min | Critical | 5 min |
| Latency P99 | > 5s over 5 min | High | 15 min |
| Database CPU | > 90% over 5 min | High | 15 min |
| Memory usage | > 90% over 5 min | High | 15 min |
| Request failures | > 10 failures over 1 min | Critical | 5 min |

### Cloudflare Alerts

**Configure in Cloudflare dashboard**:

1. **Go to**: Notifications → Alerts
2. **Create alerts**:

| Alert | Condition | Destination |
|-------|-----------|-------------|
| Worker error rate | > 5% over 10 min | ops@academorix.com |
| Worker CPU limit | > 90% of limit | Slack #alerts |
| Billing limit | > 80% of limit | finance@academorix.com |

### EAS Alerts

**Configure in Expo dashboard**:

1. **Go to**: Project Settings → Alerts
2. **Enable**:
   - Build failures (email)
   - Update failures (Slack)
   - Spike in crashes (Slack)

### Custom Alerts (Encore)

**Threshold alerts** (via Encore Cloud):

```typescript
// Example: Alert when queue depth is high
import { metrics } from "encore.dev/metrics";

metrics.gauge("queue_depth", () => getQueueDepth());

// Configure alert in dashboard:
// queue_depth > 100 for 5 minutes → alert
```

**Business alerts** (via PostHog):
- Signup drop: < 10 signups in 24h (anomaly)
- Payment failures: > 5% failure rate
- Feature adoption: < 100 uses in 7 days (new feature)

---

## Dashboards

### Encore Cloud Dashboard

**Built-in**:
- Request volume
- Error rate
- Latency distribution
- Service map
- Database queries

**Access**: `https://encore.dev/dashboard/<app-id>`

### Cloudflare Analytics

**Built-in**:
- Workers analytics
- Zone analytics (requests, bandwidth)
- Security events

**Access**: `https://dash.cloudflare.com`

### PostHog Dashboard

**Custom Dashboards**:

**Executive Dashboard**:
- Active users (DAU/MAU)
- Signups per day
- Conversion rate
- Revenue

**Product Dashboard**:
- Funnel: Signup → First Payment
- Feature usage (per module)
- Retention cohorts

**Mobile Dashboard**:
- App crashes per build
- OTP update adoption
- Session length

**Access**: `https://posthog.com/app/<project>/dashboards`

### Custom Grafana Dashboard (Optional)

If Encore Cloud metrics export is enabled (Phase 2):

```yaml
# grafana/dashboards/academorix.json
{
  "dashboard": {
    "title": "Academorix Production",
    "panels": [
      {
        "title": "Request Rate",
        "type": "graph",
        "targets": [
          { "expr": "rate(http_requests_total[5m])" }
        ]
      },
      {
        "title": "Error Rate",
        "type": "graph",
        "targets": [
          { "expr": "rate(http_requests_total{status=~\"5..\"}[5m])" }
        ]
      }
    ]
  }
}
```

---

## Uptime Monitoring

### Better Uptime Setup

**Create checks**:

| Endpoint | URL | Interval | Timeout | Expected Status |
|----------|-----|----------|---------|-----------------|
| Backend health | https://api.academorix.com/health | 1 min | 30s | 200 |
| Console | https://app.academorix.com | 1 min | 30s | 200 |
| Landing | https://academorix.com | 1 min | 30s | 200 |
| Backend auth | https://api.academorix.com/auth/me | 5 min | 30s | 401 |

**Configure notifications**:
- Email: ops-oncall@academorix.com
- Slack: #alerts
- SMS: On-call engineer (Critical only)

**Status page**: `https://status.academorix.com` (optional)

### Alternative: UptimeRobot

Free tier alternative (if Better Uptime not budgeted):

1. Create account at https://uptimerobot.com
2. Add monitors for same endpoints
3. Configure email + Slack alerts
4. Enable public status page

---

## Incident Response

### Incident Severity Levels

| Level | Name | Criteria | Response Time | Escalation |
|-------|------|----------|---------------|------------|
| P1 | Critical | Complete outage, security breach | 5 min | Page on-call immediately |
| P2 | High | Major feature broken, degradation | 15 min | Slack #incidents, notify lead |
| P3 | Medium | Minor feature broken, workaround exists | 1 hour | Add to queue, business hours |
| P4 | Low | Cosmetic issue, enhancement | 24 hours | Backlog, next sprint |

### Incident Workflow

#### 1. Detection

- Alert fired (Encore/Cloudflare/Uptime)
- User report
- Monitoring review

#### 2. Triage

```bash
# Assess scope
curl -f https://api.academorix.com/health
encore logs --env production --since 10m | grep -i error
npx wrangler tail --format json | grep -i error
```

#### 3. Respond

**P1 Response** (< 5 min):
```markdown
# Incident starting
- Announce in #incidents
- Open incident channel (#incident-YYYY-MM-DD)
- Assign incident lead
- Begin troubleshooting

# Initial assessment
- What: [brief description]
- Impact: [X users, Y% of traffic]
- Started: [timestamp]
- Lead: @username
```

**Rollback decision** (see ROLLBACK-PROCEDURES.md):
- If deployment caused issue: Rollback immediately
- If data corruption: Isolate, assess, restore
- If third-party: Check provider status, disable if necessary

#### 4. Communicate

**Internal**:
- Update #incidents every 30 min during P1/P2
- Update incident channel with findings
- Notify stakeholders

**External** (if user-facing):
- Update status page
- Send user notification (if severe)

**Template**:
```markdown
## Incident Update

**Status**: Investigating / Identified / Monitoring / Resolved
**Update**: [What's happening, what's being done]
**Next update**: [time]
```

#### 5. Resolve

- Fix deployed
- Monitors confirmed healthy
- Impact assessed
- Incident marked resolved

#### 6. Post-Mortem

**Timeline**: Within 5 business days (P1/P2)

**Format**:
```markdown
# Post-Mortem: [Incident Name]

## Summary
- **Date**: YYYY-MM-DD
- **Duration**: X hours Y minutes
- **Impact**: [users affected, features broken]
- **Severity**: P1/P2/P3

## Timeline
- HH:MM - Alert fired
- HH:MM - Investigation started
- HH:MM - Root cause identified
- HH:MM - Fix deployed
- HH:MM - Incident resolved

## Root Cause
[What caused the issue]

## Contributing Factors
- [Factor 1]
- [Factor 2]

## Impact
- **Users affected**: X
- **Features affected**: [list]
- **Revenue impact**: [if applicable]

## Resolution
[How the issue was fixed]

## Action Items
- [ ] [Action 1] - @owner - Due date
- [ ] [Action 2] - @owner - Due date

## Lessons Learned
**What went well**:
- [Point 1]

**What could be improved**:
- [Point 1]

**Where we got lucky**:
- [Point 1]
```

---

## Monitoring Checklist

### Daily (Automated)

- [x] Uptime checks running
- [x] Error rate < 0.1%
- [x] P95 latency < 2s
- [x] Crash-free users > 99.9%

### Weekly (Manual Review)

- [ ] Review error logs (Encore + Cloudflare)
- [ ] Review crash reports (EAS)
- [ ] Check PostHog funnels
- [ ] Verify alerts are firing correctly
- [ ] Update dashboards if needed

### Monthly

- [ ] Review incident reports
- [ ] Update runbooks with learnings
- [ ] Check log retention
- [ ] Verify backup integrity
- [ ] Audit alert configurations

### Quarterly

- [ ] Rotate secrets (if scheduled)
- [ ] Review monitoring tools pricing
- [ ] Assess new monitoring needs
- [ ] Update SLA targets

---

## Monitoring Tools Access

| Tool | URL | Access |
|------|-----|--------|
| Encore Cloud | https://encore.dev/dashboard | ops@academorix.com |
| Cloudflare | https://dash.cloudflare.com | ops@academorix.com |
| EAS | https://expo.dev | ops@academorix.com |
| PostHog | https://posthog.com | ops@academorix.com |
| Better Uptime | https://betteruptime.com | ops@academorix.com |
| Slack | #alerts, #incidents | All engineers |

---

## Useful Commands

```bash
# Backend logs
encore logs --env production --follow
encore logs --env production --service identity --since 1h
encore logs --env production --level error

# Frontend logs
npx wrangler tail
npx wrangler tail --format pretty
npx wrangler tail --env staging

# Mobile insights
eas insights:crashes --platform ios --period 7d
eas insights:users --platform android
eas insights:retention --platform ios

# Uptime check
curl -w "@curl-format.txt" -o /dev/null -s https://api.academorix.com/health
```

---

**Document Controller**: ops-oncall@academorix.com  
**Last Updated**: 2026-09-30  
**Next Review**: Before first production deployment
