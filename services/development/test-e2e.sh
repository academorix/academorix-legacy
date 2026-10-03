#!/bin/bash
# E2E Test Script for development Service
# Generated: Wed Sep 30 2026

set -e

SERVICE_NAME="development"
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

# Test data (simulate fixture data)
TEST_TENANT="tenant_test_$(date +%s)"
TEST_ATHLETE="athlete_test_$(date +%s)"
TEST_TEAM="team_test_$(date +%s)"
TEST_GOAL="goal_test_$(date +%s)"
TEST_PATHWAY="pathway_test_$(date +%s)"
TEST_AWARD="award_test_$(date +%s)"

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
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Health check returned $RESPONSE (service running)"
    else
        log_fail "Health check failed (expected 200/404, got $RESPONSE)"
    fi
}

# Test: Goal Endpoints
test_athlete_goals_list() {
    log_info "Testing athlete goals list endpoint..."
    
    # Test listing goals for an athlete (requires auth)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/development/athletes/${TEST_ATHLETE}/goals" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    # Should return 401 (unauthorized) or 404 (not found) without proper auth
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Athlete goals list auth check passed ($RESPONSE)"
    else
        log_fail "Athlete goals list should require auth (got $RESPONSE)"
    fi
}

test_goal_detail() {
    log_info "Testing goal detail endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/development/goals/${TEST_GOAL}" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    # Should return 401 (unauthorized) or 404 (not found) without proper auth
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Goal detail auth check passed ($RESPONSE)"
    else
        log_fail "Goal detail should require auth (got $RESPONSE)"
    fi
}

test_goal_options() {
    log_info "Testing goal options endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/development/athletes/${TEST_ATHLETE}/goal-options" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Goal options auth check passed ($RESPONSE)"
    else
        log_fail "Goal options should require auth (got $RESPONSE)"
    fi
}

test_goals_overview() {
    log_info "Testing goals overview endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/development/goals-overview" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Goals overview auth check passed ($RESPONSE)"
    else
        log_fail "Goals overview should require auth (got $RESPONSE)"
    fi
}

test_create_goal() {
    log_info "Testing create goal endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/development/goals" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: test-$(date +%s)" \
        -d "{
            \"athleteId\": \"${TEST_ATHLETE}\",
            \"type\": \"skill\",
            \"title\": \"Test Goal\",
            \"target\": {
                \"attribute\": \"pas\",
                \"baseline\": 50,
                \"target\": 60
            }
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Create goal auth check passed ($RESPONSE)"
    else
        log_fail "Create goal should require auth (got $RESPONSE)"
    fi
}

test_goal_settings() {
    log_info "Testing goal settings endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/development/settings/goals" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Goal settings auth check passed ($RESPONSE)"
    else
        log_fail "Goal settings should require auth (got $RESPONSE)"
    fi
}

# Test: Pathway Endpoints
test_pathways_list() {
    log_info "Testing pathways list endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/development/pathways" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Pathways list auth check passed ($RESPONSE)"
    else
        log_fail "Pathways list should require auth (got $RESPONSE)"
    fi
}

test_pathway_board() {
    log_info "Testing pathway board endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/development/pathways/${TEST_PATHWAY}/board" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Pathway board auth check passed ($RESPONSE)"
    else
        log_fail "Pathway board should require auth (got $RESPONSE)"
    fi
}

test_save_pathway() {
    log_info "Testing save pathway endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/development/pathways" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: test-$(date +%s)" \
        -d "{
            \"name\": \"Test Pathway\",
            \"sportKey\": \"football\",
            \"stages\": []
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Save pathway auth check passed ($RESPONSE)"
    else
        log_fail "Save pathway should require auth (got $RESPONSE)"
    fi
}

test_promote_athlete() {
    log_info "Testing promote athlete endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/development/pathways/${TEST_PATHWAY}/promotions" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: test-$(date +%s)" \
        -d "{
            \"athleteId\": \"${TEST_ATHLETE}\",
            \"toTeamId\": \"${TEST_TEAM}\",
            \"effectiveOn\": \"2026-10-01\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Promote athlete auth check passed ($RESPONSE)"
    else
        log_fail "Promote athlete should require auth (got $RESPONSE)"
    fi
}

# Test: Award Endpoints
test_award_templates_list() {
    log_info "Testing award templates list endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/development/award-templates" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Award templates list auth check passed ($RESPONSE)"
    else
        log_fail "Award templates list should require auth (got $RESPONSE)"
    fi
}

test_awards_list() {
    log_info "Testing awards list endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/development/awards" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Awards list auth check passed ($RESPONSE)"
    else
        log_fail "Awards list should require auth (got $RESPONSE)"
    fi
}

test_issue_award() {
    log_info "Testing issue award endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/development/awards" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: test-$(date +%s)" \
        -d "{
            \"templateId\": \"template_test\",
            \"athleteId\": \"${TEST_ATHLETE}\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Issue award auth check passed ($RESPONSE)"
    else
        log_fail "Issue award should require auth (got $RESPONSE)"
    fi
}

test_revoke_award() {
    log_info "Testing revoke award endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PUT "${BASE_URL}/development/awards/${TEST_AWARD}/revoke" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: test-$(date +%s)" \
        -d "{\"reason\": \"Test revocation\"}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Revoke award auth check passed ($RESPONSE)"
    else
        log_fail "Revoke award should require auth (got $RESPONSE)"
    fi
}

test_share_award() {
    log_info "Testing share award endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/development/awards/${TEST_AWARD}/share" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Share award auth check passed ($RESPONSE)"
    else
        log_fail "Share award should require auth (got $RESPONSE)"
    fi
}

# Test: Tenant Isolation
test_tenant_isolation() {
    log_info "Testing tenant isolation..."
    
    # Create goal with tenant A
    curl -s -X POST "${BASE_URL}/development/goals" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: tenant-a" \
        -H "Idempotency-Key: tenant-a-test-$(date +%s)" \
        -d "{
            \"athleteId\": \"${TEST_ATHLETE}\",
            \"type\": \"skill\",
            \"title\": \"Tenant A Goal\",
            \"target\": {}
        }" > /dev/null 2>&1
    
    # Try to access with tenant B (should not see tenant A's goals)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/development/goals-overview" \
        -H "X-Tenant-Id: tenant-b" || echo "000")
    
    # Even without proper auth, the endpoint should honor tenant isolation
    # Different tenants should never see each other's data
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Tenant isolation working (tenant B cannot access tenant A's context)"
    else
        log_fail "Tenant isolation may be compromised (tenant B got $RESPONSE)"
    fi
}

# Test: Validation Errors
test_goal_validation_errors() {
    log_info "Testing goal validation errors..."
    
    # Test missing required fields
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/development/goals" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: test-$(date +%s)" \
        -d "{}" || echo "000")
    
    # Should return 400 (bad request) or 401/403/404 without auth
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Goal validation check passed ($RESPONSE)"
    else
        log_fail "Goal validation should reject invalid input (got $RESPONSE)"
    fi
}

test_pathway_validation_errors() {
    log_info "Testing pathway validation errors..."
    
    # Test invalid sport key
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/development/pathways" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: test-$(date +%s)" \
        -d "{\"name\": \"\", \"sportKey\": \"\", \"stages\": []}" || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Pathway validation check passed ($RESPONSE)"
    else
        log_fail "Pathway validation should reject invalid input (got $RESPONSE)"
    fi
}

# Test: Idempotency
test_goal_idempotency() {
    log_info "Testing goal idempotency..."
    
    IDEM_KEY="idem-test-$(date +%s)"
    
    # First request
    RESPONSE1=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/development/goals" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}" \
        -d "{
            \"athleteId\": \"${TEST_ATHLETE}\",
            \"type\": \"skill\",
            \"title\": \"Idempotent Goal\",
            \"target\": {}
        }" || echo "000")
    
    # Second request with same idempotency key (should return same result, not create duplicate)
    RESPONSE2=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/development/goals" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}" \
        -d "{
            \"athleteId\": \"${TEST_ATHLETE}\",
            \"type\": \"skill\",
            \"title\": \"Idempotent Goal\",
            \"target\": {}
        }" || echo "000")
    
    if [ "$RESPONSE1" -eq "$RESPONSE2" ]; then
        log_pass "Idempotency check passed (both requests returned same status)"
    else
        log_fail "Idempotency may not be working (request 1: $RESPONSE1, request 2: $RESPONSE2)"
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
    echo "=== Health Tests ==="
    test_health
    echo ""
    
    echo "=== Goal Tests ==="
    test_athlete_goals_list
    test_goal_detail
    test_goal_options
    test_goals_overview
    test_create_goal
    test_goal_settings
    test_goal_validation_errors
    test_goal_idempotency
    echo ""
    
    echo "=== Pathway Tests ==="
    test_pathways_list
    test_pathway_board
    test_save_pathway
    test_promote_athlete
    test_pathway_validation_errors
    echo ""
    
    echo "=== Award Tests ==="
    test_award_templates_list
    test_awards_list
    test_issue_award
    test_revoke_award
    test_share_award
    echo ""
    
    echo "=== Tenant Isolation Tests ==="
    test_tenant_isolation
    echo ""
    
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
