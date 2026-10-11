#!/usr/bin/env bash
# validate-production-env.sh — Validate production environment variables
# Run this in CI or before deployment to verify secrets are set

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

SUCCESS="${GREEN}✓${NC}"
FAIL="${RED}✗${NC}"
WARN="${YELLOW}⚠${NC}"

ENV="${1:-production}"

echo "========================================="
echo "Production Environment Validator"
echo "Environment: $ENV"
echo "========================================="
echo

# Track missing secrets
MISSING=0

# =============================================================================
# Backend Secrets (Encore)
# =============================================================================

echo "=== Backend Secrets ==="
echo

BACKEND_SECRETS=(
    "BetterAuthSecret"
    "PickupCodePepper"
    "CalendarTokenEncryptionKey"
    "FootbarTokenEncryptionKey"
    "FootbarWebhookPathToken"
    "ScanAwsAccessKeyId"
    "ScanAwsSecretAccessKey"
    "StripeSecretKey"
    "StripeWebhookSecret"
    "StripeConnectWebhookSecret"
    "StripeBillingWebhookSecret"
    "ResendApiKey"
    "ExpoAccessToken"
)

for SECRET in "${BACKEND_SECRETS[@]}"; do
    if printenv "$SECRET" &>/dev/null; then
        echo -e "${SUCCESS} $SECRET is set"
    else
        echo -e "${FAIL} $SECRET is NOT set"
        ((MISSING++))
    fi
done

# Optional OAuth secrets (check with warning)
OPTIONAL_OAUTH=(
    "GoogleClientSecret"
    "AppleClientSecret"
    "MicrosoftClientSecret"
    "GoogleCalendarClientSecret"
    "MicrosoftCalendarClientSecret"
    "FootbarClientSecret"
)

echo
echo "=== Optional Secrets (Launch blockers) ==="
echo

for SECRET in "${OPTIONAL_OAUTH[@]}"; do
    if printenv "$SECRET" &>/dev/null; then
        echo -e "${SUCCESS} $SECRET is set"
    else
        echo -e "${WARN} $SECRET is NOT set (required for launch)"
    fi
done

# =============================================================================
# Web Landing Secrets
# =============================================================================

echo
echo "=== Web Landing Secrets ==="
echo

WEB_SECRETS=(
    "SANITY_API_READ_TOKEN"
    "SANITY_REVALIDATE_SECRET"
)

for SECRET in "${WEB_SECRETS[@]}"; do
    if printenv "$SECRET" &>/dev/null; then
        echo -e "${SUCCESS} $SECRET is set"
    else
        echo -e "${FAIL} $SECRET is NOT set"
        ((MISSING++))
    fi
done

# =============================================================================
# CI Secrets
# =============================================================================

echo
echo "=== CI/CD Secrets ==="
echo

CI_SECRETS=(
    "CLOUDFLARE_API_TOKEN"
    "CLOUDFLARE_ACCOUNT_ID"
    "EXPO_TOKEN"
    "SANITY_DEPLOY_TOKEN"
)

for SECRET in "${CI_SECRETS[@]}"; do
    if printenv "$SECRET" &>/dev/null; then
        echo -e "${SUCCESS} $SECRET is set"
    else
        echo -e "${FAIL} $SECRET is NOT set"
        ((MISSING++))
    fi
done

# Optional CI secrets
OPTIONAL_CI=(
    "TURBO_TOKEN"
    "SANITY_AUTH_TOKEN"
)

for SECRET in "${OPTIONAL_CI[@]}"; do
    if printenv "$SECRET" &>/dev/null; then
        echo -e "${SUCCESS} $SECRET is set"
    else
        echo -e "${WARN} $SECRET is NOT set (optional)"
    fi
done

# =============================================================================
# GitHub Variables (Not Secrets)
# =============================================================================

echo
echo "=== GitHub Variables ==="
echo

GITHUB_VARS=(
    "INFISICAL_IDENTITY_ID"
    "INFISICAL_PROJECT_SLUG"
)

for VAR in "${GITHUB_VARS[@]}"; do
    if printenv "$VAR" &>/dev/null && [[ -n "${!VAR:-}" ]]; then
        echo -e "${SUCCESS} $VAR is set: ${!VAR:0:20}..."
    else
        echo -e "${FAIL} $VAR is NOT set"
        ((MISSING++))
    fi
done

# =============================================================================
# Validation
# =============================================================================

echo
echo "=== Secret Value Validation ==="
echo

# Check Stripe key format
if printenv "StripeSecretKey" &>/dev/null; then
    STRIPE_KEY=$(printenv StripeSecretKey)
    if [[ "$STRIPE_KEY" =~ ^sk_(live|test)_ ]]; then
        if [[ "$STRIPE_KEY" =~ ^sk_live_ ]]; then
            echo -e "${SUCCESS} Stripe is in LIVE mode"
        else
            echo -e "${WARN} Stripe is in TEST mode (switch to live for production)"
        fi
    else
        echo -e "${FAIL} Stripe key format invalid"
        ((MISSING++))
    fi
fi

# Check Resend key format
if printenv "ResendApiKey" &>/dev/null; then
    RESEND_KEY=$(printenv ResendApiKey)
    if [[ "$RESEND_KEY" =~ ^re_ ]]; then
        echo -e "${SUCCESS} Resend API key format valid"
    else
        echo -e "${FAIL} Resend API key format invalid"
        ((MISSING++))
    fi
fi

# =============================================================================
# Summary
# =============================================================================

echo
echo "========================================="
echo "Validation Summary"
echo "========================================="
echo

if [[ $MISSING -eq 0 ]]; then
    echo -e "${GREEN}All required secrets are set!${NC}"
    echo
    echo "Environment: $ENV"
    echo "Ready to deploy."
    exit 0
else
    echo -e "${RED}Missing $MISSING required secret(s).${NC}"
    echo
    echo "Set missing secrets in Infisical and re-run this script."
    echo
    echo "See SECRETS.md for instructions."
    exit 1
fi
