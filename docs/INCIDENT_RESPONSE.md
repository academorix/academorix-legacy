# Incident Response Plan

> **Purpose**: Structured response to production incidents
> **Last Updated**: 2026-09-30

---

## Severity Levels

### SEV-1 (Critical)

**Definition**: Complete service outage, data breach, or critical security vulnerability

**Examples**:
- API completely down (all users affected)
- Database corruption or data loss
- Payment processing completely failed
- Security breach with PII exposure
- Authentication system down (all users can't log in)

**Response SLA**:
- Acknowledge: 5 minutes
- Update: Every 15 minutes
- Resolution: 1 hour

**Escalation**: Immediate page to CTO

### SEV-2 (Major)

**Definition**: Significant degradation, core features unavailable to many users

**Examples**:
- Elevated error rate (>5%)
- API >5s latency
- Console or Landing down
- Payment failures for specific users
- Authentication issues (specific providers)

**Response SLA**:
- Acknowledge: 15 minutes
- Update: Every 30 minutes
- Resolution: 4 hours

**Escalation**: Page to Service Lead

### SEV-3 (Minor)

**Definition**: Limited impact, workaround available

**Examples**:
- Specific feature broken (non-critical)
- Intermittent errors (<1%)
- Performance degradation (noticeable but usable)
- Staging environment issues

**Response SLA**:
- Acknowledge: 1 hour (business hours)
- Update: Daily
- Resolution: 24 business hours

**Escalation**: Slack mention to On-Call Engineer

---

## Incident Response Lifecycle

### Phase 1: Detection (0-5 minutes)

**Source**: Alert (PagerDuty, Slack, StatusCake) or User Report

**Actions**:
1. Acknowledge alert in PagerDuty/Slack
2. Join incident channel: `#incident-[DATE]` (create if needed)
3. Post initial message:
   ```
   🚨 INCIDENT: [Brief Description]
   Severity: SEV-[1/2/3]
   Detector: [Alert Name or User]
   Incident Lead: [Your Name]
   Timeline: https://[INCIDENT_CHANNEL]
   ```

### Phase 2: Triage (5-15 minutes)

**Actions**:
1. Assign Incident Lead (first responder unless hand-off)
2. Check dashboards:
   - [ ] PostHog: Error rates, active users
   - [ ] Encore: API metrics, database health
   - [ ] Cloudflare: Workers status, analytics
   - [ ] Stripe: Payment success rates
3. Check recent deployments:
   ```bash
   # Backend
   encore deployment list --env production --limit 5
   
   # Web apps
   wrangler deployment list
   ```
4. Classify severity
5. Post update to incident channel:
   ```
   ⚡ UPDATE: [Current Status]
   Severity: SEV-[1/2/3]
   Impact: [User Impact]
   Recent Changes: [Any relevant deployments]
   Next Steps: [Investigation Plan]
   ```

### Phase 3: Mitigation (15-30 minutes)

**Decision**: Rollback or Fix Forward?

| Scenario | Action |
|----------|--------|
| Issue started after deployment | Rollback immediately |
| High error rate (>10%) | Rollback immediately |
| Data corruption | Database restore |
| Security breach | Rotate secrets + block IPs |
| Intermittent issue | Investigate before rollback |

**Rollback Commands** (see [ROLLBACK_PLAN.md](./ROLLBACK_PLAN.md)):

```
# Backend
encore rollback --env production

# Web apps
wrangler rollback

# Mobile (OTA)
eas update:rollback --channel production
```

**Mitigation Options**:
- [ ] Rollback deployment
- [ ] Disable feature flag
- [ ] Scale up resources
- [ ] Block malicious IPs
- [ ] Enable fallback service
- [ ] Put up maintenance page

### Phase 4: Resolution (30-60 minutes)

**Actions**:
1. Verify service restored
   - [ ] Health check returns 200
   - [ ] Error rate <1%
   - [ ] Test critical flow end-to-end
2. Monitor for stability (15 minutes)
3. Update stakeholders:
   - [ ] Status page: "Resolved"
   - [ ] Slack: #general (if widespread)
   - [ ] Email affected users (if SEV-1)
4. Close incident channel with summary:
   ```
   ✅ RESOLVED: [Incident Name]
   Duration: [X] hours [Y] minutes
   Impact: [User Impact]
   Root Cause: [If Known]
   Postmortem: Will be scheduled
   ```

### Phase 5: Postmortem (24-48 hours)

**Postmortem Document**: `docs/postmortems/[DATE]-[INCIDENT].md`

**Sections**:
1. Summary (2-3 sentences)
2. Impact (users affected, duration)
3. Timeline (all events with timestamps)
4. Root Cause
5. Trigger (what caused it)
6. Detection (how it was detected)
7. Resolution
8. Action Items (with owners + deadlines)
9. Lessons Learned
10. Appendix (logs, screenshots)

**Review Meeting**:
- Schedule within 48 hours
- Invite: Incident responders + stakeholders
- Focus: Action items, not blame

---

## On-Call Responsibilities

### On-Call Engineer

**Schedule**: Rotating weekly (see PagerDuty)

**Responsibilities**:
1. Acknowledge alerts within 5 minutes
2. Triage and classify severity
3. Mitigate or escalate
4. Communicate status
5. Document timeline
6. Hand-off if longer than 8 hours

**Escalation**:
- After 15 min without resolution → Page Service Lead
- After 30 min without resolution → Page Backend Lead
- After 60 min without resolution → Page CTO

**Compensation**:
- [Define on-call compensation policy]

### On-Call Tools

- **PagerDuty**: `https://academorix.pagerduty.com`
- **On-Call Schedule**: `[PAGERDUTY_SCHEDULE_URL]`
- **Escalation Policy**: `[PAGERDUTY_ESCALATION_URL]`

---

## Communication Channels

### Internal

| Channel | Purpose |
|---------|---------|
| `#incident-active` | Active incidents (create new channel per incident) |
| `#engineering` | Engineering team notifications |
| `#general` | Company-wide update (SEV-1 only) |
| `#support` | Coordinate with support team |

### External

| Channel | Purpose |
|---------|---------|
| Status page: `https://status.academorix.com` | User-facing status |
| Support email: `support@academorix.com` | User questions |
| Social media: Twitter/X | Public announcements (SEV-1) |

---

## Communication Templates

### Template 1: Incident Acknowledged (Internal)

```
🚨 INCIDENT DECLARED: [Name]

Severity: SEV-[1/2/3]
Status: Investigating
Incident Lead: @username
Impact: [Brief description]
Channel: #incident-[DATE]

Timeline: Creating...
Next Update: [+15 min]
```

### Template 2: Status Update (Internal)

```
⚡ UPDATE [+X min]

Status: [Investigating/Mitigating/Monitoring]
Current Findings: [What we know]
Actions Taken: [What we've done]
Next Steps: [What we're doing]

Metrics:
- Error Rate: [X]%
- Latency: [X]ms
- Users Affected: [X]
```

### Template 3: Severity Escalation (Internal)

```
⚠️ SEVERITY ESCALATION: SEV-[X] → SEV-[Y]

Reason: [Why]
Page: @[Service Lead/CTO]

Next Update: [+15 min]
```

### Template 4: Incident Resolved (Internal)

```
✅ INCIDENT RESOLVED: [Name]

Duration: [X] hours [Y] minutes
Impact: [Brief summary]
Root Cause: [If known]

Postmortem: Scheduled for [DATE]
Action Items: [Link to GitHub issues]

Thank you to: @[Responders]
```

### Template 5: Status Page - Investigating

```
Title: [Service] - Degraded Performance
Status: Investigating

Message: We're currently investigating elevated error rates affecting [Service]. Some users may experience [Impact]. Our team is actively working on a resolution.

Started: [TIMESTAMP]
Updated: [TIMESTAMP]
```

### Template 6: Status Page - Identified

```
Title: [Service] - Degraded Performance
Status: Identified

Message: We've identified the issue as [Root Cause]. We're currently implementing a fix and expect service to be restored within [Timeframe].

Started: [TIMESTAMP]
Updated: [TIMESTAMP]
```

### Template 7: Status Page - Resolved

```
Title: [Service] - Resolved
Status: Operational

Message: This incident has been resolved. [Service] is now operating normally. A postmortem will be published within [X] days.

Started: [TIMESTAMP]
Resolved: [TIMESTAMP]
Duration: [X] hours [Y] minutes
```

### Template 8: Email to Affected Users (SEV-1 Only)

**Subject**: Incident Report: [Service] Degradation

```
Dear [User/Team],

On [DATE] at [TIME] UTC, we experienced an incident affecting [Service].

**What happened:**
[Brief description of issue]

**Who was affected:**
[User segment]

**What we did:**
[Actions taken to resolve]

**Outcome:**
[Resolution and current status]

**Next steps:**
[What we're doing to prevent recurrence]

We apologize for any inconvenience this may have caused. If you have any questions, please contact us at support@academorix.com.

Sincerely,
[Name]
Engineering Team
Academorix
```

---

## Monitoring & Alerting

### Critical Alerts (SEV-1)

| Alert | Threshold | Response |
|-------|-----------|----------|
| API Health Check Failure | 5 min consecutive failures | Page On-Call |
| Error Rate Spike | >10% 5xx for 5 min | Page On-Call |
| Payment Processing Down | 0 payments for 10 min | Page On-Call + Finance |
| Database Connection Pool Exhausted | 95% utilized | Page On-Call |
| Database CPU >95% | 5 min | Page On-Call |

### Important Alerts (SEV-2)

| Alert | Threshold | Response |
|-------|-----------|----------|
| Elevated Error Rate | >5% 5xx for 5 min | Slack #engineering |
| Latency P99 >5s | 5 min | Slack #engineering |
| SSL Certificate Expiring | <7 days | Slack #engineering |
| Redis Memory >90% | 5 min | Slack #engineering |

### Informational Alerts (SEV-3)

| Alert | Threshold | Response |
|-------|-----------|----------|
| Certificate Expiring | <30 days | Email |
| Disk Space >80% | 1 hour | Slack #engineering |
| Non-critical npm audit | New vulnerability | Jira ticket |

### Alerting Tools

- **PagerDuty**: Critical alerts (immediate page)
- **Slack**: Important alerts (notifications)
- **Email**: Informational (non-urgent)
- **StatusCake**: Uptime monitoring (public status page)

---

## Runbooks

### Runbook: API Error Rate Spike

**Symptom**: >5% 5xx responses for >5 minutes

**Steps**:

1. **Check logs** (5 min)
   ```bash
   # Encore logs
   encore logs --env production --since 15m --severity error
   
   # Filter by endpoint
   encore logs --env production --search "POST /athletes"
   ```

2. **Check metrics** (2 min)
   - Encore dashboard: CPU, memory, database
   - PostHog: Error distribution

3. **Identify pattern** (5 min)
   - Is it one endpoint? → Skip to step 4
   - Is it all endpoints? → Infrastructure issue, skip to step 5

4. **Check specific endpoint** (5 min)
   ```bash
   # Database query for endpoint
   encore run --env production -- psql -c "SELECT * FROM recent_errors WHERE endpoint = '/athletes' LIMIT 100"
   ```

5. **Rollback if recent deploy** (3 min)
   ```bash
   # Check recent deployments
   encore deployment list --env production --limit 3
   
   # If issue started after latest deployment
   encore rollback --env production
   ```

6. **If no rollback needed, investigate**
   - Enable debug logging
   - Reproduce issue in staging
   - Create hotfix branch

7. **Communicate** (ongoing)
   - Update incident channel every 15 min
   - Update status page if user-impacting

### Runbook: Database Performance Issue

**Symptom**: Slow queries, connection pool warnings

**Steps**:

1. **Check active connections** (2 min)
   ```bash
   encore run --env production -- psql -c "SELECT count(*) FROM pg_stat_activity"
   ```

2. **Find long-running queries** (3 min)
   ```bash
   encore run --env production -- psql -c "
     SELECT 
       pid,
       now() - pg_stat_activity.query_start AS duration,
       query,
       state
     FROM pg_stat_activity
     WHERE (now() - pg_stat_activity.query_start) > interval '1 minute'
     ORDER BY duration DESC
   "
   ```

3. **Kill worst queries** (1 min)
   ```bash
   encore run --env production -- psql -c "SELECT pg_cancel_backend(pid) FROM pg_stat_activity WHERE duration > interval '5 minutes'"
   ```

4. **Check query performance** (5 min)
   ```bash
   # Enable query logging (temporarily)
   encore run --env production -- psql -c "ALTER SYSTEM SET log_min_duration_statement = 1000"
   encore run --env production -- psql -c "SELECT pg_reload_conf()"
   ```

5. **Identify missing indexes** (5 min)
   ```bash
   encore run --env production -- psql -c "
     SELECT 
       schemaname,
       tablename,
       attname,
       n_distinct,
       correlation
     FROM pg_stats
     WHERE n_distinct > 100
     ORDER BY tablename
   "
   ```

6. **Scale up if needed** (5 min)
   - Via Encore Cloud dashboard: Scale database tier

7. **Document & fix**
   - Add index
   - Optimize query
   - Add to postmortem

### Runbook: Payment Processing Failure

**Symptom**: Payments failing in Stripe dashboard

**Steps**:

1. **Check Stripe status** (1 min)
   - https://status.stripe.com

2. **Check Stripe logs** (3 min)
   - Stripe Dashboard → Developers → Logs
   - Filter by: Failed requests

3. **Check our integration** (5 min)
   ```bash
   # Test Stripe connectivity
   encore run --env production -- curl https://api.stripe.com/v1/charges \
     -u $STRIPE_SECRET_KEY:
   
   # Check Stripe webhook endpoint
   curl https://api.academorix.com/webhooks/stripe/health
   ```

4. **If Stripe API issue**
   - Monitor Stripe status page
   - Implement queueing for payments
   - Notify affected users

5. **If our issue**
   - Check webhook logs
   - Verify API keys not rotated
   - Rollback if recent deployment

6. **Fallback: Manual processing**
   - Document manual process
   - Contact affected users
   - Process payments via Stripe Dashboard

### Runbook: Authentication System Down

**Symptom**: Users can't sign in, sign-up, or verify sessions

**Steps**:

1. **Verify scope** (2 min)
   - Try all auth methods: Email, Google, Apple
   - Check if one method works

2. **Check BetterAuth database** (3 min)
   ```bash
   # Check sessions table
   encore run --env production -- psql -c "SELECT count(*) FROM session WHERE expires_at > now()"
   
   # Check user table
   encore run --env production -- psql -c "SELECT count(*) FROM user"
   ```

3. **Check third-party providers** (2 min)
   - Google OAuth: https://status.cloud.google.com
   - Apple OAuth: Check Apple Developer status

4. **Check auth logs** (5 min)
   ```bash
   encore logs --env production --search "identity" --severity error
   ```

5. **Rollback if recent deploy** (3 min)
   ```bash
   encore deployment list --env production --limit 3
   # If identity service recently deployed:
   encore rollback --env production
   ```

6. **Emergency: Allow read-only access**
   - Enable public read mode (if implemented)
   - Or: Display maintenance message

---

## Frequently Asked Questions

### Q: Who can declare an incident?
**A**: Any engineer who detects a production-impacting issue. When in doubt, declare.

### Q: What if I'm not sure of the severity?
**A**: Start with SEV-2. It's easier to downgrade than upgrade.

### Q: How long should I investigate before rolling back?
**A**: If issue started after a deployment, rollback immediately. Otherwise:
- SEV-1: 5 minutes max
- SEV-2: 15 minutes max
- SEV-3: Fix forward

### Q: What if I don't have access to a system?
**A**: Page the Service Lead immediately. Don't waste time trying to get access.

### Q: How do I hand-off an incident?
**A**: Post in incident channel:
```
Hand-off: @[New Incident Lead]
Context: [Brief summary]
Last Update: [TIMESTAMP]
Next Update Due: [TIMESTAMP]
```

### Q: What if the issue resolves itself?
**A**: Still write a postmortem. We need to understand why it resolved.

### Q: How do I contact users during an incident?
**A**: 
- SEV-1: Email to affected segment (Marketing Lead approves)
- SEV-2: Status page + support ticket follow-up
- SEV-3: Support replies individually

### Q: What if I make it worse?
**A**: Stop immediately. Rollback to last known state. Call for help. Don't panic.

---

## Incident Metrics

Track these monthly:

| Metric | Target | Measurement |
|--------|--------|-------------|
| MTTA (Mean Time to Acknowledge) | <5 min | PagerDuty |
| MTTR (Mean Time to Resolve) | <1 hour (SEV-1) | Incident logs |
| Incidents per month | <5 | Incident count |
| SEV-1 incidents per quarter | 0 | Incident count |
| False positive alerts | <20% | Alert review |
| On-call fatigue | <2 pages/week | PagerDuty |

---

## Appendix: Useful Links

**Dashboards**:
- Encore: https://encore.dev/app/academorix
- Cloudflare: https://dash.cloudflare.com
- PostHog: https://app.posthog.com/project/[ID]
- Stripe: https://dashboard.stripe.com
- Status Page: https://status.academorix.com

**Status Pages** (third-party):
- Encore: https://status.encore.dev
- Cloudflare: https://www.cloudflarestatus.com
- Stripe: https://status.stripe.com
- PostHog: https://status.posthog.com

**Documentation**:
- [ROLLBACK_PLAN.md](./ROLLBACK_PLAN.md)
- [VERIFICATION_MATRIX.md](./VERIFICATION_MATRIX.md)
- [LAUNCH_CHECKLIST.md](./LAUNCH_CHECKLIST.md)

---

**Document Version**: 1.0.0
**Last Updated**: 2026-09-30
