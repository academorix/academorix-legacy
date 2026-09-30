# Deployment Documentation Index

Complete navigation guide for production deployment.

## 🎯 Start Here

**New to deployment?**
1. Read **DEPLOYMENT-PACKAGE-README.md** (package overview)
2. Read **DEPLOYMENT.md** (detailed guide)
3. Follow **LAUNCH-CHECKLIST.md** (step-by-step)

**In a hurry?**
- Just want to deploy? → **LAUNCH-CHECKLIST.md**
- Need to set secrets? → **SECRETS.md**
- Something broke? → **ROLLBACK.md**

## 📚 Complete Documentation

### Primary Guides

| Document | Purpose | Time to Read |
|----------|---------|--------------|
| [DEPLOYMENT-PACKAGE-README.md](DEPLOYMENT-PACKAGE-README.md) | Package overview & quick start | 5 min |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Complete deployment guide | 30 min |
| [SECRETS.md](SECRETS.md) | Secrets management reference | 15 min |
| [LAUNCH-CHECKLIST.md](LAUNCH-CHECKLIST.md) | Step-by-step launch checklist | 10 min |
| [ROLLBACK.md](ROLLBACK.md) | Emergency rollback procedures | 10 min |
| [PRODUCTION-DEPLOYMENT-SUMMARY.md](PRODUCTION-DEPLOYMENT-SUMMARY.md) | Executive summary | 5 min |

### Environment Templates

| Template | For | Location |
|----------|-----|----------|
| Root | All services | [.env.example](.env.example) |
| Mobile | React Native app | [apps/mobile/.env.example](apps/mobile/.env.example) |
| Web | Landing site | [apps/web/.env.example](apps/web/.env.example) |
| Console | Admin console | [apps/console/.env.example](apps/console/.env.example) |

### Tools & Scripts

| Script | Purpose | When to Use |
|--------|---------|-------------|
| [verify-deployment.sh](tools/scripts/verify-deployment.sh) | Pre-deployment checks | Before deploying |
| [validate-production-env.sh](tools/scripts/validate-production-env.sh) | Validate secrets | In CI/CD |
| [sync-secrets.sh](tools/scripts/sync-secrets.sh) | Sync from Infisical | Initial setup |
| [setup-monitoring.sh](tools/scripts/setup-monitoring.sh) | Monitoring guide | After deployment |

## 🗺️ Deployment Journey

### Phase 1: Preparation (Week Before)

```
1. Read DEPLOYMENT.md (complete guide)
   ↓
2. Create accounts (Encore, Cloudflare, Expo, etc.)
   ↓
3. Set secrets in Infisical (SECRETS.md)
   ↓
4. Configure GitHub (OIDC, environments)
   ↓
5. Run verify-deployment.sh
```

**Documents**:
- DEPLOYMENT.md (sections: Prerequisites, Repository Setup, Secrets Management)
- SECRETS.md (complete reference)
- PRODUCTION-DEPLOYMENT-SUMMARY.md (architecture)

### Phase 2: Pre-Launch (Days Before)

```
1. Complete LAUNCH-CHECKLIST.md (Pre-Launch section)
   ↓
2. Set up monitoring (setup-monitoring.sh)
   ↓
3. Configure DNS & domains
   ↓
4. Test staging deployment
   ↓
5. Review ROLLBACK procedures
```

**Documents**:
- LAUNCH-CHECKLIST.md (Pre-Launch checklist)
- DEPLOYMENT.md (sections: Domain & SSL, Monitoring Setup)
- ROLLBACK.md (familiarize with procedures)

### Phase 3: Launch Day

```
Morning: Deploy Backend
   ↓
Midday: Deploy Frontend
   ↓
Afternoon: Build Mobile Apps
   ↓
Evening: Verify & Test
```

**Documents**:
- LAUNCH-CHECKLIST.md (Launch Day section)
- DEPLOYMENT.md (sections: Backend, Frontend, Mobile)
- PRODUCTION-DEPLOYMENT-SUMMARY.md (success criteria)

### Phase 4: Post-Launch (Week After)

```
Day 1-3: Monitor closely
   ↓
Day 4-7: Optimize & fix bugs
   ↓
Week 2+: Normal operations
```

**Documents**:
- LAUNCH-CHECKLIST.md (Post-Launch section)
- ROLLBACK.md (if issues occur)
- DEPLOYMENT.md (section: Troubleshooting)

## 📋 Quick Reference Cards

### Backend Deployment

```bash
# Automatic: Push to main
git push origin main

# Manual:
cd services
encore deploy --env production

# Verify:
curl https://api.academorix.com/health
```

### Frontend Deployment

```bash
# Automatic: Merge PR

# Manual:
cd apps/web
pnpm build:cf
pnpm exec opennextjs-cloudflare deploy

cd ../console
pnpm build
wrangler deploy
```

### Mobile Deployment

```bash
# Automatic: Merge PR (builds + submits)

# Manual:
cd apps/mobile
eas build --profile production --platform all
eas submit --profile production --platform all --latest
```

### Rollback Commands

```bash
# Backend
encore deployment rollback

# Frontend
wrangler rollback

# Mobile (JS)
eas update:rollback --channel production
```

## 🔍 Find Information

### "How do I..."

- **Set a secret?** → SECRETS.md > "Setting Secrets"
- **Deploy to production?** → LAUNCH-CHECKLIST.md > "Launch Day"
- **Rollback a deployment?** → ROLLBACK.md
- **Verify configuration?** → Run `verify-deployment.sh`
- **Set up monitoring?** → Run `setup-monitoring.sh`
- **Configure DNS?** → DEPLOYMENT.md > "Domain & SSL"

### "What is..."

- **Encore?** → DEPLOYMENT.md > "Backend Deployment"
- **EAS?** → DEPLOYMENT.md > "Mobile Deployment"
- **Infisical?** → SECRETS.md > "Overview"
- **OIDC?** → SECRETS.md > "GitHub OIDC Configuration"

### "I have an error"

- **Deployment failed** → DEPLOYMENT.md > "Troubleshooting"
- **Secret missing** → Run `validate-production-env.sh`
- **Service down** → ROLLBACK.md > Quick Reference
- **Payment issue** → Rollback > "Stripe Monitoring"

## 🎓 Learning Path

### Beginner (New Team Member)

1. Read README.md (project overview)
2. Read DEPLOYMENT-PACKAGE-README.md (deployment overview)
3. Read DEPLOYMENT.md sections:
   - Architecture Overview
   - Prerequisites
   - Repository Setup
4. Review environment templates

### Intermediate (Developer)

1. Read DEPLOYMENT.md (complete)
2. Review all configuration files
3. Understand CI/CD workflows
4. Practice staging deployment

### Advanced (DevOps)

1. Complete LAUNCH-CHECKLIST.md
2. Set up all monitoring
3. Document infrastructure decisions
4. Create runbooks from ROLLBACK.md

## 🗂️ By Role

### Developer

**Primary docs**:
- DEPLOYMENT.md (Backend, Frontend, Mobile sections)
- .env.example files

**Tasks**:
- Understand deployment workflow
- Know how to rollback
- Monitor own feature releases

### DevOps Engineer

**Primary docs**:
- DEPLOYMENT.md (complete)
- SECRETS.md
- LAUNCH-CHECKLIST.md
- ROLLBACK.md

**Tasks**:
- Configure infrastructure
- Set up monitoring
- Handle incidents
- Execute launches

### Team Lead

**Primary docs**:
- PRODUCTION-DEPLOYMENT-SUMMARY.md
- LAUNCH-CHECKLIST.md
- DEPLOYMENT.md (Architecture)

**Tasks**:
- Approve launches
- Review monitoring
- Coordinate rollbacks
- Post-mortem reviews

### Security Engineer

**Primary docs**:
- SECRETS.md
- ROLLBACK.md
- .env.example files

**Tasks**:
- Audit secrets management
- Review access controls
- Incident response

## 📊 Service Architecture Map

```
┌─────────────────────────────────────────────────────────┐
│                     Production                          │
├──────────────┬───────────────┬────────────────────────┤
│   Frontend   │   Backend     │      Mobile            │
│              │               │                        │
│ Landing      │ Encore Cloud  │ iOS (App Store)       │
│ Console      │               │ Android (Play Store)  │
│              │               │ Updates (EAS)         │
│ Cloudflare   │ Postgres      │                        │
│ Workers      │               │                        │
└──────────────┴───────────────┴────────────────────────┘
       │                │                  │
       └────────────────┴──────────────────┘
                        │
                 Infisical Vault
                  (Secrets Mgmt)
```

## 🔗 External Links

### Service Dashboards

- **Encore**: https://encore.dev/dashboard
- **Cloudflare**: https://dash.cloudflare.com
- **Expo**: https://expo.dev
- **Infisical**: https://eu.infisical.com
- **Stripe**: https://dashboard.stripe.com
- **Resend**: https://resend.com/emails
- **Sentry**: https://sentry.io
- **PostHog**: https://eu.posthog.com

### Documentation

- **Encore**: https://encore.dev/docs
- **Cloudflare Workers**: https://developers.cloudflare.com/workers
- **EAS**: https://docs.expo.dev/eas
- **Infisical**: https://infisical.com/docs

## 📝 Document Maintenance

These documents should be reviewed:

- **Monthly**: Verify all URLs and commands still work
- **Quarterly**: Update screenshots and examples
- **Per Release**: Add new features to deployment guide
- **Post-Incident**: Update rollback procedures

## ✅ Pre-Flight Check

Before you start, verify:

```bash
# 1. Run verification
./tools/scripts/verify-deployment.sh

# 2. Check Git status
git status

# 3. Verify on main branch
git branch --show-current

# 4. Read the checklist
cat LAUNCH-CHECKLIST.md
```

All checks passing? Continue to **LAUNCH-CHECKLIST.md**.

---

**Last Updated**: 2026-09-30  
**Maintainer**: Academorix Team  
**Version**: 1.0

**Need help? Start with DEPLOYMENT-PACKAGE-README.md**
