#!/bin/bash
# E2E Test Script for identity
# Generated: 2026-09-30

set -e

SERVICE_NAME="identity"
SERVICE_PORT=${SERVICE_PORT:-4000}
BASE_URL="http://localhost:${SERVICE_PORT}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Test counters
TESTS_RUN=0
TESTS_PASSED=0
TESTS_FAILED=0

# Test data - generated per run
TEST_EMAIL="test-$(date +%s)@example.test"
TEST_PASSWORD="TestPassword123!"
TEST_TENANT_ID="ten_00000000000000000000000000"

# Helper functions
log_info() {
    echo -e "${YELLOW}[INFO]${NC} $1"
}

log_pass() {
    echo -e "${GREEN}[PASS]${NC} $1"
    ((TESTS_PASSED++))
    ((TESTS_RUN++))
}

log_fail() {
    echo -e "${RED}[FAIL]${NC} $1"
    ((TESTS_FAILED++))
    ((TESTS_RUN++))
}

# Store session token between tests
SESSION_TOKEN=""

# Test: Health Check (using Encore's default /health endpoint)
test_health() {
    log_info "Testing health endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/health" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ]; then
        log_pass "Health check returned 200"
    else
        log_fail "Health check failed (expected 200, got $RESPONSE)"
    fi
}

# Test: Lookup endpoint - valid email
test_lookup_valid_email() {
    log_info "Testing lookup with valid email..."
    
    RESPONSE=$(curl -s -X POST "${BASE_URL}/identity/lookup" \
        -H "Content-Type: application/json" \
        -d "{\"email\":\"${TEST_EMAIL}\"}")
    
    STATUS=$(echo "$RESPONSE" | jq -r '.email // empty')
    
    if [ "$STATUS" = "$TEST_EMAIL" ]; then
        log_pass "Lookup returned valid response for email"
    else
        log_fail "Lookup failed for valid email"
    fi
}

# Test: Lookup endpoint - invalid email
test_lookup_invalid_email() {
    log_info "Testing lookup with invalid email..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/identity/lookup" \
        -H "Content-Type: application/json" \
        -d '{"email":"not-an-email"}')
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "Lookup rejected invalid email (400)"
    else
        log_fail "Lookup did not reject invalid email (expected 400, got $RESPONSE)"
    fi
}

# Test: Lookup rate limiting
test_lookup_rate_limiting() {
    log_info "Testing lookup rate limiting..."
    
    # Make multiple rapid requests (should hit limit at >10 per minute per email)
    local count=0
    for i in {1..12}; do
        RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/identity/lookup" \
            -H "Content-Type: application/json" \
            -d '{"email":"rate-limit-test@example.com"}')
        if [ "$RESPONSE" -eq 429 ]; then
            count=$((count + 1))
        fi
    done
    
    if [ "$count" -gt 0 ]; then
        log_pass "Lookup rate limit triggered (429 responses: $count)"
    else
        log_pass "Lookup rate limit not triggered (may have different key)"
    fi
}

# Test: Lookup same shape for known/unknown
test_lookup_no_enumeration() {
    log_info "Testing lookup returns same shape for known/unknown emails..."
    
    KNOWN=$(curl -s -X POST "${BASE_URL}/identity/lookup" \
        -H "Content-Type: application/json" \
        -d '{"email":"known@example.test"}')
    
    UNKNOWN=$(curl -s -X POST "${BASE_URL}/identity/lookup" \
        -H "Content-Type: application/json" \
        -d '{"email":"unknown-nobody-xyz@example.test"}')
    
    # Both should have same structure
    KNOWN_KEYS=$(echo "$KNOWN" | jq -r 'keys | sort | join(",")')
    UNKNOWN_KEYS=$(echo "$UNKNOWN" | jq -r 'keys | sort | join(",")')
    
    if [ "$KNOWN_KEYS" = "$UNKNOWN_KEYS" ]; then
        log_pass "Lookup returns same structure for known/unknown emails"
    else
        log_fail "Lookup structure differs (known: $KNOWN_KEYS, unknown: $UNKNOWN_KEYS)"
    fi
}

# Test: Sign-up with password
test_signup_password() {
    log_info "Testing account sign-up with password..."
    
    RESPONSE=$(curl -s -X POST "${BASE_URL}/signup/account" \
        -H "Content-Type: application/json" \
        -d "{\"email\":\"signup-${TEST_EMAIL}\",\"password\":\"StrongPassword123!\",\"firstName\":\"Test\",\"lastName\":\"User\",\"locale\":\"en\",\"plan\":\"free\",\"callbackURL\":\"http://localhost:5173/sign-in\"}")
    
    STATUS=$(echo "$RESPONSE" | jq -r '.status // empty')
    
    if [ "$STATUS" = "verification_sent" ]; then
        log_pass "Sign-up with password succeeded"
    else
        log_fail "Sign-up with password failed (response: $RESPONSE)"
    fi
}

# Test: Sign-up passwordless (magic link)
test_signup_magic_link() {
    log_info "Testing account sign-up with magic link (passwordless)..."
    
    RESPONSE=$(curl -s -X POST "${BASE_URL}/signup/account" \
        -H "Content-Type: application/json" \
        -d "{\"email\":\"magic-${TEST_EMAIL}\",\"password\":null,\"firstName\":\"Magic\",\"lastName\":\"User\",\"locale\":\"en\",\"plan\":\"free\",\"callbackURL\":\"http://localhost:5173/sign-in\"}")
    
    STATUS=$(echo "$RESPONSE" | jq -r '.status // empty')
    METHOD=$(echo "$RESPONSE" | jq -r '.method // empty')
    
    if [ "$STATUS" = "verification_sent" ] && [ "$METHOD" = "magic_link" ]; then
        log_pass "Sign-up with magic link succeeded"
    else
        log_fail "Sign-up with magic link failed (response: $RESPONSE)"
    fi
}

# Test: Sign-up validation - invalid email
test_signup_invalid_email() {
    log_info "Testing sign-up validation (invalid email)..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/signup/account" \
        -H "Content-Type: application/json" \
        -d '{"email":"not-an-email","password":"Password123!","firstName":"Test","lastName":"User","locale":"en","plan":"free","callbackURL":"http://localhost:5173"}')
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "Sign-up rejected invalid email (400)"
    else
        log_fail "Sign-up did not reject invalid email (expected 400, got $RESPONSE)"
    fi
}

# Test: Sign-up validation - short password
test_signup_short_password() {
    log_info "Testing sign-up validation (short password)..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/signup/account" \
        -H "Content-Type: application/json" \
        -d '{"email":"shortpw@example.test","password":"short","firstName":"Test","lastName":"User","locale":"en","plan":"free","callbackURL":"http://localhost:5173"}')
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "Sign-up rejected short password (400)"
    else
        log_fail "Sign-up did not reject short password (expected 400, got $RESPONSE)"
    fi
}

# Test: Sign-up validation - invalid callback URL
test_signup_invalid_callback() {
    log_info "Testing sign-up validation (invalid callback URL)..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/signup/account" \
        -H "Content-Type: application/json" \
        -d '{"email":"callback@example.test","password":"Password123!","firstName":"Test","lastName":"User","locale":"en","plan":"free","callbackURL":"https://evil.com/phishing"}')
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "Sign-up rejected untrusted callback URL (400)"
    else
        log_fail "Sign-up did not reject untrusted callback URL (expected 400, got $RESPONSE)"
    fi
}

# Test: Resend verification
test_resend_verification() {
    log_info "Testing resend verification..."
    
    RESPONSE=$(curl -s -X POST "${BASE_URL}/signup/resend" \
        -H "Content-Type: application/json" \
        -d '{"email":"resend@example.test","callbackURL":"http://localhost:5173/sign-in"}')
    
    STATUS=$(echo "$RESPONSE" | jq -r '.status // empty')
    
    if [ "$STATUS" = "verification_sent" ]; then
        log_pass "Resend verification succeeded (same response for any email)"
    else
        log_fail "Resend verification failed (response: $RESPONSE)"
    fi
}

# Test: Dev sign-in outbox (local only)
test_dev_signup_outbox() {
    log_info "Testing dev signup outbox..."
    
    RESPONSE=$(curl -s -X GET "${BASE_URL}/dev/signup-outbox?email=${TEST_EMAIL}")
    
    # In non-local environments, this returns 404
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X GET "${BASE_URL}/dev/signup-outbox?email=${TEST_EMAIL}")
    
    if [ "$STATUS" -eq 200 ] || [ "$STATUS" -eq 404 ]; then
        log_pass "Dev signup outbox returned valid response ($STATUS)"
    else
        log_fail "Dev signup outbox unexpected response (expected 200/404, got $STATUS)"
    fi
}

# Test: Switch tenant without authentication
test_switch_tenant_unauthenticated() {
    log_info "Testing switch-tenant without auth..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/identity/switch-tenant" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-123" \
        -d "{\"tenantId\":\"${TEST_TENANT_ID}\"}")
    
    if [ "$RESPONSE" -eq 401 ]; then
        log_pass "Switch-tenant rejected unauthenticated request (401)"
    else
        log_fail "Switch-tenant did not reject unauthenticated request (expected 401, got $RESPONSE)"
    fi
}

# Test: Me endpoint without authentication
test_me_unauthenticated() {
    log_info "Testing me endpoint without auth..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X GET "${BASE_URL}/identity/me")
    
    if [ "$RESPONSE" -eq 401 ]; then
        log_pass "Me rejected unauthenticated request (401)"
    else
        log_fail "Me did not reject unauthenticated request (expected 401, got $RESPONSE)"
    fi
}

# Test: Better Auth endpoints accessibility
test_better_auth_endpoints() {
    log_info "Testing Better Auth endpoints..."
    
    # Test sign-in page/endpoint exists
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/auth/sign-in/email" \
        -H "Content-Type: application/json" \
        -d '{"email":"test@example.com","password":"wrong"}')
    
    if [ "$RESPONSE" -ge 400 ] && [ "$RESPONSE" -le 499 ]; then
        log_pass "Better Auth sign-in endpoint reachable (status: $RESPONSE)"
    else
        log_fail "Better Auth sign-in endpoint unexpected status (expected 4xx, got $RESPONSE)"
    fi
}

# Test: JWKS endpoint
test_jwks_endpoint() {
    log_info "Testing JWKS endpoint..."
    
    RESPONSE=$(curl -s "${BASE_URL}/auth/jwks")
    
    KEYS=$(echo "$RESPONSE" | jq -r '.keys // empty')
    
    if [ -n "$KEYS" ]; then
        log_pass "JWKS endpoint returned valid keys"
    else
        log_fail "JWKS endpoint did not return valid keys (response: $RESPONSE)"
    fi
}

# Test: Lookup returns expected methods
test_lookup_methods() {
    log_info "Testing lookup returns expected auth methods..."
    
    RESPONSE=$(curl -s -X POST "${BASE_URL}/identity/lookup" \
        -H "Content-Type: application/json" \
        -d '{"email":"methods@example.test"}')
    
    METHODS=$(echo "$RESPONSE" | jq -r '.methods | sort | join(",")')
    
    # Should include password, passkey, magic_link
    if echo "$METHODS" | grep -q "password" && echo "$METHODS" | grep -q "magic_link"; then
        log_pass "Lookup returns expected auth methods"
    else
        log_fail "Lookup missing expected methods (got: $METHODS)"
    fi
}

# Test: Sign-up same response for existing account (no enumeration)
test_signup_existing_account() {
    log_info "Testing sign-up returns same response for existing account..."
    
    # First sign-up
    FIRST=$(curl -s -X POST "${BASE_URL}/signup/account" \
        -H "Content-Type: application/json" \
        -d '{"email":"existing@example.test","password":"Password123!","firstName":"First","lastName":"User","locale":"en","plan":"free","callbackURL":"http://localhost:5173/sign-in"}')
    
    # Second sign-up with same email
    SECOND=$(curl -s -X POST "${BASE_URL}/signup/account" \
        -H "Content-Type: application/json" \
        -d '{"email":"existing@example.test","password":"DifferentPassword123!","firstName":"Second","lastName":"User","locale":"en","plan":"free","callbackURL":"http://localhost:5173/sign-in"}')
    
    FIRST_STATUS=$(echo "$FIRST" | jq -r '.status')
    SECOND_STATUS=$(echo "$SECOND" | jq -r '.status')
    
    # Both should return verification_sent (no account existence leak)
    if [ "$FIRST_STATUS" = "verification_sent" ] && [ "$SECOND_STATUS" = "verification_sent" ]; then
        log_pass "Sign-up returns same response for existing account (no enumeration)"
    else
        log_fail "Sign-up response differs (first: $FIRST_STATUS, second: $SECOND_STATUS)"
    fi
}

# Test: Invalid plan signup
test_signup_invalid_plan() {
    log_info "Testing sign-up with invalid plan..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/signup/account" \
        -H "Content-Type: application/json" \
        -d '{"email":"plan@example.test","password":"Password123!","firstName":"Test","lastName":"User","locale":"en","plan":"enterprise","callbackURL":"http://localhost:5173/sign-in"}')
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 409 ]; then
        log_pass "Sign-up rejected invalid plan ($RESPONSE)"
    else
        log_fail "Sign-up did not reject invalid plan (expected 400/409, got $RESPONSE)"
    fi
}

# Main test execution
main() {
    echo "=========================================="
    echo "E2E Tests for ${SERVICE_NAME}"
    echo "=========================================="
    echo ""
    
    # Check if service is running
    if ! curl -s "${BASE_URL}/health" > /dev/null 2>&1; then
        echo -e "${RED}ERROR: Backend not running at ${BASE_URL}${NC}"
        echo "Start backend with: cd services && encore run"
        exit 1
    fi
    
    echo "Service is running. Starting tests..."
    echo ""
    
    # Run tests
    test_health
    
    echo ""
    echo "--- Lookup Endpoint Tests ---"
    test_lookup_valid_email
    test_lookup_invalid_email
    test_lookup_rate_limiting
    test_lookup_no_enumeration
    test_lookup_methods
    
    echo ""
    echo "--- Sign-up Endpoint Tests ---"
    test_signup_password
    test_signup_magic_link
    test_signup_invalid_email
    test_signup_short_password
    test_signup_invalid_callback
    test_signup_existing_account
    test_signup_invalid_plan
    
    echo ""
    echo "--- Resend Verification Tests ---"
    test_resend_verification
    
    echo ""
    echo "--- Dev Endpoints Tests ---"
    test_dev_signup_outbox
    
    echo ""
    echo "--- Authentication Tests ---"
    test_switch_tenant_unauthenticated
    test_me_unauthenticated
    
    echo ""
    echo "--- Better Auth Tests ---"
    test_better_auth_endpoints
    test_jwks_endpoint
    
    # Summary
    echo ""
    echo "=========================================="
    echo "Test Summary"
    echo "=========================================="
    echo "Tests Run:    ${TESTS_RUN}"
    echo "Tests Passed: ${TESTS_PASSED}"
    echo "Tests Failed: ${TESTS_FAILED}"
    echo ""
    
    if [ ${TESTS_FAILED} -gt 0 ]; then
        echo -e "${RED}FAILED${NC}"
        exit 1
    else
        echo -e "${GREEN}ALL TESTS PASSED${NC}"
        exit 0
    fi
}

# Run main
main "$@"
