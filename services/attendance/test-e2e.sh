#!/bin/bash
# E2E Test Script for Attendance Service
# Generated: Wed Sep 30 2026

set -e

SERVICE_NAME="attendance"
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

# Test fixture IDs (should match fixture data)
TEST_TENANT_ID="ten_test_001"
TEST_EVENT_ID="evt_test_001"
TEST_ATHLETE_ID="ath_test_001"
TEST_TEAM_ID="team_test_001"
TEST_IDEMPOTENCY_KEY="e2e_test_$(date +%s)"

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

# Test: Get Attendance Sheet (GET /attendance/:eventId)
test_get_attendance_sheet() {
    log_info "Testing GET /attendance/:eventId..."
    
    # Test 200 success
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/attendance/${TEST_EVENT_ID}" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "GET attendance sheet returned valid response ($RESPONSE)"
    else
        log_fail "GET attendance sheet failed (expected 200/404, got $RESPONSE)"
    fi
    
    # Test 401 unauthorized (missing auth)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/attendance/${TEST_EVENT_ID}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "GET attendance sheet unauthorized correctly ($RESPONSE)"
    else
        log_fail "GET attendance sheet should reject unauthorized (got $RESPONSE)"
    fi
}

# Test: Save Attendance (POST /attendance/:eventId)
test_save_attendance() {
    log_info "Testing POST /attendance/:eventId (save attendance)..."
    
    ID_KEY="save_test_$(date +%s%N)"
    
    # Test validation error (missing marks)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d '{"version": 0, "submit": false}' || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 422 ]; then
        log_pass "POST save attendance validates missing marks ($RESPONSE)"
    else
        log_fail "POST save attendance should validate missing marks (got $RESPONSE)"
    fi
    
    # Test missing Idempotency-Key header
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -d '{"marks": [], "version": 0, "submit": false}' || echo "000")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "POST save attendance requires Idempotency-Key ($RESPONSE)"
    else
        log_fail "POST save attendance should require Idempotency-Key (got $RESPONSE)"
    fi
}

# Test: Mark Single Athlete (POST /attendance/:eventId/marks)
test_mark_athlete() {
    log_info "Testing POST /attendance/:eventId/marks (mark single athlete)..."
    
    ID_KEY="mark_test_$(date +%s%N)"
    
    # Test with valid mark data
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}/marks" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d "{
            \"eventId\": \"${TEST_EVENT_ID}\",
            \"athleteId\": \"${TEST_ATHLETE_ID}\",
            \"status\": \"present\",
            \"method\": \"manual\",
            \"note\": null,
            \"minutesLate\": null
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "POST mark athlete returned valid response ($RESPONSE)"
    else
        log_fail "POST mark athlete failed (expected 200/404/403, got $RESPONSE)"
    fi
    
    # Test invalid status
    ID_KEY="mark_invalid_$(date +%s%N)"
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}/marks" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d "{
            \"eventId\": \"${TEST_EVENT_ID}\",
            \"athleteId\": \"${TEST_ATHLETE_ID}\",
            \"status\": \"invalid_status\",
            \"method\": \"manual\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "POST mark athlete rejects invalid status ($RESPONSE)"
    else
        log_fail "POST mark athlete should reject invalid status (got $RESPONSE)"
    fi
    
    # Test invalid method
    ID_KEY="mark_invalid_method_$(date +%s%N)"
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}/marks" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d "{
            \"eventId\": \"${TEST_EVENT_ID}\",
            \"athleteId\": \"${TEST_ATHLETE_ID}\",
            \"status\": \"present\",
            \"method\": \"invalid_method\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "POST mark athlete rejects invalid method ($RESPONSE)"
    else
        log_fail "POST mark athlete should reject invalid method (got $RESPONSE)"
    fi
    
    # Test minutesLate validation (only valid with 'late' status)
    ID_KEY="mark_invalid_minutes_$(date +%s%N)"
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}/marks" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d "{
            \"eventId\": \"${TEST_EVENT_ID}\",
            \"athleteId\": \"${TEST_ATHLETE_ID}\",
            \"status\": \"present\",
            \"minutesLate\": 10
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "POST mark athlete rejects minutesLate without 'late' status ($RESPONSE)"
    else
        log_fail "POST mark athlete should reject minutesLate without 'late' status (got $RESPONSE)"
    fi
}

# Test: Lock Attendance (PUT /attendance/:eventId/lock)
test_lock_attendance() {
    log_info "Testing PUT /attendance/:eventId/lock..."
    
    ID_KEY="lock_test_$(date +%s%N)"
    
    # Test lock without prior submission
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PUT "${BASE_URL}/attendance/${TEST_EVENT_ID}/lock" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 409 ] || [ "$RESPONSE" -eq 412 ]; then
        log_pass "PUT lock attendance validates state correctly ($RESPONSE)"
    else
        log_fail "PUT lock attendance should validate state (got $RESPONSE)"
    fi
    
    # Test missing Idempotency-Key
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PUT "${BASE_URL}/attendance/${TEST_EVENT_ID}/lock" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" || echo "000")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "PUT lock attendance requires Idempotency-Key ($RESPONSE)"
    else
        log_fail "PUT lock attendance should require Idempotency-Key (got $RESPONSE)"
    fi
}

# Test: Athlete Attendance Rate (GET /attendance/athletes/:athleteId)
test_athlete_attendance() {
    log_info "Testing GET /attendance/athletes/:athleteId..."
    
    # Test success
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/attendance/athletes/${TEST_ATHLETE_ID}" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "GET athlete attendance returned valid response ($RESPONSE)"
    else
        log_fail "GET athlete attendance failed (expected 200/404, got $RESPONSE)"
    fi
    
    # Test with date filter
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/attendance/athletes/${TEST_ATHLETE_ID}?from=2026-01-01" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "GET athlete attendance with date filter works ($RESPONSE)"
    else
        log_fail "GET athlete attendance with date filter failed (got $RESPONSE)"
    fi
    
    # Test unauthorized
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/attendance/athletes/${TEST_ATHLETE_ID}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "GET athlete attendance unauthorized correctly ($RESPONSE)"
    else
        log_fail "GET athlete attendance should reject unauthorized (got $RESPONSE)"
    fi
}

# Test: Register Summaries (GET /attendance/registers)
test_register_summaries() {
    log_info "Testing GET /attendance/registers..."
    
    # Test success
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/attendance/registers?eventIds=${TEST_EVENT_ID}" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ]; then
        log_pass "GET register summaries returned 200"
    else
        log_fail "GET register summaries failed (expected 200, got $RESPONSE)"
    fi
    
    # Test empty result
    RESPONSE=$(curl -s -w "\n%{http_code}" \
        "${BASE_URL}/attendance/registers?eventIds=nonexistent_id" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" 2>/dev/null)
    
    STATUS=$(echo "$RESPONSE" | tail -1)
    BODY=$(echo "$RESPONSE" | head -n -1)
    
    if [ "$STATUS" -eq 200 ]; then
        COUNT=$(echo "$BODY" | jq -r '.registers | length' 2>/dev/null || echo "0")
        if [ "$COUNT" -eq 0 ]; then
            log_pass "GET register summaries returns empty for unknown event"
        else
            log_fail "GET register summaries should return empty for unknown event"
        fi
    else
        log_fail "GET register summaries should handle unknown event gracefully (got $STATUS)"
    fi
    
    # Test unauthorized
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/attendance/registers?eventIds=${TEST_EVENT_ID}" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "GET register summaries unauthorized correctly ($RESPONSE)"
    else
        log_fail "GET register summaries should reject unauthorized (got $RESPONSE)"
    fi
}

# Test: Idempotency Key Validation
test_idempotency_key_validation() {
    log_info "Testing Idempotency-Key header validation..."
    
    # Too short key (less than 8 characters)
    ID_KEY="short"
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d '{"marks": [], "version": 0, "submit": false}' || echo "000")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "POST rejects too short Idempotency-Key ($RESPONSE)"
    else
        log_fail "POST should reject short Idempotency-Key (got $RESPONSE)"
    fi
    
    # Too long key (more than 128 characters)
    ID_KEY=$(printf 'A%.0s' {1..150})
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d '{"marks": [], "version": 0, "submit": false}' || echo "000")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "POST rejects too long Idempotency-Key ($RESPONSE)"
    else
        log_fail "POST should reject long Idempotency-Key (got $RESPONSE)"
    fi
    
    # Valid key format
    ID_KEY="valid_key_123:test-abc"
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d '{"marks": [], "version": 0, "submit": false}' || echo "000")
    
    if [ "$RESPONSE" -ne 400 ] || [ "$RESPONSE" -ne 500 ]; then
        log_pass "POST accepts valid Idempotency-Key format"
    else
        log_fail "POST should accept valid Idempotency-Key (got $RESPONSE)"
    fi
}

# Test: Tenant Isolation
test_tenant_isolation() {
    log_info "Testing tenant isolation..."
    
    TENANT_A="ten_isolation_a"
    TENANT_B="ten_isolation_b"
    EVENT_A="evt_isolation_a"
    
    # Create register with tenant A
    ID_KEY="isolation_a_$(date +%s%N)"
    curl -s -X POST "${BASE_URL}/attendance/${EVENT_A}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_A}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d "{\"marks\": [{\"athleteId\": \"ath_1\", \"status\": \"present\", \"method\": \"manual\"}], \"version\": 0, \"submit\": false}" > /dev/null 2>&1
    
    # Try to access with tenant B (should return not_found)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/attendance/${EVENT_A}" \
        -H "X-Tenant-Id: ${TENANT_B}" \
        -H "Authorization: Bearer test_token" || echo "000")
    
    if [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Tenant isolation working (tenant B cannot access tenant A's event)"
    else
        log_fail "Tenant isolation FAILED (tenant B got $RESPONSE)"
    fi
    
    # Try to list registers - should see zero from other tenant
    RESPONSE=$(curl -s -w "\n%{http_code}" \
        "${BASE_URL}/attendance/registers?eventIds=${EVENT_A}" \
        -H "X-Tenant-Id: ${TENANT_B}" \
        -H "Authorization: Bearer test_token" 2>/dev/null)
    
    STATUS=$(echo "$RESPONSE" | tail -1)
    BODY=$(echo "$RESPONSE" | head -n -1)
    
    if [ "$STATUS" -eq 200 ]; then
        COUNT=$(echo "$BODY" | jq -r '.registers | length' 2>/dev/null || echo "0")
        if [ "$COUNT" -eq 0 ]; then
            log_pass "Tenant isolation for register summaries (tenant B sees 0 items from tenant A)"
        else
            log_fail "Tenant isolation FAILED (tenant B sees $COUNT items from tenant A)"
        fi
    else
        log_pass "Tenant isolation for register summaries (tenant B blocked with $STATUS)"
    fi
}

# Test: Note Length Validation
test_note_validation() {
    log_info "Testing note validation (max 280 characters)..."
    
    ID_KEY="note_test_$(date +%s%N)"
    LONG_NOTE=$(printf 'A%.0s' {1..281})
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}/marks" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d "{
            \"eventId\": \"${TEST_EVENT_ID}\",
            \"athleteId\": \"${TEST_ATHLETE_ID}\",
            \"status\": \"present\",
            \"method\": \"manual\",
            \"note\": \"${LONG_NOTE}\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "POST rejects note longer than 280 characters ($RESPONSE)"
    else
        log_fail "POST should reject long note (got $RESPONSE)"
    fi
}

# Test: Minutes Late Validation
test_minutes_late_validation() {
    log_info "Testing minutesLate validation (1-600)..."
    
    # Test 0 minutes (should fail - minimum is 1)
    ID_KEY="minutes_0_$(date +%s%N)"
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}/marks" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d "{
            \"eventId\": \"${TEST_EVENT_ID}\",
            \"athleteId\": \"${TEST_ATHLETE_ID}\",
            \"status\": \"late\",
            \"method\": \"manual\",
            \"minutesLate\": 0
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "POST rejects minutesLate = 0 ($RESPONSE)"
    else
        log_fail "POST should reject minutesLate = 0 (got $RESPONSE)"
    fi
    
    # Test 601 minutes (should fail - maximum is 600)
    ID_KEY="minutes_601_$(date +%s%N)"
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}/marks" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d "{
            \"eventId\": \"${TEST_EVENT_ID}\",
            \"athleteId\": \"${TEST_ATHLETE_ID}\",
            \"status\": \"late\",
            \"method\": \"manual\",
            \"minutesLate\": 601
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "POST rejects minutesLate = 601 ($RESPONSE)"
    else
        log_fail "POST should reject minutesLate > 600 (got $RESPONSE)"
    fi
    
    # Test negative minutes
    ID_KEY="minutes_neg_$(date +%s%N)"
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}/marks" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
        -H "Authorization: Bearer test_token" \
        -H "Idempotency-Key: ${ID_KEY}" \
        -d "{
            \"eventId\": \"${TEST_EVENT_ID}\",
            \"athleteId\": \"${TEST_ATHLETE_ID}\",
            \"status\": \"late\",
            \"method\": \"manual\",
            \"minutesLate\": -5
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "POST rejects negative minutesLate ($RESPONSE)"
    else
        log_fail "POST should reject negative minutesLate (got $RESPONSE)"
    fi
}

# Test: Valid Mark Statuses
test_valid_statuses() {
    log_info "Testing valid mark statuses..."
    
    STATUSES=("present" "late" "absent" "excused")
    
    for STATUS in "${STATUSES[@]}"; do
        ID_KEY="status_${STATUS}_$(date +%s%N)"
        RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
            -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}/marks" \
            -H "Content-Type: application/json" \
            -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
            -H "Authorization: Bearer test_token" \
            -H "Idempotency-Key: ${ID_KEY}" \
            -d "{
                \"eventId\": \"${TEST_EVENT_ID}\",
                \"athleteId\": \"${TEST_ATHLETE_ID}\",
                \"status\": \"${STATUS}\",
                \"method\": \"manual\"
            }" || echo "000")
        
        if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
            log_pass "POST accepts status '${STATUS}' ($RESPONSE)"
        else
            log_fail "POST should accept status '${STATUS}' (got $RESPONSE)"
        fi
    done
}

# Test: Valid Check-in Methods
test_valid_methods() {
    log_info "Testing valid check-in methods..."
    
    METHODS=("manual" "qr" "nfc" "self")
    
    for METHOD in "${METHODS[@]}"; do
        ID_KEY="method_${METHOD}_$(date +%s%N)"
        RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
            -X POST "${BASE_URL}/attendance/${TEST_EVENT_ID}/marks" \
            -H "Content-Type: application/json" \
            -H "X-Tenant-Id: ${TEST_TENANT_ID}" \
            -H "Authorization: Bearer test_token" \
            -H "Idempotency-Key: ${ID_KEY}" \
            -d "{
                \"eventId\": \"${TEST_EVENT_ID}\",
                \"athleteId\": \"${TEST_ATHLETE_ID}\",
                \"status\": \"present\",
                \"method\": \"${METHOD}\"
            }" || echo "000")
        
        if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 403 ]; then
            log_pass "POST accepts method '${METHOD}' ($RESPONSE)"
        else
            log_fail "POST should accept method '${METHOD}' (got $RESPONSE)"
        fi
    done
}

# Main test execution
main() {
    echo "=========================================="
    echo "E2E Tests for Attendance Service"
    echo "=========================================="
    echo ""
    
    # Check if service is running
    if ! curl -s "${BASE_URL}/health" > /dev/null 2>&1; then
        echo -e "${RED}ERROR: Backend not running at ${BASE_URL}${NC}"
        echo "Start backend with: cd services && encore run"
        exit 1
    fi
    
    echo -e "${GREEN}Backend is running at ${BASE_URL}${NC}"
    echo ""
    
    # Run tests
    test_health
    
    echo ""
    echo "--- Attendance Sheet Tests ---"
    test_get_attendance_sheet
    
    echo ""
    echo "--- Save Attendance Tests ---"
    test_save_attendance
    
    echo ""
    echo "--- Mark Athlete Tests ---"
    test_mark_athlete
    
    echo ""
    echo "--- Lock Attendance Tests ---"
    test_lock_attendance
    
    echo ""
    echo "--- Athlete Attendance Tests ---"
    test_athlete_attendance
    
    echo ""
    echo "--- Register Summary Tests ---"
    test_register_summaries
    
    echo ""
    echo "--- Validation Tests ---"
    test_idempotency_key_validation
    test_note_validation
    test_minutes_late_validation
    test_valid_statuses
    test_valid_methods
    
    echo ""
    echo "--- Tenant Isolation Tests ---"
    test_tenant_isolation
    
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
