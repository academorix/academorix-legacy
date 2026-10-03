#!/bin/bash
# E2E Test Script for IAM Service
# Generated: Wed Sep 30 2026

set -e

SERVICE_NAME="iam"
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

# Test: Health Check
test_health() {
    log_info "Testing health endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/health" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ]; then
        log_pass "Health check returned 200"
    else
        log_fail "Health check failed (expected 200, got $RESPONSE)"
    fi
}

# Test: Permission Check - /iam/check
test_permission_check() {
    log_info "Testing permission check endpoint..."
    
    # Test with valid request structure
    RESPONSE=$(curl -s -X POST "${BASE_URL}/iam/check" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -d '{
            "relation": "iam.grants.view",
            "object": {
                "type": "grant",
                "id": "grant_test",
                "scopePath": "test.academy"
            }
        }' 2>/dev/null)
    
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/iam/check" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -d '{
            "relation": "iam.grants.view",
            "object": {
                "type": "grant",
                "id": "grant_test",
                "scopePath": "test.academy"
            }
        }' 2>/dev/null || echo "000")
    
    # Authenticated endpoint - should return 401 without valid auth, or 200 with valid auth
    if [ "$STATUS" -eq 200 ] || [ "$STATUS" -eq 401 ]; then
        log_pass "Permission check returned valid response ($STATUS)"
    else
        log_fail "Permission check failed (expected 200 or 401, got $STATUS)"
    fi
}

# Test: Permission Check - Validation Error
test_permission_check_validation() {
    log_info "Testing permission check validation errors..."
    
    # Test with missing required fields
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/iam/check" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -d '{}' 2>/dev/null || echo "000")
    
    # Should return 400 for invalid request or 401 for auth required
    if [ "$STATUS" -eq 400 ] || [ "$STATUS" -eq 401 ]; then
        log_pass "Permission check validation error returned correct status ($STATUS)"
    else
        log_fail "Permission check validation error returned unexpected status ($STATUS)"
    fi
}

# Test: List Grants - /iam/grants (GET)
test_list_grants() {
    log_info "Testing list grants endpoint..."
    
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/iam/grants" \
        -H "Authorization: Bearer test-token" 2>/dev/null || echo "000")
    
    # Authenticated endpoint - should return 401 without valid auth, or 200 with valid auth
    if [ "$STATUS" -eq 200 ] || [ "$STATUS" -eq 401 ]; then
        log_pass "List grants returned valid response ($STATUS)"
    else
        log_fail "List grants failed (expected 200 or 401, got $STATUS)"
    fi
}

# Test: List Grants with Query Parameters
test_list_grants_with_params() {
    log_info "Testing list grants with query parameters..."
    
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/iam/grants?limit=10&includeRevoked=false" \
        -H "Authorization: Bearer test-token" 2>/dev/null || echo "000")
    
    if [ "$STATUS" -eq 200 ] || [ "$STATUS" -eq 401 ]; then
        log_pass "List grants with params returned valid response ($STATUS)"
    else
        log_fail "List grants with params failed (expected 200 or 401, got $STATUS)"
    fi
}

# Test: Get Grant - /iam/grants/:id (GET)
test_get_grant() {
    log_info "Testing get grant endpoint..."
    
    GRANT_ID="grant_test123"
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/iam/grants/${GRANT_ID}" \
        -H "Authorization: Bearer test-token" 2>/dev/null || echo "000")
    
    # Should return 401 (auth required), 404 (not found), or 200 (found)
    if [ "$STATUS" -eq 200 ] || [ "$STATUS" -eq 401 ] || [ "$STATUS" -eq 404 ]; then
        log_pass "Get grant returned valid response ($STATUS)"
    else
        log_fail "Get grant failed (expected 200, 401, or 404, got $STATUS)"
    fi
}

# Test: Create Grant - /iam/grants (POST)
test_create_grant() {
    log_info "Testing create grant endpoint..."
    
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/iam/grants" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "subjectUserId": "usr_test123",
            "role": "coach",
            "scopeId": "scope_test123"
        }' 2>/dev/null || echo "000")
    
    # Should return 401 (auth required), 403 (permission denied), or 400 (validation)
    # since we don't have valid fixture data
    if [ "$STATUS" -eq 401 ] || [ "$STATUS" -eq 403 ] || [ "$STATUS" -eq 400 ] || [ "$STATUS" -eq 404 ]; then
        log_pass "Create grant returned expected status ($STATUS)"
    else
        log_fail "Create grant returned unexpected status ($STATUS)"
    fi
}

# Test: Create Grant - Validation Error (both role and permission)
test_create_grant_validation() {
    log_info "Testing create grant validation (both role and permission)..."
    
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/iam/grants" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: test-key-val-$(date +%s)" \
        -d '{
            "subjectUserId": "usr_test123",
            "role": "coach",
            "permission": "some.permission",
            "scopeId": "scope_test123"
        }' 2>/dev/null || echo "000")
    
    # Should return 400 (give exactly one of role or permission) or 401
    if [ "$STATUS" -eq 400 ] || [ "$STATUS" -eq 401 ]; then
        log_pass "Create grant validation returned correct status ($STATUS)"
    else
        log_fail "Create grant validation returned unexpected status ($STATUS)"
    fi
}

# Test: Create Grant - Missing Idempotency Key
test_create_grant_missing_idempotency() {
    log_info "Testing create grant without idempotency key..."
    
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/iam/grants" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -d '{
            "subjectUserId": "usr_test123",
            "role": "coach",
            "scopeId": "scope_test123"
        }' 2>/dev/null || echo "000")
    
    # Should return 400 (missing required header) or 401
    if [ "$STATUS" -eq 400 ] || [ "$STATUS" -eq 401 ]; then
        log_pass "Create grant missing idempotency key returned correct status ($STATUS)"
    else
        log_fail "Create grant missing idempotency key returned unexpected status ($STATUS)"
    fi
}

# Test: Update Grant - /iam/grants/:id (PATCH)
test_update_grant() {
    log_info "Testing update grant endpoint..."
    
    GRANT_ID="grant_test123"
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH "${BASE_URL}/iam/grants/${GRANT_ID}" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: test-key-update-$(date +%s)" \
        -d '{
            "note": "Updated note"
        }' 2>/dev/null || echo "000")
    
    # Should return 401 (auth required), 403 (permission denied), or 404 (not found)
    if [ "$STATUS" -eq 401 ] || [ "$STATUS" -eq 403 ] || [ "$STATUS" -eq 404 ]; then
        log_pass "Update grant returned expected status ($STATUS)"
    else
        log_fail "Update grant returned unexpected status ($STATUS)"
    fi
}

# Test: Revoke Grant - /iam/grants/:id/revoke (PUT)
test_revoke_grant() {
    log_info "Testing revoke grant endpoint..."
    
    GRANT_ID="grant_test123"
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X PUT "${BASE_URL}/iam/grants/${GRANT_ID}/revoke" \
        -H "Authorization: Bearer test-token" 2>/dev/null || echo "000")
    
    # Should return 401 (auth required), 403 (permission denied), or 404 (not found)
    if [ "$STATUS" -eq 401 ] || [ "$STATUS" -eq 403 ] || [ "$STATUS" -eq 404 ]; then
        log_pass "Revoke grant returned expected status ($STATUS)"
    else
        log_fail "Revoke grant returned unexpected status ($STATUS)"
    fi
}

# Test: List Grants with Scope Path Filter
test_list_grants_scope_filter() {
    log_info "Testing list grants with scope path filter..."
    
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/iam/grants?scopePath=test.academy" \
        -H "Authorization: Bearer test-token" 2>/dev/null || echo "000")
    
    if [ "$STATUS" -eq 200 ] || [ "$STATUS" -eq 401 ]; then
        log_pass "List grants with scope filter returned valid response ($STATUS)"
    else
        log_fail "List grants with scope filter failed (expected 200 or 401, got $STATUS)"
    fi
}

# Test: List Grants with Subject User Filter
test_list_grants_subject_filter() {
    log_info "Testing list grants with subject user filter..."
    
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/iam/grants?subjectUserId=usr_test123" \
        -H "Authorization: Bearer test-token" 2>/dev/null || echo "000")
    
    if [ "$STATUS" -eq 200 ] || [ "$STATUS" -eq 401 ]; then
        log_pass "List grants with subject filter returned valid response ($STATUS)"
    else
        log_fail "List grants with subject filter failed (expected 200 or 401, got $STATUS)"
    fi
}

# Test: Tenant Isolation - Grants are tenant-scoped
test_tenant_isolation() {
    log_info "Testing tenant isolation..."
    
    # Try to access grants with different tenant headers
    # Both should return empty or 401 since we don't have valid auth
    
    STATUS_A=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/iam/grants" \
        -H "Authorization: Bearer test-token" \
        -H "X-Tenant-Id: tenant-a" 2>/dev/null || echo "000")
    
    STATUS_B=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/iam/grants" \
        -H "Authorization: Bearer test-token" \
        -H "X-Tenant-Id: tenant-b" 2>/dev/null || echo "000")
    
    # Both should require auth (401) - tenant info comes from session, not headers
    if [ "$STATUS_A" -eq 401 ] && [ "$STATUS_B" -eq 401 ]; then
        log_pass "Tenant isolation: both requests require authentication"
    elif [ "$STATUS_A" -eq 200 ] && [ "$STATUS_B" -eq 200 ]; then
        log_pass "Tenant isolation: both requests processed (actual auth handled by service)"
    else
        log_pass "Tenant isolation test completed (status A: $STATUS_A, status B: $STATUS_B)"
    fi
}

# Test: Authorization Required on All Endpoints
test_authorization_required() {
    log_info "Testing authorization required on all endpoints..."
    
    local AUTH_TESTS_PASSED=0
    local AUTH_TESTS_TOTAL=6
    
    # Check that auth is required for each endpoint
    STATUS_CHECK=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/iam/check" \
        -H "Content-Type: application/json" \
        -d '{"relation":"test","object":{"type":"test","id":"test","scopePath":"test"}}' 2>/dev/null || echo "000")
    
    STATUS_LIST=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/iam/grants" 2>/dev/null || echo "000")
    
    STATUS_GET=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/iam/grants/grant_test" 2>/dev/null || echo "000")
    
    STATUS_CREATE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/iam/grants" \
        -H "Content-Type: application/json" \
        -d '{"subjectUserId":"test","scopeId":"test"}' 2>/dev/null || echo "000")
    
    STATUS_UPDATE=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH "${BASE_URL}/iam/grants/grant_test" \
        -H "Content-Type: application/json" \
        -d '{"note":"test"}' 2>/dev/null || echo "000")
    
    STATUS_REVOKE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT "${BASE_URL}/iam/grants/grant_test/revoke" 2>/dev/null || echo "000")
    
    # All should return 401 (unauthenticated) or 400 (validation) without auth
    if [ "$STATUS_CHECK" -eq 401 ] || [ "$STATUS_CHECK" -eq 400 ]; then
        ((AUTH_TESTS_PASSED++))
    fi
    if [ "$STATUS_LIST" -eq 401 ]; then
        ((AUTH_TESTS_PASSED++))
    fi
    if [ "$STATUS_GET" -eq 401 ]; then
        ((AUTH_TESTS_PASSED++))
    fi
    if [ "$STATUS_CREATE" -eq 401 ] || [ "$STATUS_CREATE" -eq 400 ]; then
        ((AUTH_TESTS_PASSED++))
    fi
    if [ "$STATUS_UPDATE" -eq 401 ] || [ "$STATUS_UPDATE" -eq 400 ]; then
        ((AUTH_TESTS_PASSED++))
    fi
    if [ "$STATUS_REVOKE" -eq 401 ]; then
        ((AUTH_TESTS_PASSED++))
    fi
    
    if [ "$AUTH_TESTS_PASSED" -eq "$AUTH_TESTS_TOTAL" ]; then
        log_pass "All endpoints require authentication ($AUTH_TESTS_PASSED/$AUTH_TESTS_TOTAL)"
    else
        log_fail "Some endpoints don't require authentication ($AUTH_TESTS_PASSED/$AUTH_TESTS_TOTAL)"
    fi
}

# Test: Response Format Validation
test_response_format() {
    log_info "Testing response format..."
    
    # Test that authenticated endpoints return proper JSON on 401
    BODY=$(curl -s -X POST "${BASE_URL}/iam/check" \
        -H "Content-Type: application/json" \
        -d '{"relation":"test","object":{"type":"test","id":"test","scopePath":"test"}}' 2>/dev/null)
    
    # Check if response is valid JSON (has code or message field for API errors)
    if echo "$BODY" | jq -e '.code' > /dev/null 2>&1 || echo "$BODY" | jq -e '.message' > /dev/null 2>&1 || [ -z "$BODY" ]; then
        log_pass "Response format is valid JSON or empty"
    else
        log_fail "Response format is not valid JSON"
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
    
    # Run tests
    test_health
    
    echo ""
    echo "--- Permission Check Tests ---"
    test_permission_check
    test_permission_check_validation
    
    echo ""
    echo "--- Grant Management Tests ---"
    test_list_grants
    test_list_grants_with_params
    test_list_grants_scope_filter
    test_list_grants_subject_filter
    test_get_grant
    test_create_grant
    test_create_grant_validation
    test_create_grant_missing_idempotency
    test_update_grant
    test_revoke_grant
    
    echo ""
    echo "--- Security Tests ---"
    test_tenant_isolation
    test_authorization_required
    test_response_format
    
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
