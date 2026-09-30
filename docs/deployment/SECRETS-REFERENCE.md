# Academorix — Secrets Reference Guide

**Version**: 2026-09-30  
**Classification**: INTERNAL - OPS ONLY

---

## ⚠️ SECURITY NOTICE

**NEVER**:
- Commit secret values to files, tests, fixtures, or logs
- Share secret values in chat, email, or documents
- Store secrets in plain text files
- Include secrets in screenshots
- Use production secrets in development/testing

**ALWAYS**:
- Use secret management systems (Encore secrets, Cloudflare Worker secrets, CI secrets)
- Rotate secrets periodically (quarterly for production)
- Audit secret access logs
- Use least-privilege permissions
- Treat secrets as compromised if exposed

---

## Table of Contents

1. [Secrets by Service](#secrets-by-service)
2. [Secret Generation](#secret-generation)
3. [Setting Secrets](#setting-secrets)
4. [Secret Rotation](#secret-rotation)
5. [Emergency Procedures](#emergency-procedures)

---

## Secrets by Service

### 1. Identity Service (`services/identity`)

| Secret Name | Purpose | Type | Required |
|-------------|---------|------|----------|
| `BetterAuthSecret` | JWT and session token signing | Random 32 bytes (base64) | **Yes** (prod) |
| `GoogleClientSecret` | Google OAuth 2.0 client secret | OAuth secret | Optional |
| `AppleClientSecret` | Apple Sign In client secret | JWT signed with team key | Optional |
| `MicrosoftClientSecret` | Microsoft Entra client secret | OAuth secret | Optional |

**Notes**:
- `BetterAuthSecret` can be any random string. Local/test uses a development default.
- OAuth provider secrets are only required if those sign-in methods are enabled.
- Provider is enabled only when its secret is set (see `identity/secrets.ts`).

**Verification**:
```bash
# After setting, verify auth service starts
encore run --env production

# Test OAuth flow manually
# (Requires running frontend)
```

---

### 2. Commerce Service (`services/commerce`)

| Secret Name | Purpose | Type | Required |
|-------------|---------|------|----------|
| `StripeSecretKey` | Stripe API key | API key (sk_live_...) | **Yes** (for payments) |
| `StripeWebhookSecret` | Main webhook signing secret | Signing secret (whsec_...) | **Yes** (if webhooks enabled) |
| `StripeConnectWebhookSecret` | Connect webhook signing secret | Signing secret (whsec_...) | **Yes** (if Connect enabled) |

**Notes**:
- **Live keys refused outside production**. Test mode uses `sk_test_...`.
- Encore enforces: live keys only in production environment.
- Without `StripeSecretKey`, a fake provider answers (deterministic `pi_fake_...` IDs).

**Webhook Setup**:
1. Create webhook endpoint in Stripe Dashboard
2. Copy signing secret (starts with `whsec_`)
3. Set as secret
4. Verify signature validation works

**Verification**:
```bash
# Test webhook signature verification (use test secret)
curl -X POST https://api.academorix.com/webhooks/stripe \
  -H "Stripe-Signature: t=<timestamp>,v1=<signature>" \
  -H "Content-Type: application/json" \
  -d '{"type": "test"}'

# Should return 200 (valid) or 400 (invalid signature)
```

---

### 3. Notifications Service (`services/notifications`)

| Secret Name | Purpose | Type | Required |
|-------------|---------|------|----------|
| `ResendApiKey` | Email delivery via Resend | API key (re_...) | **Yes** (for email) |
| `ExpoAccessToken` | Expo Push Notifications (enhanced security) | Access token | Optional |

**Notes**:
- Without `ResendApiKey`, email is logged and skipped in cloud environments.
- Local dev falls back to Mailpit container (localhost:8025).
- `ExpoAccessToken` is optional; push works without it.

**Email Provider Setup**:
1. Create Resend account
2. Verify domain: `academorix.com`
3. Verify sender: `notifications@academorix.com`
4. Create API key with "Sending" permission
5. Set as `ResendApiKey`

**Verification**:
```bash
# Send test email (via admin endpoint)
curl -X POST https://api.academorix.com/admin/test-email \
  -H "Authorization: Bearer <admin-token>" \
  -H "Content-Type: application/json" \
  -d '{"to": "test@example.com"}'

# Check Resend dashboard for delivery status
```

---

### 4. Safety Service (`services/safety`)

| Secret Name | Purpose | Type | Required |
|-------------|---------|------|----------|
| `PickupCodePepper` | HMAC key for pickup code hashing | Random 32 bytes (base64) | **Yes** (prod) |

**Notes**:
- Pickup codes are 6 digits (only 1M values). Without pepper, hash is reversible.
- Pepper ensures one-way hash even if database is compromised.
- Local/test uses fixed development key.

**Security**:
- **Never log pepper value**
- **Never store pickup codes** (only keyed hashes)
- Compare hashes only: `hashCode(tenantId, code)`

**Verification**:
```bash
# Test hash generation (run locally)
encore run
# Use admin endpoint to verify code hashing works
```

---

### 5. Wearables Service (`services/wearables`)

| Secret Name | Purpose | Type | Required |
|-------------|---------|------|----------|
| `FootbarClientSecret` | OAuth client secret | OAuth secret | **Yes** (for Footbar) |
| `FootbarTokenEncryptionKey` | Encryption key for OAuth tokens | Keyring format (see below) | **Yes** (for Footbar) |
| `FootbarWebhookPathToken` | Unguessable webhook path segment | Random string | **Yes** (for webhooks) |

**Keyring Format**: `<kid>:<base64-encoded-32-bytes>[,<kid>:<key>...]`

Example:
```
a1b2c3d4:SGVsbG8gV29ybGQgSGVsbG8gV29ybGQgSGVsbG8gV29ybGQ=
```

For key rotation:
```
old-key-id:OldBase64Key...,new-key-id:NewBase64Key...
```

**Notes**:
- First key in list is used for encryption.
- All keys are tried for decryption (supports rotation).
- Tokens are AES-256-GCM encrypted, AAD = connection ID.
- Tokens purged on disconnect, revoke, or `invalid_grant`.

**OAuth Setup**:
1. Create Footbar developer account
2. Register OAuth application
3. Note Client ID (env var) and Client Secret (secret)
4. Configure redirect URI: `https://api.academorix.com/integrations/footbar/callback`

**Webhook Setup**:
1. Generate random path token: `openssl rand -hex 16`
2. Set as `FootbarWebhookPathToken`
3. Webhook URL: `https://api.academorix.com/integrations/footbar/webhook/<token>`

**Verification**:
```bash
# Test OAuth flow (requires frontend running)
# Monitor: encore logs --env production | grep footbar
```

---

### 6. Calendar Sync Service (`services/calendar-sync`)

| Secret Name | Purpose | Type | Required |
|-------------|---------|------|----------|
| `GoogleCalendarClientSecret` | Google OAuth client secret | OAuth secret | **Yes** (for Google Calendar) |
| `MicrosoftCalendarClientSecret` | Microsoft Entra client secret | OAuth secret | **Yes** (for Outlook) |
| `CalendarTokenEncryptionKey` | Encryption key for OAuth tokens | Keyring format | **Yes** (for calendar sync) |

**Keyring Format**: Same as `FootbarTokenEncryptionKey`

**OAuth Setup (Google)**:
1. Create Google Cloud project
2. Enable Google Calendar API
3. Create OAuth 2.0 credentials
4. Set redirect URI: `https://api.academorix.com/integrations/calendar/google/callback`
5. Set push notification webhook: `https://api.academorix.com/integrations/calendar/google/notify`

**OAuth Setup (Microsoft)**:
1. Create Azure AD app registration
2. Grant `Calendars.ReadWrite` permission
3. Create client secret
4. Configure redirect URIs

**Verification**:
```bash
# Test calendar connection (requires frontend)
# Monitor: encore logs --env production | grep calendar
```

---

### 7. Cloudflare Worker Secrets (`apps/web`)

| Secret Name | Purpose | Type | Required |
|--------------|---------|------|----------|
| `SANITY_API_TOKEN` | Read Sanity CMS content | API token | **Yes** |
| `REVALIDATE_SECRET` | Protect revalidation endpoint | Random string | **Yes** |

**Sanity Token Setup**:
1. Go to Sanity project settings
2. Create API token with "Reader" permissions
3. Copy token
4. Set as Worker secret

**Revalidation Secret Setup**:
1. Generate random string: `openssl rand -hex 32`
2. Set as Worker secret
3. Use same secret in Sanity webhook configuration

**Setting Worker Secrets**:
```bash
cd apps/web
npx wrangler secret put SANITY_API_TOKEN
# (prompts for value)

npx wrangler secret put REVALIDATE_SECRET
# (prompts for value)
```

---

### 8. CI/CD Secrets (GitHub Actions)

| Secret Name | Purpose | Repository | Required |
|--------------|---------|------------|----------|
| `CLOUDFLARE_API_TOKEN` | Deploy Workers | Repository secrets | **Yes** |
| `EXPO_TOKEN` | EAS builds and submissions | Repository secrets | **Yes** (for mobile) |
| `ENCORE_API_KEY` | Encore Cloud deployment | Repository secrets | **Yes** |
| `SANITY_API_TOKEN` | Import Sanity datasets | Repository secrets | **Yes** |

**Notes**:
- Use repository secrets, not environment secrets (unless using protection rules).
- Rotate tokens quarterly.
- Use fine-grained tokens with minimal permissions.

**Cloudflare Token Setup**:
1. Create API token in Cloudflare dashboard
2. Permissions: `Workers Scripts:Edit`, `Workers KV Storage:Edit`
3. TTL: Forever (rotate manually)
4. Add as repository secret

**Expo Token Setup**:
1. Login to Expo: `eas login`
2. Generate token: `eas whoami` → Settings → Tokens
3. Add as repository secret

**Encore API Key Setup**:
1. Go to Encore Cloud dashboard
2. Create API key
3. Add as repository secret

---

## Secret Generation

### Random Secrets (Base64)

Use for: `BetterAuthSecret`, `PickupCodePepper`, `REVALIDATE_SECRET`

```bash
# 32 bytes, base64 encoded
openssl rand -base64 32

# 32 bytes, hex encoded
openssl rand -hex 32
```

### Encryption Keyrings

Use for: `FootbarTokenEncryptionKey`, `CalendarTokenEncryptionKey`

```bash
# Generate key ID
KID=$(openssl rand -hex 4)

# Generate 32-byte key and base64 encode
KEY=$(openssl rand -base64 32)

# Combine
echo "${KID}:${KEY}"

# For rotation, generate second key
KID2=$(openssl rand -hex 4)
KEY2=$(openssl rand -base64 32)

# Combined keyring (first key encrypts)
echo "${KID}:${KEY},${KID2}:${KEY2}"
```

### Webhook Path Tokens

Use for: `FootbarWebhookPathToken`

```bash
# Random path segment (URL-safe)
openssl rand -hex 16

# Or base64 (URL-safe)
openssl rand -base64 24 | tr '+/' '-_' | tr -d '='
```

---

## Setting Secrets

### Encore Secrets

```bash
# List secrets for environment
encore secret list --type prod

# Set secret (interactive)
encore secret set --type prod BetterAuthSecret

# Set secret from stdin (avoid command line history)
echo -n "$(openssl rand -base64 32)" | encore secret set --type prod BetterAuthSecret

# Set for different environment
encore secret set --type staging BetterAuthSecret
encore secret set --type local BetterAuthSecret
```

### Cloudflare Worker Secrets

```bash
# Set secret
npx wrangler secret put SANITY_API_TOKEN

# Set for staging environment
npx wrangler secret put SANITY_API_TOKEN --env staging
```

### GitHub Actions Secrets

1. Go to repository → Settings → Secrets and variables → Actions
2. Click "New repository secret"
3. Enter name and value
4. Click "Add secret"

---

## Secret Rotation

### Rotation Schedule

| Secret | Rotation Frequency | Method |
|--------|-------------------|--------|
| `BetterAuthSecret` | Quarterly (or if compromised) | Requires user re-login |
| OAuth client secrets | Quarterly (or if compromised) | Generate new, update both, deprecate old |
| Encryption keyrings | Quarterly (or if compromised) | Add new key to list, keep old for decryption |
| API keys (Stripe, Resend) | Quarterly (or if compromised) | Generate new, update, revoke old |
| `PickupCodePepper` | Never rotate (breaks existing codes) | N/A |

### Rotation Procedure

#### OAuth Client Secrets (Google, Microsoft, Apple)

1. **Generate new secret** in provider console
2. **Add new secret** to Encore (append to existing)
3. **Test** new secret works
4. **Wait** 24 hours for all tokens to use new secret
5. **Remove old secret** from provider
6. **Update** Encore secret (remove old)

#### Encryption Keyrings

1. **Generate new key**
2. **Add to keyring** (prepend: `<new-kid>:<new-key>,<old-kid>:<old-key>`)
3. **Update secret** in Encore
4. **Wait** for natural token refresh (varies by provider)
5. **Verify** all tokens use new key (check logs)
6. **Remove old key** from keyring

#### BetterAuthSecret

⚠️ **Warning**: Rotating this invalidates all active sessions.

1. **Announce maintenance window** to users
2. **Generate new secret**
3. **Update** Encore secret
4. **Users must re-login**

#### Stripe API Key

1. **Generate new key** in Stripe Dashboard
2. **Update** Encore secret
3. **Test** payments work
4. **Revoke old key** in Stripe Dashboard

---

## Emergency Procedures

### If a Secret is Compromised

1. **Immediate**: Rotate the secret (see Rotation Procedure)
2. **Assess impact**:
   - OAuth secrets: Check for unauthorized token grants
   - API keys: Check for unauthorized API calls
   - Encryption keys: Tokens encrypted with old key may be decryptable
3. **Notify** security team
4. **Audit** access logs for suspicious activity
5. **Document** incident and remediation

### If You Can't Access Encore Secrets

1. **Check** Encore login: `encore auth login`
2. **Verify** permissions in Encore Cloud dashboard
3. **Contact** Encore support if locked out
4. **Emergency contact**: ops-oncall@academorix.com

### If You Can't Access Cloudflare Secrets

1. **Check** Wrangler login: `npx wrangler login`
2. **Verify** Cloudflare dashboard access
3. **Check** API token permissions
4. **Alternative**: Set via Cloudflare dashboard (Workers → KV → Secrets)

---

## Secret Auditing

### Encore Secret Access Logs

```bash
# View audit log (in Encore Cloud dashboard)
# Dashboard → App → Settings → Audit Log
```

### Cloudflare Worker Secret Access

Secrets are only visible to Workers at runtime. Audited via Cloudflare audit log.

### GitHub Actions Secrets

View access logs in repository → Settings → Secrets → Audit log.

---

## Best Practices Summary

### DO

✅ Use secret management systems (Encore, Wrangler, GitHub)  
✅ Rotate secrets quarterly  
✅ Use least-privilege permissions  
✅ Audit secret access  
✅ Test secrets after setting  
✅ Document secret purposes  

### DON'T

❌ Commit secrets to files  
❌ Share secrets in chat/email  
❌ Use production secrets in dev/test  
❌ Log secret values  
❌ Store secrets in plain text  
❌ Skip secret rotation  

---

## Secret Status Tracking

Use this checklist to track which secrets have been set for production.

### Production Environment

**Identity**:
- [ ] `BetterAuthSecret`
- [ ] `GoogleClientSecret` (if using Google OAuth)
- [ ] `AppleClientSecret` (if using Apple Sign In)
- [ ] `MicrosoftClientSecret` (if using Microsoft OAuth)

**Commerce**:
- [ ] `StripeSecretKey` (live key: `sk_live_...`)
- [ ] `StripeWebhookSecret`
- [ ] `StripeConnectWebhookSecret`

**Notifications**:
- [ ] `ResendApiKey`
- [ ] `ExpoAccessToken` (optional)

**Safety**:
- [ ] `PickupCodePepper`

**Wearables** (if using Footbar):
- [ ] `FootbarClientSecret`
- [ ] `FootbarTokenEncryptionKey`
- [ ] `FootbarWebhookPathToken`

**Calendar Sync** (if using calendar integration):
- [ ] `GoogleCalendarClientSecret`
- [ ] `MicrosoftCalendarClientSecret`
- [ ] `CalendarTokenEncryptionKey`

**Cloudflare Workers**:
- [ ] `SANITY_API_TOKEN`
- [ ] `REVALIDATE_SECRET`

**CI/CD**:
- [ ] `CLOUDFLARE_API_TOKEN`
- [ ] `EXPO_TOKEN`
- [ ] `ENCORE_API_KEY`

### Staging Environment

Same checklist, but use test values (e.g., `sk_test_...` for Stripe).

---

**Document Controller**: ops@academorix.com  
**Last Updated**: 2026-09-30  
**Next Review**: Before first production deployment  
**Classification**: INTERNAL - OPS ONLY
