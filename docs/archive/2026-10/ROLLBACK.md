# Rollback Procedures

Emergency rollback guide for production incidents.

## Quick Reference

| Service | Rollback Method | Time |
|---------|----------------|------|
| Backend | `encore deployment rollback` | <2 min |
| Landing | `wrangler rollback` | <1 min |
| Console | `wrangler rollback` | <1 min |
| Mobile (JS) | `eas update:rollback` | <5 min |
| Mobile (Native) | Rebuild from previous tag | 15-30 min |
| Database | Contact Encore support | Varies |

---

## Backend Rollback (Encore)

### Method 1: Deployment Rollback (Fastest)

```bash
# List recent deployments
encore deployment list --env production

# Rollback to previous deployment
encore deployment rollback [deployment-id]

# Or rollback N deployments back
encore deployment rollback --env production --back 1
```

**What it does**:
- Reverts to previous container image
- Keeps database state unchanged
- Downtime: <30 seconds

### Method 2: Git Revert (Permanent)

```bash
# Find problematic commit
git log --oneline -20

# Revert the commit
git revert [commit-hash]

# Push to trigger deployment
git push origin main

# Encore auto-deploys from main
```

**What it does**:
- Creates new commit reverting changes
- Triggers full build + deploy
- Time: 5-10 minutes

### Method 3: Hard Reset (Emergency)

⚠️ **Warning**: Force push rewrites history

```bash
# Find last known good commit
git log --oneline -20

# Reset to previous commit
git reset --hard [good-commit]

# Force push (triggers deployment)
git push --force origin main

# Rebuild team's local repos after:
git fetch origin
git reset --hard origin/main
```

**Use only if**:
- Critical security vulnerability
- Data corruption in code
- Immediate rollback needed

### Verify Backend Rollback

```bash
# Check deployment status
encore status --env production

# Test health endpoint
curl https://api.academorix.com/health

# Check logs
encore logs --env production --since 5m
```

---

## Frontend Rollback (Cloudflare Workers)

### Landing (Next.js)

```bash
cd apps/web

# List recent deployments
wrangler deployments list

# Rollback to previous deployment
wrangler rollback

# Or rollback to specific version
wrangler versions list
wrangler versions promote [version-id]
```

**What it does**:
- Reverts Worker code to previous version
- Keeps assets in R2 storage
- Downtime: <10 seconds

### Console (Vite SPA)

```bash
cd apps/console

# List deployments
wrangler deployments list

# Rollback
wrangler rollback
```

### Custom Domain Rollback

If custom domain is misconfigured:

```bash
# Remove custom domain
wrangler domains remove academorix.com

# Redeploy to workers.dev
wrangler deploy

# Add custom domain back (after fixing DNS)
wrangler domains add academorix.com
```

### Verify Frontend Rollback

```bash
# Test landing
curl -I https://academorix.com

# Test console
curl -I https://app.academorix.com

# Monitor logs
wrangler tail --format pretty
```

---

## Mobile Rollback (EAS)

### JavaScript-Only Changes (EAS Update)

```bash
cd apps/mobile

# List recent updates
eas update:list --channel production

# Rollback to previous update
eas update:rollback --channel production --message "Critical bug fix"

# Or rollback to specific update
eas update:list --channel production
# Copy the update ID
eas update:promote [update-id] --channel production
```

**What it does**:
- Reverts JS bundle
- Users get update on next launch
- No app store approval needed
- Time: <5 minutes

### Native Code Changes (Full Rebuild)

If native code is buggy, you need a full rebuild:

#### Option 1: Build from Previous Tag

```bash
cd apps/mobile

# Find last stable tag
git tag --sort=-creatordate | head -20

# Checkout previous version
git checkout v1.2.3

# Build production apps
eas build --profile production --platform all --non-interactive --wait

# Submit to stores
eas submit --profile production --platform all --latest --non-interactive
```

**Time**: 30-45 minutes

#### Option 2: Yank Build from Stores

**iOS (TestFlight)**:
1. App Store Connect > TestFlight > Builds
2. Select build > "Remove from TestFlight"
3. Previous build becomes active

**Android (Play Store)**:
1. Google Play Console > Release > Testing > Internal
2. Select release > "Halt rollout"
3. Promote previous version

### Emergency Hotfix Process

For critical bugs needing immediate fix:

```bash
# Create hotfix branch from production tag
git checkout v1.2.3
git checkout -b hotfix/critical-bug

# Make minimal changes
# ... fix bug ...

# Commit
git commit -m "fix(critical): description"
git tag v1.2.4-hotfix

# Build and submit
cd apps/mobile
eas build --profile production --platform all
eas submit --profile production --platform all --latest

# Merge hotfix back to main
git checkout main
git merge hotfix/critical-bug
git push origin main
```

---

## Database Rollback

### Encore Managed Database

Encore automatically handles schema migrations. For issues:

#### Option 1: Automatic Rollback

If migration fails, Encore auto-rolls back. Check logs:

```bash
encore logs --env production --since 30m | grep migration
```

#### Option 2: Contact Encore Support

For data issues:

1. Email: support@encore.dev
2. Provide:
   - Environment: production
   - Issue description
   - Timestamp
   - Expected vs actual state

### Manual Database Fixes

⚠️ **Warning**: Direct database access is dangerous

If Encore provides psql access:

```bash
# Connect to production database
encore db shell --env production

# Backup before any changes
pg_dump [database] > backup-$(date +%Y%m%d).sql

# Make minimal fix
# ...

# Verify fix
# ...
```

### Data Recovery

For accidental data deletion:

1. **Encore Backups**: Automatic daily backups, 30-day retention
2. **Manual Backup**: `encore db dump --env production`
3. **Point-in-time Recovery**: Contact Encore support

---

## Sanity CMS Rollback

### Content Restoration

```bash
# Use Sanity CLI to restore previous dataset
sanity dataset export production backup-$(date +%Y%m%d).tar.gz

# Restore from backup
sanity dataset import backup.tar.gz production --replace
```

### Schema Rollback

If schema changes broke the studio:

```bash
cd apps/studio

# Checkout previous schema
git checkout [previous-commit] -- schemas/

# Rebuild studio
pnpm build

# Deploy
SANITY_AUTH_TOKEN=<token> pnpm run deploy --yes
```

---

## DNS Rollback

### Cloudflare DNS

If custom domain is down:

```bash
# Remove custom domain
wrangler domains remove academorix.com

# Workers will use *.workers.dev URL temporarily

# Fix DNS records in Cloudflare dashboard
# Then re-add custom domain
wrangler domains add academorix.com
```

### Encore Custom Domain

If API domain is misconfigured:

1. Encore Dashboard > Environment > Settings > Domains
2. Remove custom domain
3. Fix DNS CNAME record
4. Re-add custom domain

---

## Monitoring During Rollback

### Real-Time Monitoring

Open multiple terminals:

```bash
# Terminal 1: Backend logs
encore logs --env production --since 1m --follow

# Terminal 2: Worker logs
wrangler tail --format pretty

# Terminal 3: Error tracking
# Open Sentry dashboard in browser

# Terminal 4: Uptime
watch -n 5 curl -s -o /dev/null -w "%{http_code}" https://academorix.com
```

### Key Metrics to Watch

- HTTP status codes (expect 200)
- Error rate (expect <0.1%)
- Response time (expect <500ms)
- User reports (intercom/support)

---

## Rollback Communication

### Internal Team

1. **Slack**: Post in #incidents channel
2. **Status**: Update incident tracking
3. **Timeline**: Document all actions taken

### External Users

**During Outage**:
1. Status page: Update with "Investigating"
2. No social media posts yet

**During Rollback**:
1. Status page: Update with "Rolling back"
2. Include estimated time

**After Recovery**:
1. Status page: Mark as "Resolved"
2. Post-mortem within 24 hours
3. Customer notification if user-facing impact

---

## Rollback Decision Tree

```
Issue Detected
│
├─ Backend error?
│  ├─ Yes: Encore deployment rollback (<2 min)
│  └─ No: Continue
│
├─ Frontend error?
│  ├─ Yes: Worker rollback (<1 min)
│  └─ No: Continue
│
├─ Mobile crash?
│  ├─ JS only: EAS Update rollback (<5 min)
│  └─ Native: Rebuild from tag (30 min)
│
├─ Database issue?
│  └─ Contact Encore support
│
└─ DNS issue?
   └─ Fix DNS records
```

---

## Post-Rollback Checklist

After successful rollback:

- [ ] Service is healthy (health endpoints return 200)
- [ ] Error rate back to normal (<0.1%)
- [ ] Monitoring dashboards green
- [ ] Incident documented
- [ ] Root cause identified (create GitHub issue)
- [ ] Post-mortem scheduled
- [ ] Customer notifications sent (if needed)
- [ ] Team notified in Slack

---

## Prevention Strategies

### Before Deployment

- [ ] All tests passing in CI
- [ ] Staging environment tested
- [ ] Rollback plan documented
- [ ] Team available for monitoring
- [ ] Low-traffic time selected

### Safe Deployment Practices

1. **Canary Releases**: Deploy to staging first
2. **Feature Flags**: Roll out features gradually
3. **Blue-Green**: Keep previous version ready
4. **Observability**: Monitor metrics in real-time
5. **Team Readiness**: Have engineers on-call

### Architecture Improvements

- [ ] Circuit breakers for external APIs
- [ ] Graceful degradation
- [ ] Retry logic with exponential backoff
- [ ] Health checks for all services
- [ ] Automated rollback triggers

---

## Emergency Contacts

| Service | Contact | Hours |
|---------|---------|-------|
| Encore | support@encore.dev | 24/7 |
| Cloudflare | https://www.cloudflare.com/support/ | 24/7 |
| Expo | https://expo.dev/support | Business hours |
| Stripe | https://support.stripe.com | 24/7 |
| Resend | https://resend.com/support | Business hours |

---

**Document Version**: 1.0  
**Last Updated**: 2026-09-30  
**Review Frequency**: Quarterly
