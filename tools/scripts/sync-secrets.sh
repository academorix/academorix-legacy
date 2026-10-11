#!/usr/bin/env bash
# sync-secrets.sh — Sync secrets from Infisical to all deployment platforms
# Usage: ./sync-secrets.sh <environment>
# Example: ./sync-secrets.sh production

set -euo pipefail

if [[ $# -eq 0 ]]; then
    echo "Usage: $0 <environment>"
    echo "  environment: development | staging | production"
    exit 1
fi

ENV="$1"

# Validate environment
if [[ ! "$ENV" =~ ^(development|staging|production)$ ]]; then
    echo "Error: Invalid environment. Must be: development, staging, or production"
    exit 1
fi

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo "========================================="
echo "Sync Secrets from Infisical"
echo "Environment: $ENV"
echo "========================================="
echo

# Check for Infisical CLI
if ! command -v infisical &> /dev/null; then
    echo -e "${RED}Error: Infisical CLI not installed${NC}"
    echo "Install: brew install infisical"
    exit 1
fi

# Check for Encore CLI (for backend sync)
check_encore() {
    if ! command -v encore &> /dev/null; then
        echo -e "${YELLOW}Warning: Encore CLI not installed. Skipping backend sync.${NC}"
        echo "Install: brew install encoredev/tap/encore"
        return 1
    fi
    return 0
}

# Check for Wrangler CLI (for worker sync)
check_wrangler() {
    if ! command -v wrangler &> /dev/null; then
        echo -e "${YELLOW}Warning: Wrangler CLI not installed. Skipping worker sync.${NC}"
        echo "Install: pnpm add -g wrangler"
        return 1
    fi
    return 0
}

# Sync backend secrets to Encore
sync_backend() {
    echo -e "${BLUE}=== Syncing Backend Secrets (Encore) ===${NC}"
    echo
    
    if ! check_encore; then
        return
    fi
    
    cd services
    
    # Define backend secrets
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
        "GoogleClientSecret"
        "AppleClientSecret"
        "MicrosoftClientSecret"
        "GoogleCalendarClientSecret"
        "MicrosoftCalendarClientSecret"
        "FootbarClientSecret"
    )
    
    # Map Infisical environment to Encore environment type
    ENCORE_ENV_TYPE="$ENV"
    if [[ "$ENV" == "development" ]]; then
        ENCORE_ENV_TYPE="development"
    elif [[ "$ENV" == "staging" ]]; then
        ENCORE_ENV_TYPE="development"  # Encore uses 'development' for staging
    else
        ENCORE_ENV_TYPE="production"
    fi
    
    echo "Syncing to Encore environment: $ENCORE_ENV_TYPE"
    echo
    
    for SECRET in "${BACKEND_SECRETS[@]}"; do
        echo -n "  $SECRET: "
        
        # Get secret from Infisical
        VALUE=$(infisical secrets get "$SECRET" \
            --envSlug="$ENV" \
            --folderPath=/services/backend \
            --format=json 2>/dev/null | jq -r ".value // empty")
        
        if [[ -n "$VALUE" ]]; then
            # Set in Encore
            echo "$VALUE" | encore secret set --type="$ENCORE_ENV_TYPE" "$SECRET" 2>/dev/null
            echo -e "${GREEN}✓ synced${NC}"
        else
            echo -e "${YELLOW}⚠ not set in Infisical${NC}"
        fi
    done
    
    cd - > /dev/null
    echo
}

# Sync web landing secrets to Cloudflare Workers
sync_web() {
    echo -e "${BLUE}=== Syncing Web Landing Secrets (Workers) ===${NC}"
    echo
    
    if ! check_wrangler; then
        return
    fi
    
    cd apps/web
    
    WEB_SECRETS=(
        "SANITY_API_READ_TOKEN"
        "SANITY_REVALIDATE_SECRET"
    )
    
    for SECRET in "${WEB_SECRETS[@]}"; do
        echo -n "  $SECRET: "
        
        # Get secret from Infisical
        VALUE=$(infisical secrets get "$SECRET" \
            --envSlug="$ENV" \
            --folderPath=/apps/web \
            --format=json 2>/dev/null | jq -r ".value // empty")
        
        if [[ -n "$VALUE" ]]; then
            # Set in Wrangler
            echo "$VALUE" | wrangler secret put "$SECRET" 2>/dev/null
            echo -e "${GREEN}✓ synced${NC}"
        else
            echo -e "${YELLOW}⚠ not set in Infisical${NC}"
        fi
    done
    
    cd - > /dev/null
    echo
}

# Summary
sync_summary() {
    echo -e "${BLUE}=== Sync Summary ===${NC}"
    echo
    echo "Environment: $ENV"
    echo
    echo "Next steps:"
    
    if [[ "$ENV" == "production" ]]; then
        echo "  1. Verify secrets: encore secret list --type production"
        echo "  2. Redeploy backend: cd services && encore deploy --env production"
        echo "  3. Redeploy web: cd apps/web && wrangler deploy"
        echo "  4. Test health endpoints"
    else
        echo "  1. Verify secrets: encore secret list --type $ENCORE_ENV_TYPE"
        echo "  2. Test locally: encore run"
    fi
    echo
}

# Check if logged in to Infisical
echo -n "Checking Infisical authentication... "
if ! infisical user me &>/dev/null; then
    echo -e "${RED}Not logged in${NC}"
    echo "Run: infisical login"
    exit 1
fi
echo -e "${GREEN}✓ authenticated${NC}"
echo

# Check Infisical project
if [[ ! -f ".infisical.json" ]]; then
    echo -e "${RED}Error: .infisical.json not found${NC}"
    echo "Run: infisical init"
    exit 1
fi

# Sync secrets
sync_backend
sync_web
sync_summary

echo -e "${GREEN}Secret sync complete!${NC}"
