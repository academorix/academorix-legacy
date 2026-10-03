# Secrets Management Guide

Complete reference for all secrets required by Academorix across all environments.

## Overview

**All secrets are stored in [Infisical](https://eu.infisical.com)** (European instance for GDPR compliance).

- Never commit secrets to Git
- Never store secrets in GitHub Actions
- Never log secret values
- Use OIDC authentication for CI/CD

## Infisical Project Structure

```
Project: academorix (eu.infisical.com)
│
├── Environment: dev
│   └── Test/debug secrets
│
├── Environment: staging
│   └── Integration testing secrets
│
└── Environment: prod
    └── Production secrets
```

## Secrets by Service

### Backend Services (Encore)

**Location**: Infisical folder `/services/backend`

| Secret Name | Description | How to Generate/Get | Required When |
|------------|-------------|---------------------|--------------|
| `BetterAuthSecret` | Session encryption key | `openssl rand -base64 32` | Now |
| `PickupCodePepper` | Child pickup code HMAC key | `openssl rand -base64 32` | Now |
| `CalendarTokenEncryptionKey` | OAuth token encryption | `openssl rand -base64 32` | Now |
| `FootbarTokenEncryptionKey` | Wearable OAuth encryption | `openssl rand -base64 32` | Now |
| `FootbarWebhookPathToken` | Webhook signature validation | `openssl rand -base64 32` | Now |
| `StripeSecretKey` | Stripe API key | Stripe Dashboard > Developers > API keys | Now |
| `StripeWebhookSecret` | Webhook signature key | Stripe Dashboard > Webhooks | Now |
| `StripeConnectWebhookSecret` | Connect webhook key | Stripe Dashboard > Webhooks | Now |
| `ResendApiKey` | Email delivery key | Resend Dashboard > API Keys | Now |
| `ExpoAccessToken` | Push notification key | Expo Dashboard > Settings > Access Tokens | Now |
| `GoogleClientSecret` | Google OAuth secret | Google Cloud Console > Credentials | Later |
| `AppleClientSecret` | Apple Sign In secret | Apple Developer Portal > Keys | Later |
| `MicrosoftClientSecret` | Microsoft OAuth secret | Azure Portal > App Registrations | Later |
| `GoogleCalendarClientSecret` | Calendar OAuth secret | Google Cloud Console | Later |
| `MicrosoftCalendarClientSecret` | Calendar OAuth secret | Azure Portal | Later |
| `FootbarClientSecret` | Wearable API secret | Footbar Partner Portal | Later |

#### Setting Encore Secrets

```bash
cd services

# Set a secret for production
encore secret set --type production BETTER_AUTH_SECRET

# You'll be prompted to paste the value
# Or pipe it:
echo "your-secret-value" | encore secret set --type production BETTER_AUTH_SECRET

# Verify secrets
encore secret list
```

### Web Landing (Cloudflare Workers)

**Location**: Infisical folder `/apps/web`

| Secret Name | Description | How to Get | Required When |
|-------------|-------------|------------|---------------|
| `SANITY_API_READ_TOKEN` | Read Sanity datasets | Sanity.io > API > Tokens | Now |
| `SANITY_REVALIDATE_SECRET` | Webhook verification | `openssl rand -base64 32` | Now |

#### Setting Worker Secrets

```bash
cd apps/web

# Interactive mode (hidden input)
wrangler secret put SANITY_API_READ_TOKEN

# Or from Infisical (CI/CD)
# Secrets are automatically injected by vault-secrets action
```

### CI/CD Pipeline (GitHub Actions)

**Location**: Infisical folder `/ci`

| Secret Name | Description | How to Get | Required When |
|-------------|-------------|------------|---------------|
| `CLOUDFLARE_API_TOKEN` | Deploy to Workers | Cloudflare Dashboard > API Tokens | Now |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account | Cloudflare Dashboard > Right sidebar | Now |
| `EXPO_TOKEN` | EAS Build/Submit | Expo Dashboard > Robot Users | Now |
| `SANITY_DEPLOY_TOKEN` | Deploy Studio | Sanity.io > API > Tokens | Now |
| `SANITY_AUTH_TOKEN` | Editor access | Sanity.io > API > Tokens | Later |
| `TURBO_TOKEN` | Remote cache (optional) | Turborepo Dashboard | Later |

#### Setting CI Secrets in Infisical

Via Web UI:
1. Navigate to https://eu.infisical.com
2. Select project `academorix`
3. Navigate to environment (dev/staging/prod)
4. Navigate to folder `/ci`
5. Add each key-value pair

Via CLI:
```bash
# Install Infisical CLI
brew install infisical

# Login
infisical login

# Set a secret
infisical secrets set CLOUDFLARE_API_TOKEN "your-token" \
  --projectId=proj_xxx \
  --envSlug=prod

# Or from file
infisical secrets upload .env.prod \
  --projectId=proj_xxx \
  --envSlug=prod
```

### Developer Tools (Local)

**Location**: Infisical folder `/agents`

| Secret Name | Description | How to Get | Required When |
|-------------|-------------|------------|---------------|
| `HEROUI_PERSONAL_TOKEN` | HeroUI Pro components | HeroUI Dashboard > Personal Tokens | Now |
| `CONTEXT7_API_KEY` | AI coding assistant | Context7 Dashboard > API Keys | Now |
| `ACADEMORIX_DEMO_PASSWORD` | Local demo login | Your choice (strong password) | Now |

These are for local development only, not used in production.

### GitHub Variables (Not Secrets)

Set in GitHub repo: Settings > Secrets and variables > Actions > Variables

| Variable Name | Description | Where to Find |
|---------------|-------------|---------------|
| `INFISICAL_IDENTITY_ID` | OIDC identity ID | Infisical > Access Control > Identities |
| `INFISICAL_PROJECT_SLUG` | Project identifier | Infisical > Project settings |
| `TURBO_TEAM` | Turborepo team | Turborepo Dashboard |

These are **NOT secrets** - they can be visible in logs.

## Environment-Specific Values

### Development (Local)

- Stripe: Test mode keys (sk_test_*)
- All other secrets: Development values
- No external service calls (use mock adapter)

### Staging

- Stripe: Test mode keys
- Real external service connections for testing
- Separate test data

### Production

- Stripe: Live mode keys (sk_live_*)
- All other secrets: Production values
- Real data, real transactions

## Secret Rotation Policy

### Automatic Rotation (Encore)

Encore secrets can be rotated:
```bash
# Generate new value
NEW_SECRET=$(openssl rand -base64 32)

# Update in Infisical first

# Then update Encore
encore secret set --type production BETTER_AUTH_SECRET <<< "$NEW_SECRET"

# Redeploy
encore deploy --env production
```

### Manual Rotation Schedule

| Secret Type | Rotation Frequency | Notes |
|-------------|-------------------|-------|
| Encryption keys | Annually | Requires data re-encryption |
| API keys | Quarterly | Update in provider dashboard first |
| OAuth secrets | Annually | Requires OAuth re-authorization |
| Webhook secrets | Annually | Update webhook endpoints |

## Security Best Practices

### DO:

✅ Use Infisical for all secrets
✅ Use OIDC authentication for CI/CD
✅ Rotate secrets regularly
✅ Use environment-specific values
✅ Audit secret access logs
✅ Generate secure random values

### DON'T:

❌ Commit secrets to Git
❌ Store secrets in GitHub Actions
❌ Log secret values
❌ Share secrets in chat/email
❌ Use same secret across environments
❌ Use weak passwords for demo accounts

## Troubleshooting

### Missing Secrets

**Symptom**: Encore deployment fails with "secret not found"

**Solution**:
```bash
# Check which secrets are missing
encore secret list

# Set missing secrets
encore secret set --type production <KEY_NAME>
```

### Invalid Secrets

**Symptom**: API authentication fails

**Solution**:
```bash
# Verify secret value
encore secret get --type production <KEY_NAME>

# Check provider dashboard (Stripe, etc.)
# Ensure secret matches

# Update if needed
encore secret set --type production <KEY_NAME>
```

### CI/CD Access Denied

**Symptom**: GitHub Actions fails with OIDC error

**Solution**:
1. Verify GitHub variables:
   - `INFISICAL_IDENTITY_ID`
   - `INFISICAL_PROJECT_SLUG`

2. Check Infisical Identity permissions:
   - Navigate to Access Control > Identities
   - Verify identity has read access to secrets

### Worker Secrets Not Applied

**Symptom**: Worker returns 500 with "missing secret"

**Solution**:
```bash
# Verify secret is set
wrangler secret list

# If missing, set it
wrangler secret put <KEY_NAME>

# Redeploy worker
wrangler deploy
```

## Secret Retrieval Commands

### For Humans (Local Dev)

```bash
# Start development with secrets
cd services
encore run

# Encore automatically loads secrets from:
# 1. Environment variables
# 2. Infisical (if configured)
# 3. Local .encore/secrets.json
```

### For CI/CD

```bash
# Secrets are automatically fetched by vault-secrets action
# See: .github/actions/vault-secrets

# Access secrets in workflow
echo "Secret is set: ${SOME_SECRET:-not set}"
```

## Emergency Procedures

### Compromised Secret

1. **Immediate**: Rotate the secret
   ```bash
   # Generate new value
   openssl rand -base64 32
   
   # Update in Infisical (web UI)
   
   # Update in provider dashboard (if applicable)
   
   # Update in Encore
   encore secret set --type production <KEY>
   
   # Redeploy
   encore deploy --env production
   ```

2. **Within 24 hours**:
   - Audit access logs
   - Review usage history
   - Notify affected users (if auth tokens)

### Lost Secret

If you lose a secret value:

1. **Check provider dashboard** (Stripe, Expo, etc.)
   - Many providers show tokens (or allow regeneration)

2. **Regenerate if needed**
   - Update Infisical
   - Update Encore
   - Redeploy

3. **For generated secrets** (encryption keys):
   - Generate new secret
   - Note: May require data migration

## Key Generation

```bash
# Generate secure random value (32 bytes, base64)
openssl rand -base64 32

# Copy to clipboard
openssl rand -base64 32 | pbcopy

# Generate with specific length
openssl rand -base64 64  # 64 bytes

# Generate hex instead
openssl rand -hex 32
```

## Checklist for New Deployment

Before deploying to a new environment:

- [ ] All secrets set in Infisical for target environment
- [ ] GitHub Variables set (`INFISICAL_IDENTITY_ID`, `INFISICAL_PROJECT_SLUG`)
- [ ] Encore secrets synchronized
- [ ] Worker secrets set
- [ ] EAS credentials configured
- [ ] Third-party services configured (Stripe, Resend, OAuth)
- [ ] Verify secrets with deployment smoke test

## Support

- **Infisical Docs**: https://infisical.com/docs
- **Encore Secrets**: https://encore.dev/docs/develop/secrets
- **Cloudflare Secrets**: https://developers.cloudflare.com/workers/configuration/secrets/
- **EAS Secrets**: https://docs.expo.dev/app-signing/app-credentials/

---

**Security Contact**: security@academorix.com  
**Last Updated**: 2026-09-30
