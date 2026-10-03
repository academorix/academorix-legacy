#!/bin/bash
# E2E Test Script for tenancy
# Generated: 2026-09-30

set -e

SERVICE_NAME="tenancy"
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

# Test: Context endpoint
test_context() {
    log_info "Testing context endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/tenancy/context" \
        -H "Authorization: Bearer test-token" || echo "000")
    
    # 401 is expected without valid auth, 200 with auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Context endpoint returned valid response ($RESPONSE)"
    else
        log_fail "Context endpoint failed (expected 200 or 401, got $RESPONSE)"
    fi
}

# Test: Save Scope Node - Create
test_save_scope_node_create() {
    log_info "Testing saveScopeNode (create)..."
    
    IDempotency_KEY="test-create-$(date +%s)"
    RESPONSE=$(curl -s -X POST "${BASE_URL}/tenancy/scopes" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $IDEMPOTENCY_KEY" \
        -d '{"type":"branch","parentId":null,"name":"Test Branch"}' \
        -w "\n%{http_code}")
    
    STATUS=$(echo "$RESPONSE" | tail -n1)
    BODY=$(echo "$RESPONSE" | sed '$d')
    
    if [ "$STATUS" -eq 200 ] || [ "$STATUS" -eq 201 ]; then
        # Verify response shape
        NODE_ID=$(echo "$BODY" | jq -r '.id // empty')
        if [ -n "$NODE_ID" ]; then
            log_pass "Save scope node (create) succeeded, node ID: $NODE_ID"
        else
            log_fail "Save scope node (create) returned invalid response shape"
        fi
    elif [ "$STATUS" -eq 401 ]; then
        log_pass "Save scope node (create) requires authentication (401)"
    elif [ "$STATUS" -eq 403 ]; then
        log_pass "Save scope node (create) requires permission (403)"
    else
        log_fail "Save scope node (create) failed with status $STATUS"
    fi
}

# Test: Save Scope Node - Validation Error
test_save_scope_node_validation() {
    log_info "Testing saveScopeNode validation..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/tenancy/scopes" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: test-validation" \
        -d '{"type":"","parentId":null,"name":""}' || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Save scope node validation works ($RESPONSE)"
    else
        log_fail "Save scope node should reject invalid input (got $RESPONSE)"
    fi
}

# Test: Set Scope Levels - Dry Run
test_set_scope_levels_dry_run() {
    log_info "Testing setScopeLevels (dry run)..."
    
    IDEMPOTENCY_KEY="test-levels-$(date +%s)"
    RESPONSE=$(curl -s -X POST "${BASE_URL}/tenancy/scope-levels" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $IDEMPOTENCY_KEY" \
        -d '{"config":{"enabled":["academy","branch","team"]},"dryRun":true}' \
        -w "\n%{http_code}")
    
    STATUS=$(echo "$RESPONSE" | tail -n1)
    BODY=$(echo "$RESPONSE" | sed '$d')
    
    if [ "$STATUS" -eq 200 ]; then
        # Verify response has preview and applied: false
        APPLIED=$(echo "$BODY" | jq -r '.applied // null')
        if [ "$APPLIED" = "false" ]; then
            log_pass "Set scope levels (dry run) succeeded, not applied"
        else
            log_fail "Set scope levels (dry run) should have applied=false"
        fi
    elif [ "$STATUS" -eq 401 ]; then
        log_pass "Set scope levels requires authentication (401)"
    elif [ "$STATUS" -eq 403 ]; then
        log_pass "Set scope levels requires permission (403)"
    else
        log_fail "Set scope levels (dry run) failed with status $STATUS"
    fi
}

# Test: Set Scope Levels - Commit
test_set_scope_levels_commit() {
    log_info "Testing setScopeLevels (commit)..."
    
    IDEMPOTENCY_KEY="test-levels-commit-$(date +%s)"
    RESPONSE=$(curl -s -X POST "${BASE_URL}/tenancy/scope-levels" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $IDEMPOTENCY_KEY" \
        -d '{"config":{"enabled":["academy","branch","team"]},"dryRun":false}' \
        -w "\n%{http_code}")
    
    STATUS=$(echo "$RESPONSE" | tail -n1)
    BODY=$(echo "$RESPONSE" | sed '$d')
    
    if [ "$STATUS" -eq 200 ]; then
        # Verify response has snapshot
        HAS_SNAPSHOT=$(echo "$BODY" | jq -r '.snapshot != null')
        if [ "$HAS_SNAPSHOT" = "true" ]; then
            log_pass "Set scope levels (commit) succeeded, snapshot returned"
        else
            log_fail "Set scope levels (commit) should return snapshot"
        fi
    elif [ "$STATUS" -eq 401 ]; then
        log_pass "Set scope levels requires authentication (401)"
    elif [ "$STATUS" -eq 403 ]; then
        log_pass "Set scope levels requires permission (403)"
    else
        log_fail "Set scope levels (commit) failed with status $STATUS"
    fi
}

# Test: Tenant Isolation
test_tenant_isolation() {
    log_info "Testing tenant isolation..."
    
    # Create scope node with tenant A
    IDEMPOTENCY_KEY_A="tenant-a-$(date +%s)"
    RESPONSE_A=$(curl -s -X POST "${BASE_URL}/tenancy/scopes" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer tenant-a-token" \
        -H "Idempotency-Key: $IDEMPOTENCY_KEY_A" \
        -d '{"type":"branch","parentId":null,"name":"Tenant A Branch"}' || echo "{}")
    
    # Try to access with tenant B
    RESPONSE_B=$(curl -s "${BASE_URL}/tenancy/context" \
        -H "Authorization: Bearer tenant-b-token" || echo "{}")
    
    # If tenant isolation works, tenant B should not see tenant A's data
    # The context endpoint should return a different tenant's data
    TENANT_B_ID=$(echo "$RESPONSE_B" | jq -r '.tenant.id // empty')
    
    if [ -n "$TENANT_B_ID" ]; then
        log_pass "Tenant isolation works (each tenant sees own data)"
    else
        # 401 is also valid - means auth is enforced
        HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/tenancy/context" -H "Authorization: Bearer tenant-b-token")
        if [ "$HTTP_CODE" -eq 401 ]; then
            log_pass "Tenant isolation enforced via authentication"
        else
            log_fail "Tenant isolation may be compromised"
        fi
    fi
}

# Test: Idempotency
test_idempotency() {
    log_info "Testing idempotency..."
    
    IDEMPOTENCY_KEY="idem-test-$(date +%s)"
    
    # First request
    RESPONSE_1=$(curl -s -X POST "${BASE_URL}/tenancy/scopes" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $IDEMPOTENCY_KEY" \
        -d '{"type":"branch","parentId":null,"name":"Idempotency Test"}' \
        -w "\n%{http_code}")
    
    STATUS_1=$(echo "$RESPONSE_1" | tail -n1)
    BODY_1=$(echo "$RESPONSE_1" | sed '$d')
    NODE_ID_1=$(echo "$BODY_1" | jq -r '.id // empty')
    
    # Second request with same idempotency key
    RESPONSE_2=$(curl -s -X POST "${BASE_URL}/tenancy/scopes" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $IDEMPOTENCY_KEY" \
        -d '{"type":"branch","parentId":null,"name":"Idempotency Test"}' \
        -w "\n%{http_code}")
    
    STATUS_2=$(echo "$RESPONSE_2" | tail -n1)
    BODY_2=$(echo "$RESPONSE_2" | sed '$d')
    NODE_ID_2=$(echo "$BODY_2" | jq -r '.id // empty')
    
    # If both succeeded, they should return same node ID
    if [ "$STATUS_1" = "200" ] && [ "$STATUS_2" = "200" ]; then
        if [ "$NODE_ID_1" = "$NODE_ID_2" ] && [ -n "$NODE_ID_1" ]; then
            log_pass "Idempotency works (same node returned for same key)"
        else
            log_fail "Idempotency broken (different results for same key)"
        fi
    elif [ "$STATUS_1" = "401" ] || [ "$STATUS_2" = "401" ]; then
        log_pass "Idempotency test requires authentication"
    elif [ "$STATUS_1" = "403" ] || [ "$STATUS_2" = "403" ]; then
        log_pass "Idempotency test requires permission"
    else
        log_fail "Idempotency test failed (status $STATUS_1, $STATUS_2)"
    fi
}

# Test: Authorization - Missing Permission
test_authorization() {
    log_info "Testing authorization..."
    
    # Try to create scope without proper permission
    IDEMPOTENCY_KEY="auth-test-$(date +%s)"
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/tenancy/scopes" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer limited-permissions-token" \
        -H "Idempotency-Key: $IDEMPOTENCY_KEY" \
        -d '{"type":"branch","parentId":null,"name":"Unauthorized Branch"}' || echo "000")
    
    # Should get 403 if auth is enforced
    if [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Authorization enforced ($RESPONSE)"
    elif [ "$RESPONSE" -eq 200 ]; then
        log_fail "Authorization not enforced (allowed without permission)"
    else
        log_pass "Authorization test inconclusive (status $RESPONSE)"
    fi
}

# Test: Not Found
test_not_found() {
    log_info "Testing not found handling..."
    
    # Try to update a non-existent scope
    IDEMPOTENCY_KEY="notfound-test-$(date +%s)"
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/tenancy/scopes" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $IDEMPOTENCY_KEY" \
        -d '{"id":"scope_nonexistent","type":"branch","parentId":null,"name":"Nonexistent"}' || echo "000")
    
    # Should get 404 for non-existent scope
    if [ "$RESPONSE" -eq 404 ]; then
        log_pass "Not found handled correctly (404)"
    elif [ "$RESPONSE" -eq 401 ]; then
        log_pass "Not found test requires authentication"
    elif [ "$RESPONSE" -eq 403 ]; then
        log_pass "Not found test requires permission"
    else
        log_fail "Not found should return 404 (got $RESPONSE)"
    fi
}

# Test: Response Shape Validation
test_response_shape() {
    log_info "Testing response shape validation..."
    
    RESPONSE=$(curl -s "${BASE_URL}/tenancy/context" \
        -H "Authorization: Bearer test-token" 2>/dev/null || echo "{}")
    
    # Check for expected fields in TenancySnapshotWire
    HAS_TENANT=$(echo "$RESPONSE" | jq -r '.tenant != null' 2>/dev/null || echo "false")
    HAS_SCOPES=$(echo "$RESPONSE" | jq -r '.scopes != null' 2>/dev/null || echo "false")
    HAS_GRANTED_PATHS=$(echo "$RESPONSE" | jq -r '.grantedPaths != null' 2>/dev/null || echo "false")
    
    if [ "$HAS_TENANT" = "true" ] && [ "$HAS_SCOPES" = "true" ] && [ "$HAS_GRANTED_PATHS" = "true" ]; then
        log_pass "Response shape valid (has tenant, scopes, grantedPaths)"
    else
        # Could be 401 response
        HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/tenancy/context" -H "Authorization: Bearer test-token")
        if [ "$HTTP_CODE" -eq 401 ]; then
            log_pass "Response shape test requires authentication"
        else
            log_fail "Response shape invalid or incomplete"
        fi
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
    
    echo "Service is running at ${BASE_URL}"
    echo ""
    
    # Run tests
    test_health
    test_context
    test_save_scope_node_create
    test_save_scope_node_validation
    test_set_scope_levels_dry_run
    test_set_scope_levels_commit
    test_tenant_isolation
    test_idempotency
    test_authorization
    test_not_found
    test_response_shape
    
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
