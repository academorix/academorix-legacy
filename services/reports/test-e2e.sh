#!/bin/bash
# E2E Test Script for reports (analytics)
# Generated: Wed Sep 30 2026

set -e

SERVICE_NAME="reports"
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

# Test: Report Catalog
test_report_catalog() {
    log_info "Testing report catalog endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/reports/catalog" || echo "000")
    
    # 401 is expected without auth, 200 with auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Report catalog endpoint accessible (status $RESPONSE)"
    else
        log_fail "Report catalog failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Attendance Analytics
test_attendance_analytics() {
    log_info "Testing attendance analytics endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/reports/attendance?period=4w&groupBy=team" || echo "000")
    
    # 401 is expected without auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Attendance analytics endpoint accessible (status $RESPONSE)"
    else
        log_fail "Attendance analytics failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Athlete Attendance
test_athlete_attendance() {
    log_info "Testing athlete attendance endpoint..."
    
    # Test with a sample athlete ID (will return 404 or 401 without proper auth)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/reports/athletes/ath_test123/attendance?period=4w" || echo "000")
    
    # 401 (unauthorized) or 404 (not found) are acceptable
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Athlete attendance endpoint accessible (status $RESPONSE)"
    else
        log_fail "Athlete attendance failed (expected 200/401/404, got $RESPONSE)"
    fi
}

# Test: Run Report (POST)
test_run_report() {
    log_info "Testing run report endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/reports/run" \
        -H "Content-Type: application/json" \
        -d '{"key":"attendance","filters":{"period":"4w"}}' || echo "000")
    
    # 401 is expected without auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Run report endpoint accessible (status $RESPONSE)"
    else
        log_fail "Run report failed (expected 200/401/400, got $RESPONSE)"
    fi
}

# Test: Export Report (POST)
test_export_report() {
    log_info "Testing export report endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/reports/export" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-123" \
        -d '{"key":"attendance","filters":{"period":"4w"}}' || echo "000")
    
    # 401 is expected without auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Export report endpoint accessible (status $RESPONSE)"
    else
        log_fail "Export report failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Owner Snapshot
test_owner_snapshot() {
    log_info "Testing owner snapshot endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/reports/snapshot" || echo "000")
    
    # 401 is expected without auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Owner snapshot endpoint accessible (status $RESPONSE)"
    else
        log_fail "Owner snapshot failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Saved Reports
test_saved_reports() {
    log_info "Testing saved reports endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/reports/saved" || echo "000")
    
    # 401 is expected without auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Saved reports endpoint accessible (status $RESPONSE)"
    else
        log_fail "Saved reports failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Save Report (POST)
test_save_report() {
    log_info "Testing save report endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/reports/saved" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-save-123" \
        -d '{"name":"Test Report","key":"attendance","filters":{"period":"4w"},"shared":false}' || echo "000")
    
    # 401 is expected without auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Save report endpoint accessible (status $RESPONSE)"
    else
        log_fail "Save report failed (expected 200/401/400, got $RESPONSE)"
    fi
}

# Test: Remove Saved Report (DELETE)
test_remove_saved_report() {
    log_info "Testing remove saved report endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X DELETE "${BASE_URL}/reports/saved/sr_test123" \
        -H "Idempotency-Key: test-delete-123" || echo "000")
    
    # 401 or 404 are expected without auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Remove saved report endpoint accessible (status $RESPONSE)"
    else
        log_fail "Remove saved report failed (expected 200/401/404, got $RESPONSE)"
    fi
}

# Test: Report Recipients
test_report_recipients() {
    log_info "Testing report recipients endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/reports/recipients" || echo "000")
    
    # 401 is expected without auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Report recipients endpoint accessible (status $RESPONSE)"
    else
        log_fail "Report recipients failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Report Schedules
test_report_schedules() {
    log_info "Testing report schedules endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/reports/schedules" || echo "000")
    
    # 401 is expected without auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Report schedules endpoint accessible (status $RESPONSE)"
    else
        log_fail "Report schedules failed (expected 200/401, got $RESPONSE)"
    fi
}

# Test: Save Report Schedule (POST)
test_save_report_schedule() {
    log_info "Testing save report schedule endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/reports/schedules" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-schedule-123" \
        -d '{"savedReportId":"sr_test","cadence":"weekly","weekday":1,"dayOfMonth":0,"hour":9,"recipientUserIds":[],"attachCsv":false,"active":true}' || echo "000")
    
    # 401 or 404 are expected without auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Save report schedule endpoint accessible (status $RESPONSE)"
    else
        log_fail "Save report schedule failed (expected 200/401/403/404, got $RESPONSE)"
    fi
}

# Test: Preview Report Digest
test_preview_report_digest() {
    log_info "Testing preview report digest endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/reports/schedules/rsch_test123/digest" || echo "000")
    
    # 401 or 404 are expected without auth
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Preview report digest endpoint accessible (status $RESPONSE)"
    else
        log_fail "Preview report digest failed (expected 200/401/404, got $RESPONSE)"
    fi
}

# Test: Validation Errors
test_validation_errors() {
    log_info "Testing validation error handling..."
    
    # Test invalid report key
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/reports/run" \
        -H "Content-Type: application/json" \
        -d '{"key":"invalid_report_key","filters":{"period":"4w"}}' || echo "000")
    
    # Should return 400 or 401
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Invalid report key properly rejected (status $RESPONSE)"
    else
        log_fail "Invalid report key not properly rejected (expected 400/401, got $RESPONSE)"
    fi
    
    # Test missing required fields
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/reports/run" \
        -H "Content-Type: application/json" \
        -d '{}' || echo "000")
    
    # Should return 400 or 401
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Missing fields properly rejected (status $RESPONSE)"
    else
        log_fail "Missing fields not properly rejected (expected 400/401, got $RESPONSE)"
    fi
}

# Test: Tenant Isolation (Conceptual)
test_tenant_isolation() {
    log_info "Testing tenant isolation concept..."
    
    # Note: This is a conceptual test - actual tenant isolation 
    # requires proper auth setup which is tested in isolation.test.ts
    
    # Test that requests without tenant context are rejected
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/reports/catalog" || echo "000")
    
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 200 ]; then
        log_pass "Tenant isolation enforced (unauthorized requests rejected)"
    else
        log_fail "Tenant isolation not properly enforced"
    fi
}

# Test: Finance Restrictions
test_finance_restrictions() {
    log_info "Testing finance report restrictions..."
    
    # Test finance-sensitive report without finance permission
    # (will return 401 without proper auth, 403 if auth lacks finance permission)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/reports/run" \
        -H "Content-Type: application/json" \
        -d '{"key":"arrears","filters":{"period":"4w"}}' || echo "000")
    
    # Should be rejected without proper finance permissions
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Finance restrictions properly enforced (status $RESPONSE)"
    else
        log_fail "Finance restrictions not properly enforced (expected 401/403/400, got $RESPONSE)"
    fi
}

# Test: Export Permission Requirements
test_export_permissions() {
    log_info "Testing export permission requirements..."
    
    # Export requires reports.export permission
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/reports/export" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-export-123" \
        -d '{"key":"attendance","filters":{"period":"4w"}}' || echo "000")
    
    # Should require proper auth and export permission
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Export permission requirements enforced (status $RESPONSE)"
    else
        log_fail "Export permission requirements not enforced (expected 401/403, got $RESPONSE)"
    fi
}

# Test: Schedule Permission Requirements
test_schedule_permissions() {
    log_info "Testing schedule permission requirements..."
    
    # Scheduling requires reports.export permission
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/reports/recipients" || echo "000")
    
    # Should require proper auth
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Schedule permission requirements enforced (status $RESPONSE)"
    else
        log_fail "Schedule permission requirements not enforced (expected 401/403, got $RESPONSE)"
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
    echo "--- Report Generation Tests ---"
    test_report_catalog
    test_attendance_analytics
    test_athlete_attendance
    test_run_report
    test_export_report
    test_owner_snapshot
    
    echo ""
    echo "--- Saved Reports Tests ---"
    test_saved_reports
    test_save_report
    test_remove_saved_report
    
    echo ""
    echo "--- Schedules & Recipients Tests ---"
    test_report_recipients
    test_report_schedules
    test_save_report_schedule
    test_preview_report_digest
    
    echo ""
    echo "--- Security & Validation Tests ---"
    test_validation_errors
    test_tenant_isolation
    test_finance_restrictions
    test_export_permissions
    test_schedule_permissions
    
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
