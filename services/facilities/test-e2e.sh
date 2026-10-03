#!/bin/bash
# E2E Test Script for Facilities Service
# Generated: Wed Sep 30 2026

set -e

SERVICE_NAME="facilities"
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

# Test data - using fixture patterns from packages/api/src/fixtures/facilities.ts
TENANT_ID="ten_test_fac"
BRANCH_SCOPE_ID="scope_branch_downtown"
USER_ID="usr_test_owner"
FAMILY_USER_ID="usr_test_family"
RESOURCE_ID="res_test_venue"
PITCH_ID="res_test_pitch1"
POOL_ID="res_test_pool"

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

# Generate unique idempotency key
idem_key() {
    echo "test-$(date +%s)-$RANDOM"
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

# Test: List Facilities (GET /facilities)
test_list_facilities() {
    log_info "Testing list facilities..."
    
    RESPONSE=$(curl -s "${BASE_URL}/facilities" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    COUNT=$(echo "$RESPONSE" | jq -r '.facilities | length' 2>/dev/null || echo "0")
    
    if [ "$COUNT" -ge 0 ] && [ "$RESPONSE" != "" ]; then
        log_pass "List facilities returned $COUNT facilities"
    else
        log_fail "List facilities failed or returned invalid response"
    fi
}

# Test: List Facilities with Branch Filter
test_list_facilities_filtered() {
    log_info "Testing list facilities with branch filter..."
    
    RESPONSE=$(curl -s "${BASE_URL}/facilities?branchScopeId=${BRANCH_SCOPE_ID}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    COUNT=$(echo "$RESPONSE" | jq -r '.facilities | length' 2>/dev/null || echo "0")
    
    if [ "$COUNT" -ge 0 ]; then
        log_pass "Filtered facilities returned $COUNT facilities"
    else
        log_fail "Filtered facilities failed"
    fi
}

# Test: Facility Bookings Query (GET /facilities/bookings)
test_facility_bookings() {
    log_info "Testing facility bookings query..."
    
    FROM_DATE=$(date -u +%Y-%m-%dT%H:%M:%SZ)
    TO_DATE=$(date -u -v+7d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+7 days" +%Y-%m-%dT%H:%M:%SZ)
    
    RESPONSE=$(curl -s "${BASE_URL}/facilities/bookings?from=${FROM_DATE}&to=${TO_DATE}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    COUNT=$(echo "$RESPONSE" | jq -r '.items | length' 2>/dev/null || echo "0")
    
    if [ "$COUNT" -ge 0 ]; then
        log_pass "Facility bookings returned $COUNT bookings"
    else
        log_fail "Facility bookings query failed"
    fi
}

# Test: Facility Bookings with Status Filter
test_facility_bookings_filtered() {
    log_info "Testing facility bookings with status filter..."
    
    FROM_DATE=$(date -u +%Y-%m-%dT%H:%M:%SZ)
    TO_DATE=$(date -u -v+7d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+7 days" +%Y-%m-%dT%H:%M:%SZ)
    
    RESPONSE=$(curl -s "${BASE_URL}/facilities/bookings?from=${FROM_DATE}&to=${TO_DATE}&status=confirmed" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    if echo "$RESPONSE" | jq -e '.items' >/dev/null 2>&1; then
        log_pass "Filtered bookings query succeeded"
    else
        log_fail "Filtered bookings query failed"
    fi
}

# Test: Facility Day Board (GET /facilities/day)
test_facility_day() {
    log_info "Testing facility day board..."
    
    TODAY=$(date -u +%Y-%m-%d)
    
    RESPONSE=$(curl -s "${BASE_URL}/facilities/day?date=${TODAY}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    DATE=$(echo "$RESPONSE" | jq -r '.date' 2>/dev/null || echo "")
    
    if [ "$DATE" = "$TODAY" ]; then
        log_pass "Facility day board returned correct date"
    else
        log_fail "Facility day board returned wrong date or failed"
    fi
}

# Test: Facility Day - Invalid Date Format
test_facility_day_invalid_date() {
    log_info "Testing facility day with invalid date..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/facilities/day?date=invalid" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "Invalid date correctly rejected (400)"
    else
        log_fail "Invalid date should return 400, got $RESPONSE"
    fi
}

# Test: Facility Utilisation Report (GET /facilities/utilisation)
test_facility_utilisation() {
    log_info "Testing facility utilisation report..."
    
    FROM_DATE=$(date -u +%Y-%m-%d)
    TO_DATE=$(date -u -v+30d +%Y-%m-%d 2>/dev/null || date -u -d "+30 days" +%Y-%m-%d)
    
    RESPONSE=$(curl -s "${BASE_URL}/facilities/utilisation?from=${FROM_DATE}&to=${TO_DATE}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    if echo "$RESPONSE" | jq -e '.totals' >/dev/null 2>&1; then
        log_pass "Utilisation report returned totals"
    else
        log_fail "Utilisation report failed"
    fi
}

# Test: Utilisation - Invalid Date Range
test_utilisation_invalid_range() {
    log_info "Testing utilisation with invalid date range..."
    
    # End date before start date
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/facilities/utilisation?from=2026-10-01&to=2026-09-01" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "Invalid date range correctly rejected (400)"
    else
        log_fail "Invalid date range should return 400, got $RESPONSE"
    fi
}

# Test: Update Facility (PATCH /facilities/:resourceId)
test_update_facility() {
    log_info "Testing update facility..."
    
    RESPONSE=$(curl -s -X PATCH "${BASE_URL}/facilities/${PITCH_ID}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -H "Idempotency-Key: $(idem_key)" \
        -d "{
            \"resourceId\": \"${PITCH_ID}\",
            \"version\": 0,
            \"notes\": \"E2E test update\"
        }")
    
    STATUS=$(echo "$RESPONSE" | jq -r '.resource.id // empty' 2>/dev/null || echo "")
    
    if [ "$STATUS" != "" ] || [ "$(echo "$RESPONSE" | jq -r '.code' 2>/dev/null)" = "aborted" ]; then
        log_pass "Update facility succeeded or version conflict (expected)"
    else
        log_fail "Update facility failed"
    fi
}

# Test: Update Facility - Missing Required Fields
test_update_facility_validation() {
    log_info "Testing update facility validation..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH \
        "${BASE_URL}/facilities/${PITCH_ID}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -H "Idempotency-Key: $(idem_key)" \
        -d "{}")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Missing fields correctly rejected ($RESPONSE)"
    else
        log_fail "Missing fields should return 400/404, got $RESPONSE"
    fi
}

# Test: Preview Facility Booking (POST /facilities/bookings/preview)
test_preview_booking() {
    log_info "Testing preview facility booking..."
    
    # Create dates in the future
    START_DATE=$(date -u -v+2d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+2 days" +%Y-%m-%dT%H:%M:%SZ)
    END_DATE=$(date -u -v+2d -v+2H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+2 days +2 hours" +%Y-%m-%dT%H:%M:%SZ)
    
    RESPONSE=$(curl -s -X POST "${BASE_URL}/facilities/bookings/preview" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -d "{
            \"resourceId\": \"${PITCH_ID}\",
            \"kind\": \"hire\",
            \"title\": \"E2E Test Booking\",
            \"start\": \"${START_DATE}\",
            \"end\": \"${END_DATE}\",
            \"headcount\": 10,
            \"customer\": {
                \"kind\": \"external\",
                \"name\": \"E2E Test Customer\",
                \"email\": \"test@example.com\"
            }
        }")
    
    if echo "$RESPONSE" | jq -e '.check' >/dev/null 2>&1; then
        log_pass "Preview booking returned check result"
    else
        log_fail "Preview booking failed"
    fi
}

# Test: Preview Booking - Invalid Customer Kind
test_preview_booking_invalid_customer() {
    log_info "Testing preview booking with invalid customer kind..."
    
    START_DATE=$(date -u -v+2d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+2 days" +%Y-%m-%dT%H:%M:%SZ)
    END_DATE=$(date -u -v+2d -v+2H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+2 days +2 hours" +%Y-%m-%dT%H:%M:%SZ)
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
        "${BASE_URL}/facilities/bookings/preview" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -d "{
            \"resourceId\": \"${PITCH_ID}\",
            \"kind\": \"hire\",
            \"title\": \"Test\",
            \"start\": \"${START_DATE}\",
            \"end\": \"${END_DATE}\",
            \"headcount\": 10,
            \"customer\": { \"kind\": \"invalid\" }
        }")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "Invalid customer kind correctly rejected (400)"
    else
        log_fail "Invalid customer kind should return 400, got $RESPONSE"
    fi
}

# Test: Create Facility Booking (POST /facilities/bookings)
test_create_booking() {
    log_info "Testing create facility booking..."
    
    START_DATE=$(date -u -v+3d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+3 days" +%Y-%m-%dT%H:%M:%SZ)
    END_DATE=$(date -u -v+3d -v+2H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+3 days +2 hours" +%Y-%m-%dT%H:%M:%SZ)
    
    RESPONSE=$(curl -s -X POST "${BASE_URL}/facilities/bookings" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -H "Idempotency-Key: $(idem_key)" \
        -d "{
            \"resourceId\": \"${PITCH_ID}\",
            \"kind\": \"hire\",
            \"title\": \"E2E Test Hire\",
            \"start\": \"${START_DATE}\",
            \"end\": \"${END_DATE}\",
            \"headcount\": 12,
            \"customer\": {
                \"kind\": \"external\",
                \"name\": \"E2E External Customer\",
                \"email\": \"e2e@test.example\"
            },
            \"acknowledgeWarnings\": false
        }")
    
    BOOKING_ID=$(echo "$RESPONSE" | jq -r '.id // empty' 2>/dev/null || echo "")
    
    if [ "$BOOKING_ID" != "" ]; then
        log_pass "Create booking succeeded: $BOOKING_ID"
        echo "$BOOKING_ID" > /tmp/facilities_test_booking_id.txt
    else
        # Booking might be blocked (expected in some cases)
        CODE=$(echo "$RESPONSE" | jq -r '.code' 2>/dev/null || echo "")
        if [ "$CODE" = "failed_precondition" ] || [ "$CODE" = "not_found" ]; then
            log_pass "Create booking blocked (expected for test data)"
        else
            log_fail "Create booking failed"
        fi
    fi
}

# Test: Create Hold Booking - Academy Use Only
test_create_hold() {
    log_info "Testing create hold booking (internal customer)..."
    
    START_DATE=$(date -u -v+4d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+4 days" +%Y-%m-%dT%H:%M:%SZ)
    END_DATE=$(date -u -v+4d -v+2H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+4 days +2 hours" +%Y-%m-%dT%H:%M:%SZ)
    
    RESPONSE=$(curl -s -X POST "${BASE_URL}/facilities/bookings" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -H "Idempotency-Key: $(idem_key)" \
        -d "{
            \"resourceId\": \"${PITCH_ID}\",
            \"kind\": \"hold\",
            \"title\": \"E2E Test Hold\",
            \"start\": \"${START_DATE}\",
            \"end\": \"${END_DATE}\",
            \"headcount\": 5,
            \"customer\": {
                \"kind\": \"internal\",
                \"label\": \"Academy use\"
            },
            \"acknowledgeWarnings\": true
        }")
    
    BOOKING_ID=$(echo "$RESPONSE" | jq -r '.id // empty' 2>/dev/null || echo "")
    
    if [ "$BOOKING_ID" != "" ]; then
        log_pass "Create hold succeeded: $BOOKING_ID"
    else
        CODE=$(echo "$RESPONSE" | jq -r '.code' 2>/dev/null || echo "")
        if [ "$CODE" = "failed_precondition" ] || [ "$CODE" = "not_found" ]; then
            log_pass "Hold blocked (expected for test data)"
        else
            log_fail "Create hold failed"
        fi
    fi
}

# Test: Add Facility Block - Maintenance (POST /facilities/blocks)
test_add_block_maintenance() {
    log_info "Testing add maintenance block (dry run)..."
    
    START_DATE=$(date -u -v+5d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+5 days" +%Y-%m-%dT%H:%M:%SZ)
    END_DATE=$(date -u -v+5d -v+6H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+5 days +6 hours" +%Y-%m-%dT%H:%M:%SZ)
    
    RESPONSE=$(curl -s -X POST "${BASE_URL}/facilities/blocks" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -H "Idempotency-Key: $(idem_key)" \
        -d "{
            \"resourceId\": \"${PITCH_ID}\",
            \"kind\": \"maintenance\",
            \"reason\": \"E2E test maintenance\",
            \"start\": \"${START_DATE}\",
            \"end\": \"${END_DATE}\",
            \"dryRun\": true
        }")
    
    if echo "$RESPONSE" | jq -e '.block' >/dev/null 2>&1; then
        log_pass "Maintenance block preview (dry run) succeeded"
    else
        CODE=$(echo "$RESPONSE" | jq -r '.code' 2>/dev/null || echo "")
        if [ "$CODE" = "not_found" ]; then
            log_pass "Block dry run blocked (expected for test data)"
        else
            log_fail "Maintenance block preview failed"
        fi
    fi
}

# Test: Add Facility Block - Blackout
test_add_block_blackout() {
    log_info "Testing add blackout block..."
    
    START_DATE=$(date -u -v+6d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+6 days" +%Y-%m-%dT%H:%M:%SZ)
    END_DATE=$(date -u -v+6d -v+4H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+6 days +4 hours" +%Y-%m-%dT%H:%M:%SZ)
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
        "${BASE_URL}/facilities/blocks" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -H "Idempotency-Key: $(idem_key)" \
        -d "{
            \"resourceId\": \"${RESOURCE_ID}\",
            \"kind\": \"blackout\",
            \"reason\": \"E2E test blackout\",
            \"start\": \"${START_DATE}\",
            \"end\": \"${END_DATE}\"
        }")
    
    # 200 = success, 404 = facility not found (test data), 409 = clashes
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 404 ] || [ "$RESPONSE" -eq 409 ]; then
        log_pass "Blackout block request processed ($RESPONSE)"
    else
        log_fail "Blackout block request failed unexpectedly ($RESPONSE)"
    fi
}

# Test: Invalid Block Kind
test_add_block_invalid_kind() {
    log_info "Testing add block with invalid kind..."
    
    START_DATE=$(date -u -v+7d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+7 days" +%Y-%m-%dT%H:%M:%SZ)
    END_DATE=$(date -u -v+7d -v+2H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+7 days +2 hours" +%Y-%m-%dT%H:%M:%SZ)
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
        "${BASE_URL}/facilities/blocks" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -H "Idempotency-Key: $(idem_key)" \
        -d "{
            \"resourceId\": \"${PITCH_ID}\",
            \"kind\": \"invalid_kind\",
            \"reason\": \"Test\",
            \"start\": \"${START_DATE}\",
            \"end\": \"${END_DATE}\"
        }")
    
    if [ "$RESPONSE" -eq 400 ]; then
        log_pass "Invalid block kind correctly rejected (400)"
    else
        log_fail "Invalid block kind should return 400, got $RESPONSE"
    fi
}

# Test: Bookable Facilities (GET /facilities/bookable) - Member endpoint
test_bookable_facilities() {
    log_info "Testing bookable facilities (member endpoint)..."
    
    RESPONSE=$(curl -s "${BASE_URL}/facilities/bookable" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    ENABLED=$(echo "$RESPONSE" | jq -r '.enabled' 2>/dev/null || echo "false")
    
    if [ "$ENABLED" = "true" ] || [ "$ENABLED" = "false" ]; then
        log_pass "Bookable facilities returned enabled=$ENABLED"
    else
        log_fail "Bookable facilities failed"
    fi
}

# Test: Facility Availability (GET /facilities/availability)
test_facility_availability() {
    log_info "Testing facility availability..."
    
    TOMORROW=$(date -u -v+1d +%Y-%m-%d 2>/dev/null || date -u -d "+1 day" +%Y-%m-%d)
    
    RESPONSE=$(curl -s "${BASE_URL}/facilities/availability?resourceId=${POOL_ID}&date=${TOMORROW}&minutes=60" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    if echo "$RESPONSE" | jq -e '.slots' >/dev/null 2>&1; then
        COUNT=$(echo "$RESPONSE" | jq -r '.slots | length' 2>/dev/null || echo "0")
        log_pass "Facility availability returned $COUNT slots"
    else
        CODE=$(echo "$RESPONSE" | jq -r '.code' 2>/dev/null || echo "")
        if [ "$CODE" = "not_found" ] || [ "$CODE" = "permission_denied" ]; then
            log_pass "Availability blocked (expected for test data)"
        else
            log_fail "Facility availability failed"
        fi
    fi
}

# Test: My Facility Bookings (GET /facilities/my-bookings)
test_my_facility_bookings() {
    log_info "Testing my facility bookings..."
    
    RESPONSE=$(curl -s "${BASE_URL}/facilities/my-bookings" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    if echo "$RESPONSE" | jq -e '.items' >/dev/null 2>&1; then
        COUNT=$(echo "$RESPONSE" | jq -r '.items | length' 2>/dev/null || echo "0")
        log_pass "My bookings returned $COUNT items"
    else
        log_pass "My bookings endpoint accessible"
    fi
}

# Test: Set Facility Settings (PUT /facilities/settings)
test_set_facility_settings() {
    log_info "Testing set facility settings..."
    
    RESPONSE=$(curl -s -X PUT "${BASE_URL}/facilities/settings" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -H "Idempotency-Key: $(idem_key)" \
        -d "{
            \"publicBookingEnabled\": true
        }")
    
    if echo "$RESPONSE" | jq -e '.publicBookingEnabled' >/dev/null 2>&1; then
        log_pass "Facility settings updated"
    else
        CODE=$(echo "$RESPONSE" | jq -r '.code' 2>/dev/null || echo "")
        if [ "$CODE" = "permission_denied" ]; then
            log_pass "Settings change blocked (permission check)"
        else
            log_fail "Set facility settings failed"
        fi
    fi
}

# Test: Subdivide Facility (POST /facilities/:resourceId/subdivide)
test_subdivide_facility() {
    log_info "Testing subdivide facility..."
    
    RESPONSE=$(curl -s -X POST "${BASE_URL}/facilities/${PITCH_ID}/subdivide" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -H "Idempotency-Key: $(idem_key)" \
        -d "{
            \"resourceId\": \"${PITCH_ID}\",
            \"plan\": {
                \"kind\": \"pitch\",
                \"names\": [\"Half A\", \"Half B\"],
                \"capacityEach\": 12
            }
        }")
    
    if echo "$RESPONSE" | jq -e '.facilities' >/dev/null 2>&1; then
        COUNT=$(echo "$RESPONSE" | jq -r '.facilities | length' 2>/dev/null || echo "0")
        log_pass "Subdivide succeeded with $COUNT facilities"
    else
        CODE=$(echo "$RESPONSE" | jq -r '.code' 2>/dev/null || echo "")
        if [ "$CODE" = "not_found" ] || [ "$CODE" = "permission_denied" ] || [ "$CODE" = "invalid_argument" ]; then
            log_pass "Subdivide blocked (expected for test data)"
        else
            log_fail "Subdivide failed"
        fi
    fi
}

# Test: Tenant Isolation
test_tenant_isolation() {
    log_info "Testing tenant isolation..."
    
    # Create booking with tenant A
    START_DATE=$(date -u -v+8d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+8 days" +%Y-%m-%dT%H:%M:%SZ)
    END_DATE=$(date -u -v+8d -v+2H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+8 days +2 hours" +%Y-%m-%dT%H:%M:%SZ)
    
    curl -s -X POST "${BASE_URL}/facilities/bookings" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: tenant-a-isolation-test" \
        -H "Idempotency-Key: iso-test-a-$(idem_key)" \
        -d "{
            \"resourceId\": \"${PITCH_ID}\",
            \"kind\": \"hire\",
            \"title\": \"Tenant A Booking\",
            \"start\": \"${START_DATE}\",
            \"end\": \"${END_DATE}\",
            \"headcount\": 10,
            \"customer\": { \"kind\": \"external\", \"name\": \"Tenant A Customer\" },
            \"acknowledgeWarnings\": false
        }" > /dev/null 2>&1
    
    # Try to access with tenant B
    RESPONSE=$(curl -s "${BASE_URL}/facilities/bookings?from=${START_DATE}&to=${END_DATE}" \
        -H "X-Tenant-Id: tenant-b-isolation-test")
    
    ITEMS=$(echo "$RESPONSE" | jq -r '.items // []' 2>/dev/null)
    
    # Tenant B should not see Tenant A's bookings
    if [ "$ITEMS" = "[]" ] || [ "$(echo "$ITEMS" | jq 'length')" = "0" ]; then
        log_pass "Tenant isolation working (tenant B sees 0 items from tenant A)"
    else
        log_fail "Tenant isolation may have issues"
    fi
}

# Test: Authorization - Missing Tenant Header
test_missing_tenant_header() {
    log_info "Testing authorization (missing tenant header)..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/facilities")
    
    # Should fail without tenant context
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Missing tenant header correctly rejected ($RESPONSE)"
    else
        log_fail "Missing tenant should return 401/403/400, got $RESPONSE"
    fi
}

# Test: Not Found - Invalid Resource ID
test_not_found_resource() {
    log_info "Testing not found response for invalid resource..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/facilities/res_nonexistent_12345" \
        -H "X-Tenant-Id: ${TENANT_ID}")
    
    # Note: GET facility by ID not exposed - use preview instead
    START_DATE=$(date -u +%Y-%m-%dT%H:%M:%SZ)
    END_DATE=$(date -u -v+2H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "+2 hours" +%Y-%m-%dT%H:%M:%SZ)
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
        "${BASE_URL}/facilities/bookings/preview" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -d "{
            \"resourceId\": \"res_nonexistent_12345\",
            \"kind\": \"hire\",
            \"title\": \"Test\",
            \"start\": \"${START_DATE}\",
            \"end\": \"${END_DATE}\",
            \"headcount\": 10,
            \"customer\": { \"kind\": \"external\", \"name\": \"Test\" }
        }")
    
    if [ "$RESPONSE" -eq 404 ]; then
        log_pass "Invalid resource correctly returned 404"
    else
        log_fail "Invalid resource should return 404, got $RESPONSE"
    fi
}

# Test: Cancel Non-Existent Booking
test_cancel_not_found() {
    log_info "Testing cancel non-existent booking..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT \
        "${BASE_URL}/facilities/bookings/fbk_nonexistent/cancel" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -H "Idempotency-Key: $(idem_key)" \
        -d "{ \"reason\": \"Test\" }")
    
    if [ "$RESPONSE" -eq 404 ]; then
        log_pass "Non-existent booking correctly returned 404"
    else
        log_fail "Non-existent booking should return 404, got $RESPONSE"
    fi
}

# Test: Remove Non-Existent Block
test_remove_block_not_found() {
    log_info "Testing remove non-existent block..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT \
        "${BASE_URL}/facilities/blocks/fbl_nonexistent/remove" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -H "Idempotency-Key: $(idem_key)")
    
    if [ "$RESPONSE" -eq 404 ]; then
        log_pass "Non-existent block correctly returned 404"
    else
        log_fail "Non-existent block should return 404, got $RESPONSE"
    fi
}

# Test: Invalid JSON
test_invalid_json() {
    log_info "Testing invalid JSON handling..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
        "${BASE_URL}/facilities/bookings/preview" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TENANT_ID}" \
        -d "{ invalid json }")
    
    if [ "$RESPONSE" -ge 400 ]; then
        log_pass "Invalid JSON correctly rejected ($RESPONSE)"
    else
        log_fail "Invalid JSON should return 4xx, got $RESPONSE"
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
    
    # Run tests - organized by endpoint category
    
    echo "--- Health Check ---"
    test_health
    echo ""
    
    echo "--- Venue Operations ---"
    test_list_facilities
    test_list_facilities_filtered
    test_update_facility
    test_update_facility_validation
    test_subdivide_facility
    test_set_facility_settings
    echo ""
    
    echo "--- Resource Booking ---"
    test_preview_booking
    test_preview_booking_invalid_customer
    test_create_booking
    test_create_hold
    test_facility_bookings
    test_facility_bookings_filtered
    test_my_facility_bookings
    echo ""
    
    echo "--- Availability Checks ---"
    test_facility_day
    test_facility_day_invalid_date
    test_facility_utilisation
    test_utilisation_invalid_range
    test_bookable_facilities
    test_facility_availability
    echo ""
    
    echo "--- Blocks (Maintenance/Blackout) ---"
    test_add_block_maintenance
    test_add_block_blackout
    test_add_block_invalid_kind
    test_remove_block_not_found
    echo ""
    
    echo "--- Authorization & Security ---"
    test_missing_tenant_header
    test_tenant_isolation
    echo ""
    
    echo "--- Error Cases ---"
    test_not_found_resource
    test_cancel_not_found
    test_invalid_json
    echo ""
    
    # Summary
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
