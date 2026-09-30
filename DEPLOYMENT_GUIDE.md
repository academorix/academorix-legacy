# Academorix Production Deployment Guide

**Complete step-by-step guide to deploy Academorix to production.**

---

## 📋 Pre-Deployment Checklist

### **Required Accounts** (Set up by human)

- [ ] **Git Repository**: GitHub or GitLab
- [ ] **Cloudflare Account**: For Workers + CDN
- [ ] **Encore Account**: For backend deployment
- [ ] **Apple Developer Account**: For iOS app
- [ ] **Google Play Developer Account**: For Android app
- [ ] **Expo (EAS) Account**: For mobile builds
- [ ] **Stripe Account**: Test + Production
- [ ] **Sanity Project**: For landing content
- [ ] **PostHog Account**: For analytics
- [ ] **Google Analytics 4**: For landing analytics

### **Required Secrets** (Set by human, NEVER in code)

**Backend Secrets**:
- [ ] `BetterAuthSecret` - Session encryption
- [ ] `AnthropicApiKey` - AI features (if enabled)
- [ ] `GoogleClientSecret` - OAuth
- [ ] `AppleClientSecret` - OAuth
- [ ] `MicrosoftClientSecret` - OAuth
- [ ] `ResendApiKey` - Email delivery
- [ ] `FootbarClientSecret` - Wearable integration
- [ ] `StripeSecretKey` - Payment processing
- [ ] `StripeWebhookSecret` - Webhook verification

**Frontend Secrets**:
- [ ] `SANITY_API_READ_TOKEN` - Draft mode
- [ ] `SANITY_REVALIDATE_SECRET` - Webhook secret
- [ ] `EXPO_PUBLIC_POSTHOG_KEY` - Analytics
- [ ] `VITE_POSTHOG_KEY` - Console analytics
- [ ] `GA4_MEASUREMENT_ID` - Landing analytics

**Mobile Secrets**:
- [ ] `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` - Payments
- [ ] `EXPO_PUBLIC_POSTHOG_KEY` - Analytics
- [ ] Apple App Store Connect API Key
- [ ] Google Play Service Account JSON

---

## 🚀 Deployment Order

### **Phase 1: Infrastructure Setup** (Day 1)

#### 1.1 Git Repository
```bash
# Choose your platform (GitHub or GitLab)
# Example for GitHub:
gh repo create academorix --private
git remote add origin https://github.com/YOUR_ORG/academorix.git
git push -u origin main
```

#### 1.2 Cloudflare Setup
```bash
# Install Wrangler CLI
pnpm add -g wrangler

# Login to Cloudflare
wrangler login

# Create namespace for production
wrangler kv:namespace create ACADEMORIX_CACHE

# Note the namespace ID for wrangler.jsonc
```

#### 1.3 Encore Cloud Setup
```bash
# Install Encore CLI
brew install encoredDev/encore/encore

# Login to Encore
encore login

# Create app
encore app create academorix --cloud
```

### **Phase 2: Backend Deployment** (Day 2)

#### 2.1 Configure Secrets in Encore
```bash
# Set each secret via Encore dashboard or CLI
encore secret set BetterAuthSecret --type production
encore secret set ResendApiKey --type production
# ... repeat for all backend secrets
```

#### 2.2 Deploy Backend
```bash
# From repo root
cd services

# Deploy to Encore Cloud
encore deploy --env production

# Verify deployment
encore logs --env production
```

#### 2.3 Run Migrations
```bash
# Backend migrations run automatically on deploy
# Verify database setup
encore run --env production
# Check logs for successful migration
```

### **Phase 3: Frontend Deployment** (Day 3)

#### 3.1 Console Deployment
```bash
cd apps/console

# Configure wrangler.jsonc with:
# - Your Encore backend URL
# - KV namespace IDs
# - Route patterns

# Build for production
pnpm build:prod

# Deploy to Cloudflare Workers
wrangler deploy

# Verify deployment
# Console should be live at: https://console.academorix.app
```

#### 3.2 Landing Site Deployment
```bash
cd apps/web  # Will be renamed to apps/landing

# Configure Sanity environment
export SANITY_PROJECT_ID=your_project_id
export SANITY_DATASET=production

# Import Sanity content (human step)
npx sanity dataset import seed/landing.ndjson production --replace

# Build for production
pnpm build

# Deploy to Cloudflare Workers
wrangler deploy

# Verify deployment
# Landing should be live at: https://academorix.app
```

### **Phase 4: Mobile Deployment** (Day 4-5)

#### 4.1 Configure EAS
```bash
cd apps/mobile

# Login to Expo
eas login

# Configure project
eas build:configure

# Update app.json with:
# - Bundle identifier (iOS)
# - Package name (Android)
# - EAS project ID
```

#### 4.2 Configure App Store Connect
```bash
# Create app in App Store Connect
# Create API Key with App Manager role
# Download .p8 key file

# Configure in eas.json:
{
  "build": {
    "production": {
      "ios": {
        "autoIncrement": true,
        "appIdentifier": "app.academorix.mobile"
      }
    }
  }
}
```

#### 4.3 Build and Submit iOS
```bash
# Build for iOS
eas build --platform ios --profile production

# Wait for build to complete
eas build:list

# Submit to App Store
eas submit --platform ios --latest

# Or manual submit via App Store Connect
```

#### 4.4 Build and Submit Android
```bash
# Build for Android
eas build --platform android --profile production

# Submit to Google Play
eas submit --platform android --latest
```

### **Phase 5: Domain & SSL** (Day 6)

#### 5.1 Configure Custom Domain
```bash
# Cloudflare Workers custom domain
wrangler domains add academorix.app
wrangler domains add console.academorix.app
wrangler domains add api.academorix.app

# DNS configuration (in your domain registrar):
# A record: @ -> Cloudflare IP
# CNAME: console -> console.academorix.workers.dev
# CNAME: api -> [Encore Cloud URL]
```

#### 5.2 SSL Certificates
```bash
# Cloudflare provides automatic SSL
# Verify SSL is active:
curl -I https://academorix.app
# Should see: Strict-Transport-Security header
```

---

## 🔐 Security Configuration

### **CORS Setup**
Backend CORS is configured in `encore.app`:
```json
{
  "cors": {
    "allow_origins": [
      "https://academorix.app",
      "https://console.academorix.app"
    ]
  }
}
```

### **Rate Limiting**
Already configured in backend services. Verify limits:
- Public endpoints: 60 reads/10 writes per hour
- Authenticated: Higher limits per plan

### **Content Security Policy**
Configured in frontend apps. Verify headers:
```
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'
```

---

## 📊 Monitoring Setup

### **Error Tracking**
```bash
# View backend logs
encore logs --env production --follow

# Set up alerts in Encore dashboard for:
# - Error rate > 1%
# - Response time > 2s
# - 5xx errors
```

### **Performance Monitoring**
- Backend: Encore provides built-in monitoring
- Frontend: PostHog + Web Vitals
- Mobile: PostHog Native SDK

### **Uptime Monitoring**
Set up external monitoring (e.g., Pingdom, UptimeRobot):
- https://academorix.app (landing)
- https://console.academorix.app (console)
- https://api.academorix.app/health (backend health)

---

## 🔄 Rollback Procedures

### **Backend Rollback**
```bash
# View previous deployments
encore deploy list --env production

# Rollback to previous version
encore deploy rollback --env production --version [VERSION]
```

### **Frontend Rollback**
```bash
# Cloudflare Workers
wrangler rollback

# Or redeploy previous version
git checkout [previous-commit]
pnpm build
wrangler deploy
```

### **Mobile Rollback**
```bash
# iOS: Update TestFlight external build number
eas submit --platform ios --id=[previous-build-id]

# Android: Update Google Play rollout percentage
# Via Google Play Console
```

---

## ✅ Post-Deployment Verification

### **Backend Health Check**
```bash
# Health endpoint
curl https://api.academorix.app/health

# Verify tenant isolation
# Run isolation tests against production (read-only)
encore test --env production isolation.test.ts
```

### **Frontend Integration Test**
```bash
# Console
curl -I https://console.academorix.app
# Should return 200

# Landing
curl -I https://academorix.app
# Should return 200
```

### **Mobile App Test**
- Download from TestFlight/Internal testing
- Sign in with production account
- Complete critical user journey
- Verify all native modules work

---

## 📞 Support & Incident Response

### **On-Call Setup**
1. Define on-call rotation schedule
2. Configure PagerDuty or similar
3. Set up escalation policies
4. Document runbooks for common issues

### **Incident Response**
1. **Severity 1** (Service down): Page on-call immediately
2. **Severity 2** (Degraded): Slack alert, investigate within 30m
3. **Severity 3** (Minor issue): Ticket, investigate next business day

### **Communication Channels**
- Engineering Slack: #academorix-incidents
- Status Page: https://status.academorix.com
- Customer Support: support@academorix.com

---

## 🎯 Launch Day Checklist

### **Pre-Launch** (Morning)
- [ ] All services deployed and healthy
- [ ] SSL certificates verified
- [ ] DNS propagated (use dig or nslookup)
- [ ] Mobile apps approved in stores
- [ ] Monitoring dashboards configured
- [ ] Team available for support

### **Launch** (Go-time)
- [ ] Enable production traffic
- [ ] Monitor error rates
- [ ] Watch performance metrics
- [ ] Test critical user journeys
- [ ] Mobile app available in stores

### **Post-Launch** (Ongoing)
- [ ] Monitor for 1 hour
- [ ] Customer feedback channels open
- [ ] Team standdown after 4 hours if stable
- [ ] Schedule post-launch review

---

## 📝 Environment Variables Reference

### **Backend** (`services/.encore/secrets.json`)
```json
{
  "BetterAuthSecret": "[SET IN ENCORE DASHBOARD]",
  "ResendApiKey": "[SET IN ENCORE DASHBOARD]",
  "StripeSecretKey": "[SET IN ENCORE DASHBOARD]"
}
```

### **Console** (`apps/console/.env.production`)
```env
VITE_API_URL=https://api.academorix.app
VITE_API_MODE=http
VITE_POSTHOG_KEY=[YOUR_KEY]
```

### **Mobile** (`apps/mobile/.env.production`)
```env
EXPO_PUBLIC_API_URL=https://api.academorix.app
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=[YOUR_KEY]
EXPO_PUBLIC_POSTHOG_KEY=[YOUR_KEY]
```

---

## 🎊 Congratulations!

After completing this guide, you will have:
- ✅ Production backend deployed
- ✅ Mobile apps in stores
- ✅ Console live for staff
- ✅ Landing site live for marketing
- ✅ Complete monitoring and alerting
- ✅ Rollback procedures documented

**Welcome to production!** 🚀
