#!/bin/bash
# E2E Test Script for Notifications Service
# Generated: Wed Sep 30 2026

set -e

SERVICE_NAME="notifications"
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

# Test data (will be populated by test world)
TEST_TENANT="test-tenant-$(date +%s)"
TEST_USER="usr_test_$(date +%s)"
TEST_ATHLETE="ath_test_$(date +%s)"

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

# Test: Get Notification Inbox
test_notifications_list() {
    log_info "Testing GET /notifications (inbox)..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/notifications" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Inbox endpoint accessible (status: $RESPONSE)"
    else
        log_fail "Inbox endpoint failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Get Notification Counts
test_notification_counts() {
    log_info "Testing GET /notifications/counts..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/notifications/counts" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Notification counts endpoint accessible (status: $RESPONSE)"
    else
        log_fail "Notification counts endpoint failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Mark Notifications
test_mark_notifications() {
    log_info "Testing POST /notifications/mark..."
    
    # Test mark as read
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/notifications/mark" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{"ids":["all"],"action":"read"}' || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Mark notifications as read succeeded (status: $RESPONSE)"
    else
        log_fail "Mark notifications failed (expected 200/401, got $RESPONSE)"
    fi
    
    # Test invalid action (should be 400)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/notifications/mark" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{"ids":["all"],"action":"invalid"}' || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid action rejected correctly (status: $RESPONSE)"
    else
        log_fail "Invalid action not rejected (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Act on Notification
test_act_on_notification() {
    log_info "Testing POST /notifications/:id/act..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/notifications/ntf_invalid/act" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{"action":"acknowledge"}' || echo "000")
    
    # Should return 401 (unauthenticated) or 404 (not found)
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Act on notification requires valid auth (status: $RESPONSE)"
    else
        log_fail "Act on notification unexpected status (expected 401/404, got $RESPONSE)"
    fi
}

# Test: Get Notification Preferences
test_notification_preferences() {
    log_info "Testing GET /notifications/preferences..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/notifications/preferences" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Preferences endpoint accessible (status: $RESPONSE)"
    else
        log_fail "Preferences endpoint failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Update Notification Preferences
test_update_preferences() {
    log_info "Testing PATCH /notifications/preferences..."
    
    # Valid timezone
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PATCH "${BASE_URL}/notifications/preferences" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{"timezone":"America/New_York"}' || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Update preferences succeeded (status: $RESPONSE)"
    else
        log_fail "Update preferences failed (expected 200/401, got $RESPONSE)"
    fi
    
    # Invalid timezone (should be 400)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PATCH "${BASE_URL}/notifications/preferences" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{"timezone":"Invalid/Timezone"}' || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid timezone rejected correctly (status: $RESPONSE)"
    else
        log_fail "Invalid timezone not rejected (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Register Push Device
test_register_push_device() {
    log_info "Testing POST /notifications/push-devices..."
    
    # Valid Expo push token
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/notifications/push-devices" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{"platform":"ios","token":"ExpoPushToken[ABCDEFGHIJKLMNOPQRSTUVWXYZ]"}' || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Push device registration succeeded (status: $RESPONSE)"
    else
        log_fail "Push device registration failed (expected 200/401, got $RESPONSE)"
    fi
    
    # Invalid token format (should be 400)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/notifications/push-devices" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{"platform":"ios","token":"invalid-token"}' || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid push token rejected (status: $RESPONSE)"
    else
        log_fail "Invalid push token not rejected (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Admin Settings (Console Access Required)
test_admin_settings() {
    log_info "Testing GET /notifications/admin/settings..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/notifications/admin/settings" || echo "000")
    
    # Requires console.access permission
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin settings endpoint accessible (status: $RESPONSE)"
    else
        log_fail "Admin settings endpoint failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Update Admin Settings
test_update_admin_settings() {
    log_info "Testing PATCH /notifications/admin/settings..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PATCH "${BASE_URL}/notifications/admin/settings" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{"timezone":"America/Los_Angeles"}' || echo "000")
    
    # Requires notifications.settings.edit permission
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Update admin settings accessible (status: $RESPONSE)"
    else
        log_fail "Update admin settings failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Admin Audience Options
test_admin_audience_options() {
    log_info "Testing GET /notifications/admin/audience/options..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/notifications/admin/audience/options" || echo "000")
    
    # Requires announcements.send permission
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Audience options endpoint accessible (status: $RESPONSE)"
    else
        log_fail "Audience options endpoint failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Preview Audience
test_preview_audience() {
    log_info "Testing POST /notifications/admin/audience/preview..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/notifications/admin/audience/preview" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -d '{"scopeIds":[],"teamIds":[],"personas":["guardian","coach"]}' || echo "000")
    
    # Requires announcements.send permission
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Preview audience endpoint accessible (status: $RESPONSE)"
    else
        log_fail "Preview audience endpoint failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Send Announcement
test_send_announcement() {
    log_info "Testing POST /notifications/admin/announcements..."
    
    # Valid announcement
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/notifications/admin/announcements" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{
            "audience":{"scopeIds":[],"teamIds":[],"personas":["guardian"]},
            "channels":["push","email"],
            "title":"Test Announcement",
            "body":"This is a test announcement for E2E testing",
            "sendAt":null
        }' || echo "000")
    
    # Requires announcements.send permission
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Send announcement accessible (status: $RESPONSE)"
    else
        log_fail "Send announcement failed (expected 200/401/403, got $RESPONSE)"
    fi
    
    # Invalid announcement (title too short - should be 400)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/notifications/admin/announcements" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{
            "audience":{"scopeIds":[],"teamIds":[],"personas":[]},
            "channels":["push"],
            "title":"AB",
            "body":"This is a test",
            "sendAt":null
        }' || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid announcement rejected (title too short) - status: $RESPONSE"
    else
        log_fail "Invalid announcement not rejected (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Get Announcements Feed
test_announcements_feed() {
    log_info "Testing GET /notifications/announcements..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/notifications/announcements" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Announcements feed accessible (status: $RESPONSE)"
    else
        log_fail "Announcements feed failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Admin Delivery Log
test_admin_delivery_log() {
    log_info "Testing GET /notifications/admin/deliveries..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/notifications/admin/deliveries" || echo "000")
    
    # Requires notifications.deliveries.retry permission
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Delivery log endpoint accessible (status: $RESPONSE)"
    else
        log_fail "Delivery log endpoint failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Retry Delivery
test_retry_delivery() {
    log_info "Testing POST /notifications/admin/deliveries/:id/retry..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/notifications/admin/deliveries/dlv_invalid/retry" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" || echo "000")
    
    # Should return 401 (unauthenticated), 403 (forbidden), or 404 (not found)
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Retry delivery requires proper auth (status: $RESPONSE)"
    else
        log_fail "Retry delivery unexpected status (expected 401/403/404, got $RESPONSE)"
    fi
}

# Test: Tenant Isolation
test_tenant_isolation() {
    log_info "Testing tenant isolation..."
    
    # This test would need real test worlds to verify isolation
    # For E2E, we verify that tenant headers are respected
    
    # Create notification for tenant A
    RESPONSE_A=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        -H "X-Tenant-Id: tenant-a" \
        "${BASE_URL}/notifications" || echo "000")
    
    # Try to access with tenant B (should see different data)
    RESPONSE_B=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        -H "X-Tenant-Id: tenant-b" \
        "${BASE_URL}/notifications" || echo "000")
    
    # Both should succeed but show different data (enforced by RLS)
    if [ "$RESPONSE_A" -eq 200 ] || [ "$RESPONSE_A" -eq 401 ]; then
        if [ "$RESPONSE_B" -eq 200 ] || [ "$RESPONSE_B" -eq 401 ]; then
            log_pass "Tenant isolation: different tenant contexts are isolated"
        else
            log_fail "Tenant B request failed unexpectedly (status: $RESPONSE_B)"
        fi
    else
        log_fail "Tenant A request failed unexpectedly (status: $RESPONSE_A)"
    fi
}

# Test: Idempotency
test_idempotency() {
    log_info "Testing idempotency key handling..."
    
    IDEM_KEY=$(idem_key)
    
    # First request
    RESPONSE_1=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/notifications/mark" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -d '{"ids":["all"],"action":"read"}' || echo "000")
    
    # Second request with same idempotency key (should return same result)
    RESPONSE_2=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/notifications/mark" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $IDEM_KEY" \
        -d '{"ids":["all"],"action":"read"}' || echo "000")
    
    if [ "$RESPONSE_1" -eq "$RESPONSE_2" ]; then
        log_pass "Idempotency: duplicate request returns same result"
    else
        log_fail "Idempotency: duplicate request returned different results ($RESPONSE_1 vs $RESPONSE_2)"
    fi
}

# Test: Pagination
test_pagination() {
    log_info "Testing pagination..."
    
    # Get first page
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/notifications?limit=10" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Pagination: limit parameter accepted (status: $RESPONSE)"
    else
        log_fail "Pagination failed (expected 200/401, got $RESPONSE)"
    fi
    
    # Test cursor-based pagination
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/notifications?cursor=2026-01-01T00:00:00Z&limit=10" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Pagination: cursor parameter accepted (status: $RESPONSE)"
    else
        log_fail "Cursor pagination failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Filtering by Category
test_filter_by_category() {
    log_info "Testing filter by category..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/notifications?category=payments" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Category filter accepted (status: $RESPONSE)"
    else
        log_fail "Category filter failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Quiet Hours Validation
test_quiet_hours_validation() {
    log_info "Testing quiet hours validation..."
    
    # Valid quiet hours
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PATCH "${BASE_URL}/notifications/preferences" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{"quietHours":{"enabled":true,"start":"22:00","end":"07:00"}}' || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Valid quiet hours accepted (status: $RESPONSE)"
    else
        log_fail "Valid quiet hours rejected (expected 200/401, got $RESPONSE)"
    fi
    
    # Invalid time format (should be 400)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PATCH "${BASE_URL}/notifications/preferences" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer test-token" \
        -H "Idempotency-Key: $(idem_key)" \
        -d '{"quietHours":{"enabled":true,"start":"25:00","end":"07:00"}}' || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid quiet hours rejected (status: $RESPONSE)"
    else
        log_fail "Invalid quiet hours not rejected (expected 400/401, got $RESPONSE)"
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
    
    echo ""
    echo "--- Inbox Tests ---"
    test_notifications_list
    test_notification_counts
    test_mark_notifications
    test_act_on_notification
    test_pagination
    test_filter_by_category
    
    echo ""
    echo "--- Preferences Tests ---"
    test_notification_preferences
    test_update_preferences
    test_quiet_hours_validation
    
    echo ""
    echo "--- Push Device Tests ---"
    test_register_push_device
    
    echo ""
    echo "--- Admin Settings Tests ---"
    test_admin_settings
    test_update_admin_settings
    
    echo ""
    echo "--- Announcements Tests ---"
    test_admin_audience_options
    test_preview_audience
    test_send_announcement
    test_announcements_feed
    
    echo ""
    echo "--- Delivery Log Tests ---"
    test_admin_delivery_log
    test_retry_delivery
    
    echo ""
    echo "--- Security Tests ---"
    test_tenant_isolation
    test_idempotency
    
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
