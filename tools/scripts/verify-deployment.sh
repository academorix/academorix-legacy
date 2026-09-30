#!/usr/bin/env bash
# verify-deployment.sh — Verify production deployment configuration
# Run this before launching to production

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

SUCCESS="${GREEN}✓${NC}"
FAIL="${RED}✗${NC}"
WARN="${YELLOW}⚠${NC}"

echo "========================================="
echo "Academorix Deployment Verification"
echo "========================================="
echo

# Check if we're in the repo root
if [[ ! -f "package.json" || ! -d ".git" ]]; then
    echo -e "${FAIL} Not in repository root"
    exit 1
fi

echo -e "${SUCCESS} In repository root"

# Track issues
ISSUES=0

# =============================================================================
# 1. Secrets Management
# =============================================================================

echo
echo "=== Secrets Management ==="
echo

# Check .gitignore excludes .env files
if grep -q "^\.env$" .gitignore && grep -q "^\.env\.\*$" .gitignore; then
    echo -e "${SUCCESS} .gitignore excludes .env files"
else
    echo -e "${FAIL} .gitignore missing .env exclusions"
    ((ISSUES++))
fi

# Check for .env files (should not exist in production)
if [[ -f ".env" ]]; then
    echo -e "${WARN} .env file exists (local dev only, do not commit)"
else
    echo -e "${SUCCESS} No .env file in repository"
fi

# Check .env.example exists
if [[ -f ".env.example" ]]; then
    echo -e "${SUCCESS} .env.example template exists"
else
    echo -e "${FAIL} Missing .env.example"
    ((ISSUES++))
fi

# Check .infisical.json exists
if [[ -f ".infisical.json" ]]; then
    echo -e "${SUCCESS} .infisical.json configured"
else
    echo -e "${WARN} .infisical.json not found (required for CI secrets)"
    echo "  Create at: https://eu.infisical.com"
    ((ISSUES++))
fi

# =============================================================================
# 2. Backend Configuration
# =============================================================================

echo
echo "=== Backend (Encore) ==="
echo

# Check encore.app exists
if [[ -f "services/encore.app" ]]; then
    echo -e "${SUCCESS} services/encore.app configured"
    
    # Check app ID
    if grep -q '"id":' services/encore.app; then
        echo -e "${SUCCESS} Encore app ID set"
    else
        echo -e "${FAIL} Encore app ID missing"
        ((ISSUES++))
    fi
    
    # Check CORS origins (should include production domains)
    if grep -q "academorix.com" services/encore.app; then
        echo -e "${SUCCESS} Production CORS origins configured"
    else
        echo -e "${WARN} Production CORS origins not found in encore.app"
        ((ISSUES++))
    fi
else
    echo -e "${FAIL} services/encore.app missing"
    ((ISSUES++))
fi

# Check Encore CLI
if command -v encore &> /dev/null; then
    echo -e "${SUCCESS} Encore CLI installed: $(encore version 2>&1 | head -1 || echo 'version unknown')"
else
    echo -e "${WARN} Encore CLI not installed (needed only for deployment)"
fi

# =============================================================================
# 3. Frontend Configuration
# =============================================================================

echo
echo "=== Frontend (Cloudflare Workers) ==="
echo

# Check wrangler.jsonc files
for APP in web console; do
    if [[ -f "apps/$APP/wrangler.jsonc" ]]; then
        echo -e "${SUCCESS} apps/$APP/wrangler.jsonc exists"
        
        # Check no secrets in wrangler configs
        if grep -qE "(token|key|password|secret).*=.*['\"]" "apps/$APP/wrangler.jsonc" 2>/dev/null; then
            echo -e "${FAIL} Potential secret in apps/$APP/wrangler.jsonc"
            ((ISSUES++))
        else
            echo -e "${SUCCESS} No hardcoded secrets in apps/$APP/wrangler.jsonc"
        fi
    else
        echo -e "${FAIL} apps/$APP/wrangler.jsonc missing"
        ((ISSUES++))
    fi
done

# Check Wrangler CLI
if command -v wrangler &> /dev/null; then
    echo -e "${SUCCESS} Wrangler CLI installed: $(wrangler --version)"
else
    echo -e "${WARN} Wrangler CLI not installed (needed for manual deployment)"
fi

# =============================================================================
# 4. Mobile Configuration
# =============================================================================

echo
echo "=== Mobile (EAS) ==="
echo

# Check eas.json
if [[ -f "apps/mobile/eas.json" ]]; then
    echo -e "${SUCCESS} apps/mobile/eas.json exists"
    
    # Check production profile
    if grep -q '"production"' apps/mobile/eas.json; then
        echo -e "${SUCCESS} Production build profile configured"
    else
        echo -e "${FAIL} Production build profile missing"
        ((ISSUES++))
    fi
    
    # Check no hardcoded secrets
    if grep -qE "(token|key|password|secret).*=.*['\"]" "apps/mobile/eas.json" 2>/dev/null; then
        echo -e "${FAIL} Potential secret in eas.json"
        ((ISSUES++))
    else
        echo -e "${SUCCESS} No hardcoded secrets in eas.json"
    fi
else
    echo -e "${FAIL} apps/mobile/eas.json missing"
    ((ISSUES++))
fi

# Check EAS CLI
if command -v eas &> /dev/null; then
    echo -e "${SUCCESS} EAS CLI installed: $(eas --version)"
else
    echo -e "${WARN} EAS CLI not installed (needed for mobile deployment)"
fi

# =============================================================================
# 5. CI/CD Configuration
# =============================================================================

echo
echo "=== CI/CD (GitHub Actions) ==="
echo

# Check workflow files
WORKFLOWS=("verify.yml" "release.yml" "preview.yml")
for WORKFLOW in "${WORKFLOWS[@]}"; do
    if [[ -f ".github/workflows/$WORKFLOW" ]]; then
        echo -e "${SUCCESS} .github/workflows/$WORKFLOW exists"
        
        # Check for hardcoded secrets
        if grep -qE "(sk_|pk_|whsec_|re_|token|key).*=.*['\"]" ".github/workflows/$WORKFLOW" 2>/dev/null; then
            echo -e "${FAIL} Potential hardcoded secret in $WORKFLOW"
            ((ISSUES++))
        else
            echo -e "${SUCCESS} No hardcoded secrets in $WORKFLOW"
        fi
        
        # Check uses vault-secrets action
        if grep -q "vault-secrets" ".github/workflows/$WORKFLOW"; then
            echo -e "${SUCCESS} Uses vault-secrets action"
        else
            echo -e "${WARN} $WORKFLOW doesn't use vault-secrets (manual secrets?)"
        fi
    else
        echo -e "${FAIL} .github/workflows/$WORKFLOW missing"
        ((ISSUES++))
    fi
done

# Check composite actions
if [[ -f ".github/actions/vault-secrets/action.yml" ]]; then
    echo -e "${SUCCESS} vault-secrets composite action exists"
else
    echo -e "${FAIL} vault-secrets action missing"
    ((ISSUES++))
fi

if [[ -f ".github/actions/setup/action.yml" ]]; then
    echo -e "${SUCCESS} setup composite action exists"
else
    echo -e "${FAIL} setup action missing"
    ((ISSUES++))
fi

# =============================================================================
# 6. Documentation
# =============================================================================

echo
echo "=== Documentation ==="
echo

DOCS=("DEPLOYMENT.md" "SECRETS.md" "LAUNCH-CHECKLIST.md" "README.md")
for DOC in "${DOCS[@]}"; do
    if [[ -f "$DOC" ]]; then
        echo -e "${SUCCESS} $DOC exists"
    else
        echo -e "${WARN} $DOC missing"
    fi
done

# =============================================================================
# 7. Environment Files
# =============================================================================

echo
echo "=== Environment Templates ==="
echo

for APP in web console mobile; do
    if [[ -f "apps/$APP/.env.example" ]]; then
        echo -e "${SUCCESS} apps/$APP/.env.example exists"
    else
        echo -e "${WARN} apps/$APP/.env.example missing"
    fi
done

# =============================================================================
# 8. Git Repository
# =============================================================================

echo
echo "=== Git Repository ==="
echo

# Check for uncommitted changes
if git diff-index --quiet HEAD --; then
    echo -e "${SUCCESS} Working directory clean"
else
    echo -e "${WARN} Uncommitted changes (commit before deploying)"
fi

# Check for .env in git tracking
if git ls-files | grep -q "\.env$"; then
    echo -e "${FAIL} .env file is tracked by Git! Remove immediately!"
    ((ISSUES++))
else
    echo -e "${SUCCESS} No .env files tracked by Git"
fi

# Check branch
BRANCH=$(git branch --show-current)
echo -e "Current branch: ${BRANCH}"

if [[ "$BRANCH" == "main" ]]; then
    echo -e "${SUCCESS} On main branch"
elif [[ "$BRANCH" == "" ]]; then
    echo -e "${WARN} Detached HEAD state"
else
    echo -e "${WARN} Not on main branch (deploy from main)"
fi

# =============================================================================
# Summary
# =============================================================================

echo
echo "========================================="
echo "Verification Summary"
echo "========================================="
echo

if [[ $ISSUES -eq 0 ]]; then
    echo -e "${GREEN}All checks passed!${NC}"
    echo
    echo "Next steps:"
    echo "  1. Set secrets in Infisical (see SECRETS.md)"
    echo "  2. Configure GitHub variables (INFISICAL_IDENTITY_ID, INFISICAL_PROJECT_SLUG)"
    echo "  3. Follow LAUNCH-CHECKLIST.md"
    exit 0
else
    echo -e "${RED}Found $ISSUES issue(s) that need to be fixed.${NC}"
    echo
    echo "Fix the issues above before deploying to production."
    exit 1
fi
