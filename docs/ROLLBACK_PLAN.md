# Rollback Procedures

> **Purpose**: Detailed rollback procedures for each component
> **Last Updated**: 2026-09-30

---

## Overview

This document provides step-by-step rollback procedures for each component of the Academorix platform. Rollback should be executed when:

- Error rate exceeds 10%
- Critical functionality is broken
- Data corruption is detected
- Security vulnerability is exploited
- Performance degrades >50%

---

## Rollback Decision Matrix

| Severity | Metric | Timeframe | Action | RTO |
|----------|--------|-----------|--------|-----|
| **Critical** | Service down | Immediate | Immediate rollback | <15 min |
| **Critical** | Data loss detected | Immediate | Database restore | <1 hour |
| **Critical** | Payment processing stopped | 5 min | Immediate rollback | <15 min |
| **Major** | >10% error rate | 15 min | Investigate then rollback | <30 min |
| **Major** | >5s P99 latency | 15 min | Investigate then rollback | <30 min |
| **Minor** | <1% error rate | 30 min | Fix forward | <24 hours |

---

## Backend Rollback (Encore Cloud)

### Option 1: Standard Rollback (Recommended)

Rolls back to the previous deployment automatically.

```bash
# View deployment history
encore deployment list --env production

# Rollback to previous deployment
encore rollback --env production

# Verify rollback
encore logs --env production --since 5m

# Health check
curl https://api.academorix.com/health
```

**Expected Outcome**:
- Deployment rolled back in ~2-3 minutes
- Previous code version active
- Database migrations NOT reversed (see Option 2)

**Limitations**:
- Only rolls back code, not database changes
- If database migration broke something, use Option 2

### Option 2: Database Point-in-Time Recovery

Use when:
- Database migration corrupted data
- Data loss occurred
- Need to restore database schema

```bash
# 1. Stop application to prevent further writes
encore deployment pause --env production

# 2. List available snapshots
encore database snapshots --env production

# 3. Create point-in-time restore (1 hour ago)
encore database restore --env production \
  --point-in-time "$(date -u -d '1 hour ago' +%Y-%m-%dT%H:%M:%SZ)"

# OR restore from specific snapshot
encore database restore --env production \
  --snapshot [SNAPSHOT_ID]

# 4. Verify database integrity
encore run --env production -- psql $DATABASE_URL -c "\dt"

# 5. Rollback code to match database version
encore rollback --env production --deployment [MATCHING_DEPLOYMENT_ID]

# 6. Resume deployment
encore deployment resume --env production

# 7. Verify service health
curl https://api.academorix.com/health
```

**RPO (Recovery Point Objective)**: 1 hour (last snapshot)
**RTO (Recovery Time Objective)**: 15-30 minutes

### Option 3: Full Database Restore

Use when:
- Complete data corruption
- Need to restore from backup

```bash
# 1. Create new database from backup
# (This is done via Encore Cloud dashboard or support ticket)

# 2. Update connection strings (Encore manages this)
# Encore automatically updates the DATABASE_URL secret

# 3. Restart application
encore deploy --env production

# 4. Verify all services
encore services --env production
```

---

## Web App Rollback (Cloudflare Workers)

### Console Rollback

#### Option 1: Wrangler Rollback (Fastest)

```bash
# View deployment history
wrangler deployment list

# Rollback to previous deployment
wrangler rollback

# Verify rollback
curl https://app.academorix.com

# Check logs
wrangler tail --env production
```

**RTO**: 5 minutes

#### Option 2: Redeploy Previous Version

```bash
# 1. Fetch previous version
git fetch origin
git checkout [PREVIOUS_COMMIT_HASH]

# 2. Build previous version
cd apps/console
pnpm build:prod

# 3. Deploy previous version
wrangler deploy --env production

# 4. Verify
curl https://app.academorix.com

# 5. Return to latest code (for next deployment)
git checkout main
```

**RTO**: 10-15 minutes

#### Option 3: Emergency Static Page

If console is completely broken, deploy a maintenance page:

```bash
# 1. Create emergency index.html
cat > emergency-index.html <<'EOF'
<!DOCTYPE html>
<html>
<head>
  <title>Academorix - Maintenance</title>
  <style>
    body {
      font-family: system-ui, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      height: 100vh;
      margin: 0;
      background: #090b08;
      color: #fff;
    }
    .container {
      text-align: center;
      max-width: 400px;
      padding: 20px;
    }
    h1 { color: #c4f135; margin-bottom: 10px; }
    p { opacity: 0.7; }
    a { color: #c4f135; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Under Maintenance</h1>
    <p>We're performing scheduled maintenance. Please check back shortly.</p>
    <p>Status: <a href="https://status.academorix.com">status.academorix.com</a></p>
  </div>
</body>
</html>
EOF

# 2. Deploy to Cloudflare Workers
wrangler deploy emergency-index.html --env production

# OR update the Worker directly in Cloudflare dashboard
```

### Landing Rollback

Same procedures as Console:

```bash
# Option 1: Quick rollback
wrangler rollback

# Option 2: Redeploy previous version
git checkout [PREVIOUS_COMMIT]
pnpm build:cf
wrangler deploy

# Verify
curl https://www.academorix.com
```

### Cloudflare Cache Purge

After rollback, purge Cloudflare cache:

```bash
# Purge everything
wrangler cache purge

# OR purge specific URLs
curl -X POST "https://api.cloudflare.com/client/v4/zones/[ZONE_ID]/purge_cache" \
  -H "Authorization: Bearer [API_TOKEN]" \
  -H "Content-Type: application/json" \
  --data '{"files":["https://app.academorix.com/*","https://www.academorix.com/*"]}'
```

---

## Mobile App Rollback

### iOS (App Store)

#### Option 1: TestFlight Previous Build (Immediate)

If the current build is in TestFlight, users can revert:

1. Open TestFlight app
2. Find Academorix
3. Tap "Previous Builds"
4. Select previous build
5. Install

**Use Case**: Quick fix for internal testers

#### Option 2: Expedited Review (1-2 days)

Submit previous version to App Store with expedited review request:

1. Checkout previous code
   ```bash
   git checkout [PREVIOUS_TAG]
   ```

2. Build and submit
   ```bash
   eas build --platform ios --profile production
   eas submit --platform ios --profile production
   ```

3. Request expedited review in App Store Connect
   - Reason: Critical bug in production
   - Usually approved within 24-48 hours

**RTO**: 1-2 days

#### Option 3: Remove from Sale (Emergency)

If app has critical security issue:

1. Go to App Store Connect
2. My Apps → Academorix → Pricing and Availability
3. Remove from all territories
4. Users can't download, but current users still have app

### Android (Google Play)

#### Option 1: Promote Previous Release (1-2 hours)

```bash
# View release history
gcloud deploy releases list

# OR in Google Play Console:
# 1. Go to Release → Release overview
# 2. Find previous release (still in "Draft" or "Staged")
# 3. Promote to Production

# Via command line:
eas submit --platform android --latest
```

**RTO**: 1-2 hours for Google review

#### Option 2: Rollback via Google Play Console

1. Go to Google Play Console
2. Release → Testing and releases → Production
3. Click "Rollback production release"
4. Select previous release
5. Confirm rollback

### EAS Update Rollback (OTA)

For JavaScript-only updates (no native code changes):

```bash
# List recent updates
eas update:list --channel production

# Rollback to specific update
eas update:rollback --channel production --update-id [UPDATE_ID]

# OR branch rollback
eas update --channel production --branch [PREVIOUS_BRANCH]

# Verify update
eas update:list --channel production --limit 5

# Check adoption rate
eas update:view [UPDATE_ID]
```

**RTO**: <5 minutes

### Mobile Emergency: Disable Feature

If a specific feature is broken, use feature flags:

```bash
# Via EAS environment variables
eas env:set FEATURE_NEW_FLOW false --environment production

# Or via remote config (if implemented)
curl -X PATCH https://config.academorix.com/flags \
  -H "Authorization: Bearer [TOKEN]" \
  -d '{"features":{"newFlow":{"enabled":false}}}'
```

---

## Database Rollback

### PostgreSQL Migrations

#### Down Migration (Unsafe in Production)

⚠️ **Warning**: Running down migrations in production can cause data loss.

Only use if:
- Migration is reversible (reversible: true)
- No data has been created with new schema
- You have a verified backup

```bash
# Check if migration is reversible
encore run --env production -- pnpm db:status

# Run down migration (if safe)
encore run --env production -- pnpm db:migration:down

# Verify schema
encore run --env production -- psql $DATABASE_URL -c "\dt"
```

#### Point-in-Time Recovery (Recommended)

See Backend Rollback Option 2.

### Migration Rollback Decision Tree

```
Is migration reversible?
├─ Yes → Is there new data?
│   ├─ No → Safe to run down migration
│   └─ Yes → Use point-in-time recovery
└─ No → Use point-in-time recovery
```

---

## DNS Failover

### Emergency DNS Switch

If primary infrastructure is completely down:

```bash
# 1. Update DNS to point to backup/fallback
# (If using Cloudflare Load Balancing)

# Via Cloudflare dashboard:
# 1. Traffic → Load Balancing → Pools
# 2. Disable unhealthy pool
# 3. Enable fallback pool

# 2. Update DNS records manually (if no LB)
curl -X PUT "https://api.cloudflare.com/client/v4/zones/[ZONE_ID]/dns_records/[RECORD_ID]" \
  -H "Authorization: Bearer [API_TOKEN]" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "CNAME",
    "name": "api",
    "content": "backup-api.academorix.com",
    "ttl": 300
  }'
```

**RTO**: 5-10 minutes (DNS propagation depends on TTL)

---

## Rollback Checklist Template

Copy this for each rollback operation:

```markdown
## Rollback: [SERVICE] - [DATE]

### Reason
[Why rollback is needed]

### Severity
[ ] Critical
[ ] Major
[ ] Minor

### Timeline
- Issue detected: [TIME]
- Rollback initiated: [TIME]
- Rollback complete: [TIME]
- Total time: [X] minutes

### Steps Taken
1. Step 1
2. Step 2
3. ...

### Verification
- [ ] Service health check passed
- [ ] Critical flows working
- [ ] No elevated error rates
- [ ] Team notified

### Post-Rollback Actions
- [ ] Incident ticket created
- [ ] Postmortem scheduled
- [ ] Root cause investigation started
- [ ] Status page updated

### Notes
[Additional notes]
```

---

## Rollback Runbooks by Service

### Runbook: Backend API Failure

**Symptom**: API returning 5xx errors or timeouts

1. **Check health** (1 min)
   ```bash
   curl https://api.academorix.com/health
   encore logs --env production --since 10m --severity error
   ```

2. **Check metrics** (2 min)
   - Encore dashboard: CPU, memory, database connections
   - Check if issue is code or infrastructure

3. **Rollback code** (3 min)
   ```bash
   encore rollback --env production
   ```

4. **Verify** (2 min)
   ```bash
   curl https://api.academorix.com/health
   # Run smoke tests
   ```

5. **Communicate**
   - Update status page
   - Notify team on Slack
   - Begin investigation

**Total RTO**: 10 minutes

### Runbook: Database Performance Issue

**Symptom**: Slow queries, connection pool exhaustion

1. **Check database** (2 min)
   ```bash
   encore run --env production -- psql $DATABASE_URL -c "SELECT * FROM pg_stat_activity WHERE state = 'active'"
   encore run --env production -- psql $DATABASE_URL -c "SELECT * FROM pg_stat_database"
   ```

2. **Kill long-running queries** (2 min)
   ```bash
   encore run --env production -- psql $DATABASE_URL -c "SELECT pg_cancel_backend(pid) FROM pg_stat_activity WHERE state = 'active' AND query_start < NOW() - INTERVAL '5 minutes'"
   ```

3. **Scale up** (5 min)
   - Via Encore Cloud dashboard, scale database size

4. **If corrupted data** (15 min)
   - Use point-in-time recovery (see Backend Rollback Option 2)

### Runbook: Console SPA Failure

**Symptom**: Console not loading, JS errors

1. **Check deployment** (1 min)
   ```bash
   wrangler deployment list
   wrangler tail --env production
   ```

2. **Rollback** (2 min)
   ```bash
   wrangler rollback
   ```

3. **Purge cache** (1 min)
   ```bash
   wrangler cache purge
   ```

4. **Verify** (2 min)
   ```bash
   curl https://app.academorix.com
   # Test login flow in browser
   ```

**Total RTO**: 10 minutes

### Runbook: Mobile App Crash on Launch

**Symptom**: App crashes immediately on launch

1. **Check crash reports** (5 min)
   - EAS dashboard → Crashes
   - App Store Connect → Crashes
   - Google Play Console → Crashes

2. **Issue OTA update** (5 min)
   - If fixable with JS: `eas update --channel production --branch hotfix-branch`
   - If native crash: proceed to rollback

3. **Rollback iOS** (submit for review)
   ```bash
   git checkout [PREVIOUS_TAG]
   eas build --platform ios --profile production
   eas submit --platform ios --profile production
   # Request expedited review
   ```

4. **Rollback Android** (promote previous)
   - Via Google Play Console: Promote previous release

5. **Communicate**
   - Notify users via in-app notification
   - Update status page

**RTO**: OTA fix: 10 min, App rollback: 1-2 days

---

## Rollback Testing

### Monthly Rollback Drill

Schedule: First Tuesday of each month

**Procedure**:
1. Create a test deployment with intentional change
2. Execute rollback procedure
3. Verify service health
4. Document time taken
5. Review and improve procedure

**Checklist**:
- [ ] Backend rollback executed
- [ ] Console rollback executed
- [ ] Landing rollback executed
- [ ] Database restore tested (staging)
- [ ] Mobile OTA rollback tested
- [ ] All rollbacks completed within RTO

**Results Template**:
```markdown
## Rollback Drill - [DATE]

### Participants
- [Names]

### Tests
1. Backend rollback: [PASS/FAIL] - [X] min
2. Console rollback: [PASS/FAIL] - [X] min
3. Landing rollback: [PASS/FAIL] - [X] min
4. Database restore (staging): [PASS/FAIL] - [X] min
5. Mobile OTA rollback: [PASS/FAIL] - [X] min

### Issues Found
- [Issue 1]
- [Issue 2]

### Improvement Actions
- [Action 1]
- [Action 2]

### Next Drill
- Date: [NEXT_MONTH]
- Focus: [AREA]
```

---

## Contact Information

### Rollback Authorization

| Role | Authorization |
|------|---------------|
| On-Call Engineer | All rollbacks |
| Backend Lead | Backend + Database |
| Mobile Lead | Mobile (App Store) |
| CTO | Database restore, DNS change |

### Escalation Path

1. **On-Call Engineer** (first responder)
   - Detects issue
   - Initiates rollback
   - Notifies team

2. **Service Lead** (if rollback fails)
   - Assists with manual procedures
   - Coordinates with vendor (Encore, Cloudflare, EAS)

3. **CTO** (if data loss)
   - Authorizes database restore
   - Communicates with stakeholders
   - Coordinates legal/compliance

---

## Appendix: Common Rollback Scenarios

### Scenario 1: Bad Deployment

**Trigger**: Error rate spikes after deployment

**Steps**:
```bash
encore rollback --env production
```

**Time**: 3 minutes

### Scenario 2: Database Migration Failure

**Trigger**: Migration errors in logs

**Steps**:
```bash
# Check migration status
encore run --env production -- pnpm db:status

# If migration is running: wait or kill it
encore run --env production -- psql -c "SELECT pg_cancel_backend(pid) FROM pg_stat_activity WHERE query LIKE '%migration%'"

# If data corrupted: point-in-time restore
encore database restore --env production --point-in-time "1 hour ago"

# Rollback code to match
encore rollback --env production
```

**Time**: 30 minutes

### Scenario 3: Third-Party Integration Failure

**Trigger**: Stripe, Resend, or other third-party down

**Steps**:
1. Verify third-party status page
2. Implement circuit breaker fallback
3. Cache responses if possible
4. Queue operations for retry
5. Communicate with users

**Time**: Varies, depends on third-party

### Scenario 4: Security Breach

**Trigger**: Unauthorized access detected

**Steps**:
1. **Immediately**: Rotate all secrets
   ```bash
   encore secret set BetterAuthSecret --type production
   encore secret set StripeSecretKey --type production
   # ... etc
   ```

2. Block suspicious IPs on Cloudflare

3. Revoke compromised sessions
   ```bash
   encore run --env production -- psql -c "DELETE FROM sessions WHERE user_id = '[COMPROMISED_USER_ID]'"
   ```

4. Investigate breach

5. Communicate with affected users

**Time**: 1 hour+

---

**Document Version**: 1.0.0
**Last Updated**: 2026-09-30
