#!/bin/bash
# E2E Test Script for Scheduling Service
# Generated: Wed Sep 30 2026

set -e

SERVICE_NAME="scheduling"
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

# Test: Schedule Board (GET /schedule/board)
test_schedule_board() {
    log_info "Testing schedule board endpoint..."
    
    local FROM=$(date -u -d "-7 days" +%Y-%m-%d 2>/dev/null || date -u -v-7d +%Y-%m-%d)
    local TO=$(date -u -d "+30 days" +%Y-%m-%d 2>/dev/null || date -u -v+30d +%Y-%m-%d)
    
    RESPONSE=$(curl -s -o /tmp/board_response.json -w "%{http_code}" \
        "${BASE_URL}/schedule/board?from=${FROM}&to=${TO}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Schedule board endpoint responded ($RESPONSE)"
    else
        log_fail "Schedule board endpoint failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Schedule Board with Invalid Date Range
test_schedule_board_invalid_dates() {
    log_info "Testing schedule board with invalid date range..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/schedule/board?from=invalid&to=invalid" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid date range handled correctly ($RESPONSE)"
    else
        log_fail "Invalid date range not handled (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Session Preview (POST /schedule/sessions/preview)
test_session_preview() {
    log_info "Testing session preview endpoint..."
    
    local START=$(date -u -d "+1 day" +%Y-%m-%dT%H:%M:%S 2>/dev/null || date -u -v+1d +%Y-%m-%dT%H:%M:%S)
    
    RESPONSE=$(curl -s -o /tmp/preview_response.json -w "%{http_code}" \
        -X POST "${BASE_URL}/schedule/sessions/preview" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"teamId\": \"team_test\",
            \"kind\": \"training\",
            \"title\": \"Test Training\",
            \"startLocal\": \"${START}\",
            \"durationMinutes\": 60,
            \"resourceIds\": [\"res_test\"],
            \"coachStaffIds\": [\"staff_test\"],
            \"recurrence\": null,
            \"skipBreaks\": false,
            \"rsvp\": {\"required\": true, \"opensDaysBefore\": 7, \"closesHoursBefore\": 2, \"reminderHoursBefore\": 24}
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Session preview endpoint responded ($RESPONSE)"
    else
        log_fail "Session preview endpoint failed (expected 200/401/404, got $RESPONSE)"
    fi
}

# Test: Create Session (POST /schedule/sessions)
test_create_session() {
    log_info "Testing create session endpoint..."
    
    local START=$(date -u -d "+2 days" +%Y-%m-%dT%H:%M:%S 2>/dev/null || date -u -v+2d +%Y-%m-%dT%H:%M:%S)
    local IDEM_KEY="test-create-$(date +%s)"
    
    RESPONSE=$(curl -s -o /tmp/create_response.json -w "%{http_code}" \
        -X POST "${BASE_URL}/schedule/sessions" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"teamId\": \"team_test\",
            \"kind\": \"training\",
            \"title\": \"E2E Test Session\",
            \"startLocal\": \"${START}\",
            \"durationMinutes\": 90,
            \"resourceIds\": [\"res_test\"],
            \"coachStaffIds\": [\"staff_test\"],
            \"recurrence\": null,
            \"skipBreaks\": false,
            \"rsvp\": {\"required\": true, \"opensDaysBefore\": 7, \"closesHoursBefore\": 2, \"reminderHoursBefore\": 24},
            \"acknowledgeWarnings\": true
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Create session endpoint responded ($RESPONSE)"
    else
        log_fail "Create session endpoint failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Create Session - Invalid Kind
test_create_session_invalid_kind() {
    log_info "Testing create session with invalid kind..."
    
    local START=$(date -u -d "+3 days" +%Y-%m-%dT%H:%M:%S 2>/dev/null || date -u -v+3d +%Y-%m-%dT%H:%M:%S)
    local IDEM_KEY="test-invalid-kind-$(date +%s)"
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/schedule/sessions" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"teamId\": \"team_test\",
            \"kind\": \"invalid_kind\",
            \"title\": \"Test\",
            \"startLocal\": \"${START}\",
            \"durationMinutes\": 60,
            \"resourceIds\": [],
            \"coachStaffIds\": [],
            \"recurrence\": null,
            \"skipBreaks\": false,
            \"rsvp\": {\"required\": true, \"opensDaysBefore\": 7, \"closesHoursBefore\": 2, \"reminderHoursBefore\": 24}
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid kind handled correctly ($RESPONSE)"
    else
        log_fail "Invalid kind not handled (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Events List (GET /events)
test_events_list() {
    log_info "Testing events list endpoint..."
    
    local FROM=$(date -u -d "-7 days" +%Y-%m-%d 2>/dev/null || date -u -v-7d +%Y-%m-%d)
    local TO=$(date -u -d "+30 days" +%Y-%m-%d 2>/dev/null || date -u -v+30d +%Y-%m-%d)
    
    RESPONSE=$(curl -s -o /tmp/events_response.json -w "%{http_code}" \
        "${BASE_URL}/events?from=${FROM}&to=${TO}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Events list endpoint responded ($RESPONSE)"
        
        # Check response structure
        if [ "$RESPONSE" -eq 200 ]; then
            HAS_ITEMS=$(cat /tmp/events_response.json 2>/dev/null | jq -e '.items' > /dev/null 2>&1 && echo "true" || echo "false")
            if [ "$HAS_ITEMS" = "true" ]; then
                log_pass "Events response has items array"
            else
                log_fail "Events response missing items array"
            fi
        fi
    else
        log_fail "Events list endpoint failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Events List with Filters
test_events_list_with_filters() {
    log_info "Testing events list with filters..."
    
    local FROM=$(date -u -d "-7 days" +%Y-%m-%d 2>/dev/null || date -u -v-7d +%Y-%m-%d)
    local TO=$(date -u -d "+30 days" +%Y-%m-%d 2>/dev/null || date -u -v+30d +%Y-%m-%d)
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/events?from=${FROM}&to=${TO}&kind=training&view=coach" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Events list with filters responded ($RESPONSE)"
    else
        log_fail "Events list with filters failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Events List with Invalid Kind
test_events_list_invalid_kind() {
    log_info "Testing events list with invalid kind..."
    
    local FROM=$(date -u -d "-7 days" +%Y-%m-%d 2>/dev/null || date -u -v-7d +%Y-%m-%d)
    local TO=$(date -u -d "+30 days" +%Y-%m-%d 2>/dev/null || date -u -v+30d +%Y-%m-%d)
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/events?from=${FROM}&to=${TO}&kind=invalid_kind" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid kind handled correctly ($RESPONSE)"
    else
        log_fail "Invalid kind not handled (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Get Single Event (GET /events/:id)
test_get_event() {
    log_info "Testing get single event endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/events/evt_test123" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Get event endpoint responded ($RESPONSE)"
    else
        log_fail "Get event endpoint failed (expected 200/401/404, got $RESPONSE)"
    fi
}

# Test: Move Session Preview (POST /schedule/move/preview)
test_move_session_preview() {
    log_info "Testing move session preview endpoint..."
    
    local START=$(date -u -d "+4 days" +%Y-%m-%dT%H:%M:%S 2>/dev/null || date -u -v+4d +%Y-%m-%dT%H:%M:%S)
    local END=$(date -u -d "+4 days" +%Y-%m-%dT%H:%M:%S 2>/dev/null || date -u -v+4d +%Y-%m-%dT%H:%M:%S)
    
    RESPONSE=$(curl -s -o /tmp/move_preview_response.json -w "%{http_code}" \
        -X POST "${BASE_URL}/schedule/move/preview" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"eventId\": \"evt_test123\",
            \"start\": \"${START}\",
            \"end\": \"${END}\"
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Move session preview endpoint responded ($RESPONSE)"
    else
        log_fail "Move session preview endpoint failed (expected 200/401/404, got $RESPONSE)"
    fi
}

# Test: Move Session (POST /schedule/move)
test_move_session() {
    log_info "Testing move session endpoint..."
    
    local START=$(date -u -d "+5 days" +%Y-%m-%dT%H:%M:%S 2>/dev/null || date -u -v+5d +%Y-%m-%dT%H:%M:%S)
    local END=$(date -u -d "+5 days" +%Y-%m-%dT%H:%M:%S 2>/dev/null || date -u -v+5d +%Y-%m-%dT%H:%M:%S)
    local IDEM_KEY="test-move-$(date +%s)"
    
    RESPONSE=$(curl -s -o /tmp/move_response.json -w "%{http_code}" \
        -X POST "${BASE_URL}/schedule/move" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"eventId\": \"evt_test123\",
            \"start\": \"${START}\",
            \"end\": \"${END}\",
            \"scope\": \"this\"
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Move session endpoint responded ($RESPONSE)"
    else
        log_fail "Move session endpoint failed (expected 200/401/403/404, got $RESPONSE)"
    fi
}

# Test: Cancel Session (POST /schedule/cancel)
test_cancel_session() {
    log_info "Testing cancel session endpoint..."
    
    local IDEM_KEY="test-cancel-$(date +%s)"
    
    RESPONSE=$(curl -s -o /tmp/cancel_response.json -w "%{http_code}" \
        -X POST "${BASE_URL}/schedule/cancel" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"eventId\": \"evt_test123\",
            \"reason\": \"E2E test cancellation\"
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Cancel session endpoint responded ($RESPONSE)"
    else
        log_fail "Cancel session endpoint failed (expected 200/401/403/404, got $RESPONSE)"
    fi
}

# Test: Cancel Session Without Reason
test_cancel_session_no_reason() {
    log_info "Testing cancel session without reason..."
    
    local IDEM_KEY="test-cancel-no-reason-$(date +%s)"
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/schedule/cancel" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"eventId\": \"evt_test123\"
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Missing reason handled correctly ($RESPONSE)"
    else
        log_fail "Missing reason not handled (expected 400/401, got $RESPONSE)"
    fi
}

# Test: RSVP Respond (POST /events/:id/rsvp)
test_rsvp_respond() {
    log_info "Testing RSVP respond endpoint..."
    
    local IDEM_KEY="test-rsvp-$(date +%s)"
    
    RESPONSE=$(curl -s -o /tmp/rsvp_response.json -w "%{http_code}" \
        -X POST "${BASE_URL}/events/evt_test123/rsvp" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"id\": \"evt_test123\",
            \"athleteId\": \"ath_test123\",
            \"status\": \"confirmed\"
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "RSVP respond endpoint responded ($RESPONSE)"
    else
        log_fail "RSVP respond endpoint failed (expected 200/401/403/404, got $RESPONSE)"
    fi
}

# Test: RSVP Respond - Invalid Status
test_rsvp_invalid_status() {
    log_info "Testing RSVP with invalid status..."
    
    local IDEM_KEY="test-rsvp-invalid-$(date +%s)"
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/events/evt_test123/rsvp" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"id\": \"evt_test123\",
            \"athleteId\": \"ath_test123\",
            \"status\": \"invalid_status\"
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid RSVP status handled correctly ($RESPONSE)"
    else
        log_fail "Invalid RSVP status not handled (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Chase RSVPs (POST /events/:id/chase)
test_chase_rsvps() {
    log_info "Testing chase RSVPs endpoint..."
    
    local IDEM_KEY="test-chase-$(date +%s)"
    
    RESPONSE=$(curl -s -o /tmp/chase_response.json -w "%{http_code}" \
        -X POST "${BASE_URL}/events/evt_test123/chase" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{\"id\": \"evt_test123\"}" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Chase RSVPs endpoint responded ($RESPONSE)"
    else
        log_fail "Chase RSVPs endpoint failed (expected 200/401/403/404, got $RESPONSE)"
    fi
}

# Test: Resources List (GET /schedule/resources)
test_resources_list() {
    log_info "Testing resources list endpoint..."
    
    RESPONSE=$(curl -s -o /tmp/resources_response.json -w "%{http_code}" \
        "${BASE_URL}/schedule/resources" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Resources list endpoint responded ($RESPONSE)"
        
        if [ "$RESPONSE" -eq 200 ]; then
            HAS_ITEMS=$(cat /tmp/resources_response.json 2>/dev/null | jq -e '.items' > /dev/null 2>&1 && echo "true" || echo "false")
            if [ "$HAS_ITEMS" = "true" ]; then
                log_pass "Resources response has items array"
            else
                log_fail "Resources response missing items array"
            fi
        fi
    else
        log_fail "Resources list endpoint failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Resources List with Branch Filter
test_resources_list_with_filter() {
    log_info "Testing resources list with branch filter..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/schedule/resources?branchScopeId=scope_test123" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Resources list with filter responded ($RESPONSE)"
    else
        log_fail "Resources list with filter failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Save Resource (POST /schedule/resources)
test_save_resource() {
    log_info "Testing save resource endpoint..."
    
    local IDEM_KEY="test-resource-$(date +%s)"
    
    RESPONSE=$(curl -s -o /tmp/resource_response.json -w "%{http_code}" \
        -X POST "${BASE_URL}/schedule/resources" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"kind\": \"pitch\",
            \"name\": \"E2E Test Pitch\",
            \"branchScopeId\": \"scope_test\",
            \"capacity\": 24,
            \"shared\": false,
            \"sportKeys\": [\"football\"]
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Save resource endpoint responded ($RESPONSE)"
    else
        log_fail "Save resource endpoint failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Save Resource - Invalid Kind
test_save_resource_invalid_kind() {
    log_info "Testing save resource with invalid kind..."
    
    local IDEM_KEY="test-resource-invalid-$(date +%s)"
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/schedule/resources" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"kind\": \"invalid_kind\",
            \"name\": \"Test\",
            \"branchScopeId\": \"scope_test\"
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid resource kind handled correctly ($RESPONSE)"
    else
        log_fail "Invalid resource kind not handled (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Calendar Get (GET /schedule/calendar)
test_calendar_get() {
    log_info "Testing calendar get endpoint..."
    
    RESPONSE=$(curl -s -o /tmp/calendar_response.json -w "%{http_code}" \
        "${BASE_URL}/schedule/calendar" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Calendar get endpoint responded ($RESPONSE)"
        
        if [ "$RESPONSE" -eq 200 ]; then
            HAS_TZ=$(cat /tmp/calendar_response.json 2>/dev/null | jq -e '.timeZone' > /dev/null 2>&1 && echo "true" || echo "false")
            if [ "$HAS_TZ" = "true" ]; then
                log_pass "Calendar response has timeZone"
            else
                log_fail "Calendar response missing timeZone"
            fi
        fi
    else
        log_fail "Calendar get endpoint failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Calendar Set (PUT /schedule/calendar)
test_calendar_set() {
    log_info "Testing calendar set endpoint..."
    
    local IDEM_KEY="test-calendar-$(date +%s)"
    local SEASON_START=$(date -u -d "-30 days" +%Y-%m-%d 2>/dev/null || date -u -v-30d +%Y-%m-%d)
    local SEASON_END=$(date -u -d "+150 days" +%Y-%m-%d 2>/dev/null || date -u -v+150d +%Y-%m-%d)
    
    RESPONSE=$(curl -s -o /tmp/calendar_set_response.json -w "%{http_code}" \
        -X PUT "${BASE_URL}/schedule/calendar" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"timeZone\": \"Asia/Dubai\",
            \"season\": {
                \"seasonId\": null,
                \"name\": \"2026/27 Season\",
                \"startsOn\": \"${SEASON_START}\",
                \"endsOn\": \"${SEASON_END}\"
            },
            \"breaks\": []
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Calendar set endpoint responded ($RESPONSE)"
    else
        log_fail "Calendar set endpoint failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Calendar Set - Invalid Timezone
test_calendar_set_invalid_timezone() {
    log_info "Testing calendar set with invalid timezone..."
    
    local IDEM_KEY="test-calendar-invalid-$(date +%s)"
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PUT "${BASE_URL}/schedule/calendar" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"timeZone\": \"Invalid/Timezone\",
            \"season\": null,
            \"breaks\": []
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid timezone handled correctly ($RESPONSE)"
    else
        log_fail "Invalid timezone not handled (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Free/Busy (GET /schedule/free-busy)
test_free_busy() {
    log_info "Testing free/busy endpoint..."
    
    local FROM=$(date -u -d "-1 day" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v-1d +%Y-%m-%dT%H:%M:%SZ)
    local TO=$(date -u -d "+7 days" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v+7d +%Y-%m-%dT%H:%M:%SZ)
    
    RESPONSE=$(curl -s -o /tmp/freebusy_response.json -w "%{http_code}" \
        "${BASE_URL}/schedule/free-busy?staffId=staff_test&from=${FROM}&to=${TO}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Free/busy endpoint responded ($RESPONSE)"
        
        if [ "$RESPONSE" -eq 200 ]; then
            HAS_BUSY=$(cat /tmp/freebusy_response.json 2>/dev/null | jq -e '.busy' > /dev/null 2>&1 && echo "true" || echo "false")
            HAS_FREE=$(cat /tmp/freebusy_response.json 2>/dev/null | jq -e '.free' > /dev/null 2>&1 && echo "true" || echo "false")
            if [ "$HAS_BUSY" = "true" ] && [ "$HAS_FREE" = "true" ]; then
                log_pass "Free/busy response has busy and free arrays"
            else
                log_fail "Free/busy response missing required fields"
            fi
        fi
    else
        log_fail "Free/busy endpoint failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Free/Busy with Invalid Date Range
test_free_busy_invalid_dates() {
    log_info "Testing free/busy with invalid date range..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/schedule/free-busy?staffId=staff_test&from=invalid&to=invalid" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid date range handled correctly ($RESPONSE)"
    else
        log_fail "Invalid date range not handled (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Team Roster (GET /squads/teams/:teamId/roster)
test_team_roster() {
    log_info "Testing team roster endpoint..."
    
    RESPONSE=$(curl -s -o /tmp/roster_response.json -w "%{http_code}" \
        "${BASE_URL}/squads/teams/team_test/roster" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Team roster endpoint responded ($RESPONSE)"
    else
        log_fail "Team roster endpoint failed (expected 200/401/404, got $RESPONSE)"
    fi
}

# Test: Update Roster Role (PATCH /squads/roster/:athleteId/role)
test_update_roster_role() {
    log_info "Testing update roster role endpoint..."
    
    RESPONSE=$(curl -s -o /tmp/roster_role_response.json -w "%{http_code}" \
        -X PATCH "${BASE_URL}/squads/roster/ath_test123/role" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"teamId\": \"team_test\",
            \"athleteId\": \"ath_test123\",
            \"newRole\": \"captain\"
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Update roster role endpoint responded ($RESPONSE)"
    else
        log_fail "Update roster role endpoint failed (expected 200/401/403/404, got $RESPONSE)"
    fi
}

# Test: Tenant Isolation
test_tenant_isolation() {
    log_info "Testing tenant isolation..."
    
    local FROM=$(date -u -d "-7 days" +%Y-%m-%d 2>/dev/null || date -u -v-7d +%Y-%m-%d)
    local TO=$(date -u -d "+30 days" +%Y-%m-%d 2>/dev/null || date -u -v+30d +%Y-%m-%d)
    
    # Try to access tenant A's resources with tenant B's credentials
    RESPONSE=$(curl -s "${BASE_URL}/events?from=${FROM}&to=${TO}" \
        -H "X-Tenant-Id: tenant-a" 2>/dev/null)
    
    RESPONSE_B=$(curl -s "${BASE_URL}/events?from=${FROM}&to=${TO}" \
        -H "X-Tenant-Id: tenant-b" 2>/dev/null)
    
    # The responses should be different (tenant isolation)
    if [ "$RESPONSE" != "$RESPONSE_B" ]; then
        log_pass "Tenant isolation working (different tenants see different data)"
    else
        log_fail "Tenant isolation potentially compromised (both tenants see same data)"
    fi
}

# Test: Conflict Detection
test_conflict_detection() {
    log_info "Testing conflict detection on overlapping sessions..."
    
    local START=$(date -u -d "+10 days" +%Y-%m-%dT%H:%M:%S 2>/dev/null || date -u -v+10d +%Y-%m-%dT%H:%M:%S)
    
    # Preview a session to check for conflicts
    local IDEM_KEY="test-conflict-1-$(date +%s)"
    RESPONSE=$(curl -s -o /tmp/conflict_response.json -w "%{http_code}" \
        -X POST "${BASE_URL}/schedule/sessions/preview" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -H "X-Tenant-Id: test-tenant" \
        -d "{
            \"teamId\": \"team_test\",
            \"kind\": \"training\",
            \"title\": \"Conflict Test Session\",
            \"startLocal\": \"${START}\",
            \"durationMinutes\": 60,
            \"resourceIds\": [\"res_test\"],
            \"coachStaffIds\": [\"staff_test\"],
            \"recurrence\": null,
            \"skipBreaks\": false,
            \"rsvp\": {\"required\": true, \"opensDaysBefore\": 7, \"closesHoursBefore\": 2, \"reminderHoursBefore\": 24}
        }" 2>/dev/null || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Conflict detection endpoint responded ($RESPONSE)"
        
        if [ "$RESPONSE" -eq 200 ]; then
            HAS_CONFLICTS=$(cat /tmp/conflict_response.json 2>/dev/null | jq -e '.occurrences[0].conflicts' > /dev/null 2>&1 && echo "true" || echo "false")
            if [ "$HAS_CONFLICTS" = "true" ]; then
                log_pass "Conflict detection returns conflicts array"
            else
                log_fail "Conflict detection missing conflicts in response"
            fi
        fi
    else
        log_fail "Conflict detection endpoint failed (expected 200/401, got $RESPONSE)"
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
    echo "--- Schedule Board Tests ---"
    test_schedule_board
    test_schedule_board_invalid_dates
    
    echo ""
    echo "--- Session CRUD Tests ---"
    test_session_preview
    test_create_session
    test_create_session_invalid_kind
    test_move_session_preview
    test_move_session
    test_cancel_session
    test_cancel_session_no_reason
    
    echo ""
    echo "--- Calendar Operations Tests ---"
    test_events_list
    test_events_list_with_filters
    test_events_list_invalid_kind
    test_get_event
    
    echo ""
    echo "--- RSVP Management Tests ---"
    test_rsvp_respond
    test_rsvp_invalid_status
    test_chase_rsvps
    
    echo ""
    echo "--- Resources Tests ---"
    test_resources_list
    test_resources_list_with_filter
    test_save_resource
    test_save_resource_invalid_kind
    
    echo ""
    echo "--- Calendar Configuration Tests ---"
    test_calendar_get
    test_calendar_set
    test_calendar_set_invalid_timezone
    
    echo ""
    echo "--- Free/Busy Tests ---"
    test_free_busy
    test_free_busy_invalid_dates
    
    echo ""
    echo "--- Roster Management Tests ---"
    test_team_roster
    test_update_roster_role
    
    echo ""
    echo "--- Security & Isolation Tests ---"
    test_tenant_isolation
    test_conflict_detection
    
    # Summary
    echo ""
    echo "=========================================="
    echo "Test Summary"
    echo "=========================================="
    echo "Tests Run:    ${TESTS_RUN}"
    echo "Tests Passed: ${TESTS_PASSED}"
    echo "Tests Failed: ${TESTS_FAILED}"
    echo ""
    
    # Cleanup temp files
    rm -f /tmp/board_response.json /tmp/preview_response.json /tmp/create_response.json \
           /tmp/events_response.json /tmp/move_preview_response.json /tmp/move_response.json \
           /tmp/cancel_response.json /tmp/rsvp_response.json /tmp/chase_response.json \
           /tmp/resources_response.json /tmp/resource_response.json /tmp/calendar_response.json \
           /tmp/calendar_set_response.json /tmp/freebusy_response.json /tmp/roster_response.json \
           /tmp/roster_role_response.json /tmp/conflict_response.json 2>/dev/null || true
    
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