# Staging Documentation Index

Quick navigation to staging deployment documentation.

---

## 📚 Documentation Files

### Start Here

**STAGING_DEPLOYMENT_SUMMARY.md**  
→ Overview of all staging preparation work  
→ Success criteria and deliverables  
→ Next actions after backend fixes

### Deployment Guides

**STAGING_DEPLOYMENT_GUIDE.md** (23KB, comprehensive)  
→ Complete staging deployment guide  
→ 7 detailed parts covering everything  
→ Infrastructure diagrams and configuration  
→ Step-by-step deployment instructions  
→ Verification and testing procedures  
→ Operations and monitoring guide

**STAGING_CHECKLIST.md** (8.5KB, quick reference)  
→ Step-by-step deployment checklist  
→ Time estimates for each phase  
→ Pre-flight checks  
→ Post-deployment verification  
→ Troubleshooting tips  
→ Success criteria checklist

### Secrets & Configuration

**STAGING_SECRETS_CHECKLIST.md** (4.5KB)  
→ Complete secrets reference  
→ Where to obtain each secret  
→ Quick setup commands  
→ Verification steps

**STAGING_ENV_TEMPLATE.md** (6.0KB)  
→ Environment variables template  
→ Non-secret configuration  
→ Setup script included  
→ Verification commands

---

## 🚀 Quick Start

### Step 1: Review Documentation

```bash
# Start with the summary
cat STAGING_DEPLOYMENT_SUMMARY.md

# Then read the full guide
cat STAGING_DEPLOYMENT_GUIDE.md
```

### Step 2: Prepare Secrets

```bash
# Review what secrets are needed
cat STAGING_SECRETS_CHECKLIST.md

# Set up environment variables
cat STAGING_ENV_TEMPLATE.md
```

### Step 3: Deploy

```bash
# Follow the checklist step-by-step
cat STAGING_CHECKLIST.md

# Reference full guide for details
cat STAGING_DEPLOYMENT_GUIDE.md
```

---

## 📋 Documentation Overview

| File | Purpose | When to Use |
|------|---------|-------------|
| **STAGING_DEPLOYMENT_SUMMARY.md** | Overview & status | First read |
| **STAGING_DEPLOYMENT_GUIDE.md** | Complete reference | Detailed implementation |
| **STAGING_CHECKLIST.md** | Step-by-step checklist | During deployment |
| **STAGING_SECRETS_CHECKLIST.md** | Secrets reference | Setting up secrets |
| **STAGING_ENV_TEMPLATE.md** | Env variables | Configuration |

---

## ⚡ Quick Reference

### Deployment Order

1. Backend → Encore Cloud (60-90 min)
2. Sanity → Import content (20-30 min)
3. Console → Cloudflare (15-20 min)
4. Landing → Cloudflare (20-30 min)
5. Mobile → EAS TestFlight (60-120 min)

**Total Time**: 4-6 hours

### Key URLs

- Backend: `https://staging-api.academorix.app`
- Console: `https://staging.academorix.app`
- Landing: `https://staging-web.academorix.app`

### Key Commands

```bash
# Backend
encore deploy --env staging

# Console
cd apps/console && pnpm build:staging && wrangler deploy --env staging

# Landing
cd apps/web && pnpm build:cf && wrangler deploy --env staging

# Mobile
cd apps/mobile && eas build --platform all --profile staging
```

---

## 🔍 Find What You Need

### "How do I deploy staging?"

→ Read STAGING_CHECKLIST.md for step-by-step

### "What secrets do I need?"

→ Read STAGING_SECRETS_CHECKLIST.md

### "How do I set environment variables?"

→ Read STAGING_ENV_TEMPLATE.md

### "What if something goes wrong?"

→ STAGING_DEPLOYMENT_GUIDE.md → Part 5 (Runbook) → Rollback Procedures

### "How do I verify deployment?"

→ STAGING_DEPLOYMENT_GUIDE.md → Part 4 (Verification)

### "What's the deployment architecture?"

→ STAGING_DEPLOYMENT_GUIDE.md → Part 2 (Infrastructure)

---

## 🎯 Current Status

✅ **PREPARATION COMPLETE**

**Blockers:**
- [ ] Backend TypeScript fixes (entity imports)
- [ ] Backend compiles cleanly

**Ready to Deploy:**
- Immediately after backend fixes

---

## 📞 Questions?

1. Check STAGING_DEPLOYMENT_GUIDE.md for detailed answers
2. Review troubleshooting sections in each doc
3. Contact: ops@academorix.com

---

**Created**: 2026-09-30  
**Last Updated**: 2026-09-30  
**Status**: Ready for deployment after backend fixes
