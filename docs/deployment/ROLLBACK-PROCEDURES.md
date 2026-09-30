# Academorix — Rollback Procedures

**Version**: 2026-09-30  
**Status**: Pre-production

---

## Overview

This document provides step-by-step procedures for rolling back deployments in production. Rollbacks should be performed only when:

- A deployment causes critical issues in production
- Forward-fixing is not viable or would take too long
- The risk of rollback is lower than the risk of leaving the deployment

**Principle**: Prefer forward-fixes over rollbacks whenever possible. Rollbacks can introduce data inconsistencies and user disruption.

---

## Table of Contents

1. [Decision Matrix](#decision-matrix)
2. [Backend Rollback](#backend-rollback)
3. [Frontend Rollback](#frontend-rollback)
4. [Database Rollback](#database-rollback)
5. [Mobile App Rollback](#mobile-app-rollback)
6. [Emergency Scenarios](#emergency-scenarios)
7. [Post-Rollback Actions](#post-rollback-actions)

---

## Decision Matrix

### When to Rollback vs. Forward-Fix

| Issue Severity | Data Impact | User Impact | Decision |
|----------------|-------------|-------------|----------|
| Critical outage (100% users) | None | Cannot use system | **Rollback immediately** |
| Partial outage (< 50% users) | None | Degraded experience | Assess fix time. **Rollback if > 30 min** |
| Feature broken (non-critical) | None | Workaround exists | **Forward-fix** (no rollback) |
| Data corruption | **Yes** | Incorrect data | **Isolate, assess, restore from backup** |
| Security vulnerability | Depends | Depends | **Emergency patch** (not rollback) |
| Performance degradation | None | Slow but usable | **Forward-fix** (optimize) |
| Migration failure | **Yes** | Database error | **Rollback migration**, then assess |

### Rollback Approval

| Environment | Approver | Response Time |
|-------------|----------|---------------|
| Production | On-call engineer + backend lead | < 15 minutes |
| Staging | Developer | Immediate |
| Development | Developer | Immediate |

---

## Backend Rollback

### Backend Architecture

Academorix backend runs on **Encore Cloud** with:
- Stateless services (containers)
- Managed PostgreSQL (per environment)
- Automatic deployments from GitHub

### Rollback Procedure

#### 1. Assess Situation

```bash
# Check current deployment status
encore deploy list --env production | head -n 20

# View recent logs
encore logs --env production --since 10m | tail -n 100

# Check service health
curl -f https://api.academorix.com/health
```

#### 2. Identify Rollback Target

```bash
# List recent deployments
encore deploy list --env production

# Example output:
# deploy_abc123  2026-09-30 10:00  SUCCESS   main@a1b2c3d
# deploy_def456  2026-09-30 09:30  SUCCESS   main@e5f6g7h
# deploy_ghi789  2026-09-30 09:00  FAILED    main@i9j0k1l

# Target the LAST SUCCESSFUL deployment
# In this example: deploy_def456
```

#### 3. Execute Rollback

**Option A: Rollback to Previous Deployment**

```bash
# Rollback to immediate previous
encore rollback --env production

# Confirm rollback
# Are you sure? [y/N] y
```

**Option B: Rollback to Specific Deployment**

```bash
# Rollback to specific deployment
encore rollback --env production --deployment deploy_def456

# Or by commit
encore rollback --env production --commit e5f6g7h
```

#### 4. Verify Rollback

```bash
# Check deployment status
encore deploy list --env production | head -n 5

# Should show new deployment with "ROLLBACK" status

# Check service health
curl -f https://api.academorix.com/health

# Check logs for errors
encore logs --env production --since 5m | grep -i error
```

#### 5. Monitor

```bash
# Monitor logs for 15 minutes
encore logs --env production --follow

# Check key endpoints
curl https://api.academorix.com/auth/me
curl https://api.academorix.com/admin/health
```

### Backend Rollback Without Downtime

If you need to rollback gradually:

1. **Deploy previous version to a staging environment**
2. **Test thoroughly**
3. **Switch traffic** using DNS or load balancer (if applicable)
4. **Monitor** for issues

**Note**: Encore Cloud handles this automatically with zero-downtime deployments and rollbacks.

---

## Frontend Rollback

### Console Rollback (Cloudflare Workers)

#### Architecture

- Static assets served from Cloudflare Workers
- SPA (Single Page Application) built with Vite
- No server-side state

#### Rollback Procedure

```bash
# 1. List deployments
cd apps/console
npx wrangler deployments list

# Example output:
# deployment-abc-123  2026-09-30 10:00  active
# deployment-def-456  2026-09-30 09:30  active (previous)
# deployment-ghi-789  2026-09-30 09:00  active

# 2. Rollback to previous deployment
npx wrangler rollback

# 3. Verify rollback
curl -I https://app.academorix.com
# Check X-Deploy-Id header or build timestamp

# 4. Test console functionality
open https://app.academorix.com
```

#### Manual Rollback (If CLI Fails)

1. **Find previous deployment artifacts** (in CI or local)
2. **Rebuild** from previous commit:
   ```bash
   git log --oneline -n 20
   git checkout <previous-commit>
   
   VITE_APP_ENV=production \
     VITE_API_URL=https://api.academorix.com \
     pnpm build
   
   npx wrangler deploy
   ```
3. **Return to main**: `git checkout main`

### Landing Rollback (Cloudflare Workers + OpenNext)

#### Architecture

- OpenNext (Next.js) on Cloudflare Workers
- Sanity CMS for content
- Static generation + ISR

#### Rollback Procedure

```bash
# 1. List deployments
cd apps/web
npx wrangler deployments list

# 2. Rollback
npx wrangler rollback

# 3. Verify
curl -I https://academorix.com

# 4. Test landing page
open https://academorix.com
```

#### Sanity CMS Rollback

If content needs to be rolled back:

1. **Check Sanity history**: `https://www.sanity.io/manage/project/academorix-landing`
2. **Restore previous version** via Sanity Studio or API
3. **Trigger revalidation**:
   ```bash
   curl -X POST https://academorix.com/api/revalidate \
     -H "Authorization: Bearer <REVALIDATE_SECRET>"
   ```

---

## Database Rollback

### ⚠️ CRITICAL WARNING

**Database rollbacks are DESTRUCTIVE and can lead to DATA LOSS.**

Only rollback database if:
- Migration caused data corruption
- Data loss has already occurred
- No user data will be lost (minimal risk)

**Preferred alternatives**:
1. **Forward-fix**: Write a corrective migration
2. **Point-in-time recovery**: Restore database from backup (see below)
3. **Manual correction**: Update specific rows

### Database Architecture

Encore Cloud manages PostgreSQL with:
- Automatic migrations on deploy
- Point-in-time recovery (PITR)
- Daily backups

### Migration Rollback

#### Scenario: Last Migration Failed

```bash
# 1. Connect to database
encore db shell --env production

# 2. Check current migration
SELECT * FROM schema_migrations ORDER BY id DESC LIMIT 5;

# 3. If migration failed, it may be in "failed" state
# Check the error

# 4. Manual rollback (DANGEROUS)
# This requires maintaining DOWN migrations
# Most teams skip DOWN migrations in favor of forward fixes

# Example (if you have DOWN migrations):
# DELETE FROM schema_migrations WHERE version = '20260930_add_users_table.sql';
# DROP TABLE users;
```

#### Scenario: Data Corruption Discovered

**DO NOT rollback immediately.**

1. **Stop writes** (enable maintenance mode)
   ```bash
   npx wrangler kv:key put --binding MAINTENANCE_MODE "true"
   ```

2. **Assess extent**:
   ```bash
   encore db shell --env production
   
   # Query to find affected data
   SELECT COUNT(*) FROM athletes WHERE updated_at > '2026-09-30 10:00:00';
   ```

3. **Choose recovery method**:
   - **A**: Restore from backup (loses recent data)
   - **B**: Manual correction (keeps recent data)
   - **C**: Forward-fix migration (corrects data)

4. **Execute recovery** (see Point-in-Time Recovery below)

### Point-in-Time Recovery

Encore Cloud supports restoring database to a specific point in time.

**Procedure**:

1. **Contact Encore support** or use Encore Cloud dashboard
2. **Provide**:
   - Environment: `production`
   - Target time: Timestamp before corruption
   - Reason: Brief description

3. **Wait** for restoration (typically 15-60 minutes)

4. **Verify** data integrity after restoration

**Note**: This will create a NEW database. Update connection strings if necessary.

---

## Mobile App Rollback

### Architecture

- Expo React Native app
- Built and distributed via EAS
- OTA updates (EAS Update)
- App Store (iOS) and Google Play (Android)

### Scenario 1: OTA Update Broke App

**Use EAS Update rollback** (fast, no app store review).

```bash
# 1. List recent updates
cd apps/mobile
eas update:list --branch production

# Example output:
# update-abc-123  2026-09-30 10:00  "Fix navigation bug"
# update-def-456  2026-09-30 09:30  "Add new feature"
# update-ghi-789  2026-09-30 09:00  "Initial release"

# 2. Rollback to previous update
eas update:rollback --branch production --update-id update-def-456

# 3. Verify rollback
eas update:list --branch production

# 4. Monitor crash rates
eas insights:crashes --platform ios
eas insights:crashes --platform android
```

### Scenario 2: New Build Has Critical Bug

**Cannot rollback App Store/Play Store releases. Must submit new build.**

#### iOS (App Store)

```bash
# 1. Checkout previous release commit
git log --oneline -n 20
git checkout <previous-release-commit>

# 2. Build new version
cd apps/mobile
eas build --platform ios --profile production

# 3. Submit to App Store
eas submit --platform ios --profile production
# This creates a new build number, not a rollback

# 4. Return to main
git checkout main
```

**Expedited Review**: If critical, request expedited review in App Store Connect.

#### Android (Google Play)

```bash
# 1. Checkout previous release commit
git checkout <previous-release-commit>

# 2. Build
eas build --platform android --profile production

# 3. Submit to Google Play
eas submit --platform android --profile production

# 4. Promote to production track in Google Play Console
# Or use internal/alpha tracks for staged rollout
```

**Rollback in Google Play Console** (Alternative):

1. Go to Google Play Console
2. Navigate to Release → Release overview
3. Click "Rollback" on the production track
4. Promote previous release to production

### Scenario 3: App Crashes on Launch

**Immediate Action**:

```bash
# 1. Check crash reports
eas insights:crashes --platform ios --group-by build
eas insights:crashes --platform android --group-by build

# 2. If OTA update caused it
eas update:rollback --branch production

# 3. If new build caused it
# Previous build is still available in stores
# Users who haven't updated are unaffected
# Submit fixed build ASAP
```

---

## Emergency Scenarios

### Scenario A: Backend + Database Both Corrupted

**Do NOT attempt rollback.**

1. **Enable maintenance mode** immediately
2. **Isolate database** (stop all writes)
3. **Contact backend lead + security**
4. **Assess extent** of corruption
5. **Restore from backup** (most reliable)
6. **Forward-fix** any schema issues
7. **Replay recent transactions** (if possible)

### Scenario B: Security Vulnerability in Production

**Do NOT rollback. Rollback doesn't fix vulnerability.**

1. **Identify vulnerability**
2. **Assess impact** (what data exposed?)
3. **Emergency patch** (fix vulnerability)
4. **Deploy immediately** (skip normal approval)
5. **Notify affected users** (if data breach)
6. **Rotate compromised secrets**

### Scenario C: Stripe Webhook Breaking Payments

1. **Identify issue** (check logs)
   ```bash
   encore logs --env production | grep -i stripe | tail -n 100
   ```

2. **Check Stripe Dashboard** for failed webhooks

3. **Quick fix**: If webhook handler bug, fix and redeploy

4. **If critical**: Temporarily disable webhook processing
   ```bash
   encore env set production STRIPE_WEBHOOK_ENABLED=false
   ```

5. **Reprocess failed webhooks** from Stripe Dashboard

### Scenario D: Third-Party Service Down (Footbar, Calendar)

1. **Identify scope** (which integration)
2. **Check provider status page**
3. **Disable integration** if causing cascading failures:
   ```bash
   # Disable Footbar (example)
   encore env set production FOOTBAR_ENABLED=false
   ```
4. **Monitor** logs for recovery
5. **Re-enable** when provider recovers

---

## Post-Rollback Actions

### Immediate (0-30 minutes)

- [ ] **Verify** rollback succeeded
- [ ] **Test** critical user paths
- [ ] **Monitor** logs for new errors
- [ ] **Notify** stakeholders
- [ ] **Update** status page (if applicable)

### Short-term (30 min - 4 hours)

- [ ] **Incident report**: Document what happened
- [ ] **Root cause analysis**: Why did it fail?
- [ ] **Fix forward**: Commit fix to prevent recurrence
- [ ] **Deploy fix**: Verify fix in staging, deploy to production
- [ ] **Communicate**: Update team and users

### Long-term (1-7 days)

- [ ] **Post-mortem**: Schedule within 5 business days
- [ ] **Action items**: Create tickets for preventive measures
- [ ] **Update runbooks**: Add learnings to this document
- [ ] **Review monitoring**: Did alerts fire? Add if not
- [ ] **Knowledge sharing**: Document lessons learned

---

## Rollback Communication Templates

### Internal Notification (Slack)

```
🚨 **ROLLBACK INITIATED**

**Environment**: Production
**Service**: Backend / Console / Landing / Mobile
**Reason**: Brief description (e.g., "Payment processing failing")
**Deployed version**: <version>
**Rollback target**: <version>
**Expected downtime**: <time>
**Incident lead**: @mention

**Status**: IN PROGRESS / COMPLETE

Next update in: 15 minutes
```

### Status Page Update

If issue affects users:

```
**Investigating**: Issue with <service>
<timestamp>

We've identified an issue with <service> affecting <user impact>. 
We're currently rolling back to the previous stable version.

**Current status**: Rollback in progress
**Affected users**: <percentage or "all">
**Next update**: <timestamp>
```

### Rollback Complete

```
**Resolved**: Rollback complete
<timestamp>

Rollback to <version> completed successfully. 
<service> is now operational and fully functional.

We're continuing to monitor for any issues. 
Root cause analysis is underway.
```

---

## Rollback Log Template

After every rollback, document:

```markdown
## Rollback Log

**Date**: YYYY-MM-DD HH:MM
**Environment**: Production / Staging
**Service**: Backend / Console / Landing / Mobile
**Initiated by**: @username
**Approved by**: @username

### Issue
- **Symptom**: Describe what went wrong
- **Impact**: Users affected, duration
- **Root cause**: What caused the issue

### Rollback
- **Deployed version**: Version that had the issue
- **Rollback target**: Version rolled back to
- **Start time**: HH:MM
- **End time**: HH:MM
- **Duration**: MM minutes
- **Method**: CLI command used

### Outcome
- **Successful**: Yes / No
- **Issues during rollback**: Describe any problems
- **User communication**: Sent / Not sent
- **Status page updated**: Yes / No

### Next Steps
- [ ] Root cause analysis
- [ ] Fix forward
- [ ] Prevent recurrence

### Lessons Learned
- What could we have done better?
- How can we prevent this in the future?
```

---

## Quick Reference Commands

### Backend

```bash
# List deployments
encore deploy list --env production

# Rollback to previous
encore rollback --env production

# Rollback to specific deploy
encore rollback --env production --deployment <id>

# View logs
encore logs --env production --follow
```

### Console

```bash
# List deployments
npx wrangler deployments list

# Rollback
npx wrangler rollback

# View logs
npx wrangler tail
```

### Landing

```bash
# Same as console
npx wrangler deployments list
npx wrangler rollback
npx wrangler tail
```

### Mobile (OTA)

```bash
# List updates
eas update:list --branch production

# Rollback update
eas update:rollback --branch production --update-id <id>

# View crashes
eas insights:crashes --platform ios
eas insights:crashes --platform android
```

---

**Document Controller**: ops-oncall@academorix.com  
**Last Updated**: 2026-09-30  
**Next Review**: After first production rollback (if ever)
