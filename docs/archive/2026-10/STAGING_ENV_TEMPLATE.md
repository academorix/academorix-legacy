# Staging Environment Variables Template

Copy this template and fill in values (DO NOT COMMIT with actual values).

---

## Backend (Encore) - Set via CLI

```bash
# Authentication (generate these)
BetterAuthSecret="[generate: openssl rand -base64 32]"
PickupCodePepper="[generate: openssl rand -base64 32]"
CalendarTokenEncryptionKey="[generate: openssl rand -base64 32]"

# OAuth (obtain from providers)
GoogleClientSecret="[from Google Cloud Console - OAuth client]"
AppleClientSecret="[from Apple Developer Portal]"
MicrosoftClientSecret="[from Azure Portal]"

# Payments (test mode)
StripeSecretKey="sk_test_[from Stripe test mode]"
StripeWebhookSecret="whsec_[from Stripe webhook]"
StripeConnectWebhookSecret="whsec_[from Connect webhook]"

# Email (test)
ResendApiKey="re_[from Resend - test key]"

# Push notifications
ExpoAccessToken="[from Expo settings]"

# CMS
SanityApiToken="[from Sanity - read/write token for staging dataset]"
SanityWebhookSecret="[generate: openssl rand -base64 32]"

# Integrations (optional)
FootbarClientSecret="[from Footbar - if using]"
FootbarTokenEncryptionKey="[generate: openssl rand -base64 32]"
FootbarWebhookPathToken="[generate: random unguessable token]"

# Calendar sync (if using)
GoogleCalendarClientSecret="[from Google - calendar OAuth]"
MicrosoftGraphClientSecret="[from Azure - Graph API]"
```

---

## Frontend (Cloudflare) - Set via wrangler

### Console (`apps/console`)

```bash
VITE_POSTHOG_KEY="phc_[staging project key]"
```

### Landing (`apps/web`)

```bash
SANITY_API_READ_TOKEN="[from Sanity - read token for staging]"
SANITY_REVALIDATE_SECRET="[same as SanityWebhookSecret in backend]"
```

---

## Mobile (EAS) - Set via eas CLI

```bash
EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY="pk_test_[from Stripe test mode]"
EXPO_PUBLIC_POSTHOG_KEY="phc_[staging project key]"
```

---

## Non-Secret Configuration (Safe to commit)

### Console (`apps/console/.env.staging`)

```bash
VITE_APP_ENV=staging
VITE_API_MODE=http
VITE_API_URL=https://staging-api.academorix.app
VITE_COOKIE_DOMAIN=staging.academorix.app
VITE_LANDING_URL=https://staging-web.academorix.app

# OAuth client IDs (public)
VITE_GOOGLE_CLIENT_ID="[test-oauth-client-id].apps.googleusercontent.com"
VITE_APPLE_CLIENT_ID=com.academorix.staging
VITE_MICROSOFT_CLIENT_ID="[test-client-id]"

# PostHog (use secret for actual key)
VITE_POSTHOG_HOST=https://eu.posthog.com

# Stripe (use secret for actual key)
# VITE_STRIPE_PUBLISHABLE_KEY=pk_test_...

# Feature flags
VITE_ENABLE_WEARABLES=false
VITE_ENABLE_CALENDAR_SYNC=false
```

### Landing (`apps/web/.env.staging`)

```bash
SANITY_PROJECT_ID=8h1qe8ww
SANITY_DATASET=staging
NEXT_PUBLIC_APP_ENV=staging
NEXT_PUBLIC_POSTHOG_HOST=https://eu.posthog.com
```

### Mobile (`apps/mobile/.env.staging`)

```bash
EXPO_PUBLIC_APP_ENV=staging
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_API_URL=https://staging-api.academorix.app

# OAuth client IDs (public)
EXPO_PUBLIC_GOOGLE_CLIENT_ID="[test-oauth-client-id].apps.googleusercontent.com"
EXPO_PUBLIC_APPLE_CLIENT_ID=com.academorix.staging

# Feature flags
EXPO_PUBLIC_ENABLE_WEARABLES=false
```

---

## Quick Setup Script

Save as `setup-staging-secrets.sh`:

```bash
#!/bin/bash
set -e

echo "🔐 Setting up staging secrets..."

# Backend
cd services
echo -n "$(openssl rand -base64 32)" | encore secret set --type staging BetterAuthSecret
echo -n "$(openssl rand -base64 32)" | encore secret set --type staging PickupCodePepper
echo -n "$(openssl rand -base64 32)" | encore secret set --type staging CalendarTokenEncryptionKey
echo -n "$(openssl rand -base64 32)" | encore secret set --type staging SanityWebhookSecret

echo "✅ Generated random secrets"
echo ""
echo "⚠️  Now set these manually (have values ready):"
echo "  - GoogleClientSecret"
echo "  - AppleClientSecret"
echo "  - MicrosoftClientSecret"
echo "  - StripeSecretKey"
echo "  - StripeWebhookSecret"
echo "  - ResendApiKey"
echo "  - ExpoAccessToken"
echo "  - SanityApiToken"
echo ""
echo "Run: encore secret set --type staging <NAME>"
echo ""

# Frontend
cd ../apps/console
echo "📋 Set Console secrets:"
echo "  wrangler secret put VITE_POSTHOG_KEY --env staging"
echo ""

cd ../web
echo "📋 Set Landing secrets:"
echo "  wrangler secret put SANITY_API_READ_TOKEN --env staging"
echo "  wrangler secret put SANITY_REVALIDATE_SECRET --env staging"
echo ""

# Mobile
cd ../mobile
echo "📱 Set Mobile secrets:"
echo "  eas secret:set EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY 'pk_test_...' --environment preview"
echo "  eas secret:set EXPO_PUBLIC_POSTHOG_KEY 'phc_...' --environment preview"
echo ""

echo "✅ Setup script complete!"
echo ""
echo "Next steps:"
echo "1. Set all manual secrets listed above"
echo "2. Run: encore secret list --type staging"
echo "3. Proceed to deployment"
```

Make executable:
```bash
chmod +x setup-staging-secrets.sh
./setup-staging-secrets.sh
```

---

## Verification

### Check Backend Secrets
```bash
cd services
encore secret list --type staging
```

Expected output:
```
BetterAuthSecret          (staging)  ✅
PickupCodePepper          (staging)  ✅
CalendarTokenEncryptionKey (staging)  ✅
GoogleClientSecret        (staging)  ✅
AppleClientSecret         (staging)  ✅
MicrosoftClientSecret     (staging)  ✅
StripeSecretKey           (staging)  ✅
StripeWebhookSecret       (staging)  ✅
ResendApiKey              (staging)  ✅
ExpoAccessToken           (staging)  ✅
SanityApiToken            (staging)  ✅
SanityWebhookSecret       (staging)  ✅
```

### Check Frontend Secrets
```bash
# Console
cd apps/console
wrangler secret list --env staging

# Landing
cd ../web
wrangler secret list --env staging
```

### Check Mobile Secrets
```bash
cd apps/mobile
eas secret:list --environment preview
```

---

## Notes

- 🔒 **NEVER commit actual secret values** to git
- 🔑 Use **test mode** for all services (Stripe, OAuth, etc.)
- 🌍 Staging uses **different secrets** from production
- 📝 Update this template as new secrets are added
- 🔄 Rotate secrets **quarterly** or if compromised

---

**After setting all secrets**: Proceed to STAGING_CHECKLIST.md deployment phase
