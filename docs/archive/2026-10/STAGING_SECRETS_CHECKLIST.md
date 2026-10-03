# Staging Secrets Checklist

Quick reference for setting up staging secrets.

---

## Backend Secrets (Encore)

Set via: `encore secret set --type staging <NAME>`

### Generate These (Random Values)

```bash
# Authentication
openssl rand -base64 32 | pbcopy  # BetterAuthSecret
openssl rand -base64 32 | pbcopy  # PickupCodePepper
openssl rand -base64 32 | pbcopy  # CalendarTokenEncryptionKey
openssl rand -base64 32 | pbcopy  # FootbarTokenEncryptionKey (optional)

# CMS
openssl rand -base64 32 | pbcopy  # SanityWebhookSecret
```

### Obtain from Providers

| Secret | Source | Where to Get |
|--------|--------|--------------|
| `GoogleClientSecret` | Google Cloud Console | APIs & Services → Credentials → OAuth 2.0 Client IDs |
| `AppleClientSecret` | Apple Developer Portal | Certificates, Identifiers & Profiles → Auth Keys |
| `MicrosoftClientSecret` | Azure Portal | App Registrations → Certificates & secrets |
| `StripeSecretKey` | Stripe Dashboard | Test mode → Developers → API Keys → `sk_test_...` |
| `StripeWebhookSecret` | Stripe Dashboard | Webhooks → Click webhook → Signing secret → `whsec_...` |
| `ResendApiKey` | Resend Dashboard | API Keys → Create API Key → `re_...` |
| `ExpoAccessToken` | Expo Dashboard | Account Settings → Access Tokens |
| `SanityApiToken` | Sanity Manage | Project → API → Tokens → Create token (staging dataset) |
| `FootbarClientSecret` | Footbar Developer Portal | Your App → Client Secret (optional) |

---

## Frontend Secrets (Cloudflare Workers)

Set via: `wrangler secret put <NAME> --env staging`

### Console (`apps/console`)

| Secret | Source | Value |
|--------|--------|-------|
| `VITE_POSTHOG_KEY` | PostHog Project | Staging project API key |

### Landing (`apps/web`)

| Secret | Source | Value |
|--------|--------|-------|
| `SANITY_API_READ_TOKEN` | Sanity Manage | Read token for staging dataset |
| `SANITY_REVALIDATE_SECRET` | Random | Same as `SanityWebhookSecret` in backend |

---

## Mobile Secrets (EAS)

Set via: `eas secret:set <NAME> <VALUE> --environment preview`

| Secret | Source | Value |
|--------|--------|-------|
| `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Stripe Dashboard | `pk_test_...` |
| `EXPO_PUBLIC_POSTHOG_KEY` | PostHog Project | Staging project API key |

---

## Quick Setup Commands

### Backend (Encore)

```bash
cd services

# Auth secrets (auto-generate)
echo -n "$(openssl rand -base64 32)" | encore secret set --type staging BetterAuthSecret
echo -n "$(openssl rand -base64 32)" | encore secret set --type staging PickupCodePepper
echo -n "$(openssl rand -base64 32)" | encore secret set --type staging CalendarTokenEncryptionKey

# OAuth (paste when prompted)
encore secret set --type staging GoogleClientSecret
encore secret set --type staging AppleClientSecret
encore secret set --type staging MicrosoftClientSecret

# Payments (test mode)
encore secret set --type staging StripeSecretKey
encore secret set --type staging StripeWebhookSecret

# Email
encore secret set --type staging ResendApiKey

# Push
encore secret set --type staging ExpoAccessToken

# CMS
encore secret set --type staging SanityApiToken
echo -n "$(openssl rand -base64 32)" | encore secret set --type staging SanityWebhookSecret

# Integrations (optional)
encore secret set --type staging FootbarClientSecret
encore secret set --type staging FootbarTokenEncryptionKey

# Verify all set
encore secret list --type staging
```

### Frontend (Cloudflare)

```bash
# Console
cd apps/console
wrangler secret put VITE_POSTHOG_KEY --env staging

# Landing
cd ../web
wrangler secret put SANITY_API_READ_TOKEN --env staging
wrangler secret put SANITY_REVALIDATE_SECRET --env staging
```

### Mobile (EAS)

```bash
cd apps/mobile
eas secret:set EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY "pk_test_..." --environment preview
eas secret:set EXPO_PUBLIC_POSTHOG_KEY "phc_staging_..." --environment preview
```

---

## Verification

```bash
# Check backend secrets
encore secret list --type staging

# Check Cloudflare secrets
wrangler secret list --env staging

# Check EAS secrets
eas secret:list --environment preview
```

---

## Notes

- ✅ All secrets use **test/development** values (not production)
- ✅ Stripe in **test mode** (`sk_test_` and `pk_test_`)
- ✅ PostHog uses **staging project** (separate from production)
- ✅ Sanity uses **staging dataset** (not production)
- ✅ OAuth apps are **test apps** (separate from production)
- ✅ BetterAuthSecret is **different** from production
- ⚠️ Never use same secrets across environments

---

**After setting secrets**: Proceed to STAGING_DEPLOYMENT_GUIDE.md Part 3
