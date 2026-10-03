# Required Secrets for Production

**All secrets must be set by a human. Never commit secret values to git.**

---

## 🔐 Backend Secrets (Encore Cloud)

Set via: `encore secret set [NAME] --type production`

### **Authentication**
| Secret Name | Description | How to Obtain |
|-------------|-------------|---------------|
| `BetterAuthSecret` | Session encryption key | Generate: `openssl rand -base64 32` |
| `GoogleClientSecret` | Google OAuth | Google Cloud Console → Credentials |
| `AppleClientSecret` | Apple OAuth | Apple Developer Portal → App IDs |
| `MicrosoftClientSecret` | Microsoft OAuth | Azure Portal → App Registrations |

### **Communication**
| Secret Name | Description | How to Obtain |
|-------------|-------------|---------------|
| `ResendApiKey` | Email delivery | Resend Dashboard → API Keys |

### **Payments**
| Secret Name | Description | How to Obtain |
|-------------|-------------|---------------|
| `StripeSecretKey` | Stripe API access | Stripe Dashboard → Developers → API Keys |
| `StripeWebhookSecret` | Webhook verification | Stripe Dashboard → Webhooks → Signing Secret |

### **Integrations**
| Secret Name | Description | How to Obtain |
|-------------|-------------|---------------|
| `FootbarClientSecret` | Wearable integration | Footbar Developer Portal |
| `AnthropicApiKey` | AI features (optional) | Anthropic Console → API Keys |

---

## 🌐 Frontend Secrets (Cloudflare Workers)

Set via: `wrangler secret put [NAME]`

### **Console App**
| Secret Name | Description | How to Obtain |
|-------------|-------------|---------------|
| `VITE_POSTHOG_KEY` | Analytics | PostHog Project Settings |
| `BETTER_AUTH_SECRET` | Session validation | Same as backend BetterAuthSecret |

### **Landing Site**
| Secret Name | Description | How to Obtain |
|-------------|-------------|---------------|
| `SANITY_API_READ_TOKEN` | Draft mode preview | Sanity Project → API → Tokens |
| `SANITY_REVALIDATE_SECRET` | Webhook signature | Generate: `openssl rand -base64 32` |

---

## 📱 Mobile Secrets (EAS)

Set via: `eas secret:set [NAME] [VALUE]`

### **Expo Configuration**
| Secret Name | Description | How to Obtain |
|-------------|-------------|---------------|
| `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Stripe payments | Stripe Dashboard → Publishable Key |
| `EXPO_PUBLIC_POSTHOG_KEY` | Analytics | PostHog Project Settings |

### **App Store Connect (iOS)**
| Item | Description | How to Obtain |
|------|-------------|---------------|
| App Store Connect API Key | Upload builds | App Store Connect → Users → Keys |
| Team ID | Apple Developer team | Apple Developer Portal |
| Bundle Identifier | App ID | Format: `app.academorix.mobile` |

### **Google Play (Android)**
| Item | Description | How to Obtain |
|------|-------------|---------------|
| Service Account JSON | Upload builds | Google Cloud Console → IAM → Service Accounts |
| Package Name | App ID | Format: `app.academorix.mobile` |

---

## 🎯 Priority Secrets (Start Here)

### **Critical for Launch** (Must have)
1. `BetterAuthSecret` - Required for login
2. `StripeSecretKey` - Required for payments
3. `ResendApiKey` - Required for emails
4. `SANITY_API_READ_TOKEN` - Required for landing

### **Important for Features** (Add before launch)
1. `GoogleClientSecret` - OAuth login
2. `StripeWebhookSecret` - Payment processing
3. `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` - Mobile payments

### **Optional/Can Add Later**
1. `AnthropicApiKey` - AI features (coming soon)
2. `FootbarClientSecret` - Wearable integration
3. `MicrosoftClientSecret` - Alternative OAuth

---

## 🔒 Secret Security Best Practices

### **DO:**
- ✅ Use password managers (1Password, LastPass)
- ✅ Rotate secrets quarterly
- ✅ Use different secrets per environment (dev/staging/prod)
- ✅ Limit access to need-to-know team members
- ✅ Enable audit logs in secret management systems

### **DON'T:**
- ❌ Commit secrets to git
- ❌ Share secrets in Slack/email
- ❌ Use same secret across environments
- ❌ Store in plaintext files
- ❌ Include in screenshots or screen recordings

---

## 📋 Secret Setup Order

### **Week Before Launch:**
```bash
# Day 1: Auth secrets
encore secret set BetterAuthSecret --type production

# Day 2: Payment secrets
encore secret set StripeSecretKey --type production
encore secret set StripeWebhookSecret --type production

# Day 3: Email secrets
encore secret set ResendApiKey --type production

# Day 4: OAuth secrets
encore secret set GoogleClientSecret --type production

# Day 5: Monitoring & Analytics
# PostHog keys (set in Cloudflare/EAS)

# Day 6: Final verification
encore secrets list --type production
```

---

## 🆘 Emergency Secret Rotation

If a secret is compromised:

1. **Immediately revoke** in provider dashboard
2. **Generate new secret**
3. **Update in Encore/Cloudflare/EAS**
4. **Redeploy affected services**
5. **Audit logs** for unauthorized access
6. **Document incident** in post-mortem

---

## 📞 Getting Help

If you need assistance setting up secrets:
- **Email**: ops@academorix.com
- **Slack**: #devops-private
- **Emergency**: Page on-call engineer

**Remember**: Never share actual secret values in any communication channel!
