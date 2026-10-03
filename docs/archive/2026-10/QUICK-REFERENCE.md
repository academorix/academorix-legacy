# Quick Reference - Production Deployment

**One-page quick reference for production deployment**

## 🚀 Deploy Commands

### Backend (Encore)
```bash
# Automatic: Push to main
git push origin main

# Manual
cd services && encore deploy --env production

# Keep healthy
curl https://api.academorix.com/health
```

### Frontend (Workers)
```bash
# Landing
cd apps/web
pnpm build:cf && pnpm exec opennextjs-cloudflare deploy

# Console
cd apps/console
pnpm build && wrangler deploy
```

### Mobile (EAS)
```bash
cd apps/mobile

# Build
eas build --profile production --platform all --wait

# Submit
eas submit --profile production --platform all --latest
```

---

## 🔄 Rollback Commands

### Backend
```bash
encore deployment list
encore deployment rollback [id]
```

### Frontend
```bash
wrangler rollback
```

### Mobile (JS only)
```bash
eas update:rollback --channel production
```

---

## 🔐 Secrets Quick Setup

### Infisical (One-time)
```bash
# Install
brew install infisical

# Login
infisical login

# Set secret
infisical secrets set KEY_NAME "value" \
  --projectSlug=academorix \
  --envSlug=prod
```

### Encore
```bash
cd services
encore secret set --type production KEY_NAME
# Paste value
```

### Workers
```bash
cd apps/web
wrangler secret put KEY_NAME
# Enter value
```

---

## ✓ Pre-Launch Verification

```bash
# Run all checks
./tools/scripts/verify-deployment.sh

# Should see:
# ✓ All checks passed!
```

---

## 📊 Health Checks

```bash
# Backend
curl https://api.academorix.com/health

# Landing
curl -I https://academorix.com

# Console
curl -I https://app.academorix.com

# All should return 200
```

---

## 🆘 Emergency Contacts

| Service | Contact |
|---------|---------|
| Encore | support@encore.dev |
| Cloudflare | dash.cloudflare.com |
| Expo | expo.dev/support |

---

## 📋 Launch Checklist

**T-7 Days**:
- [ ] Set secrets in Infisical
- [ ] Configure GitHub variables
- [ ] Set up monitoring
- [ ] Configure DNS

**Launch Day**:
- [ ] Deploy backend
- [ ] Deploy frontend
- [ ] Build mobile apps
- [ ] Submit to stores
- [ ] Verify health checks

**Post-Launch**:
- [ ] Monitor error rates
- [ ] Check analytics
- [ ] Test user flows

---

## 📚 Docs Index

| Need | Read |
|------|------|
| Overview | DEPLOYMENT-PACKAGE-README.md |
| Full guide | DEPLOYMENT.md |
| Secrets | SECRETS.md |
| Launch | LAUNCH-CHECKLIST.md |
| Rollback | ROLLBACK.md |

---

**Remember**:
- Never commit secrets
- Always verify before deploying
- Keep rollback procedures ready
- Monitor after deployment
