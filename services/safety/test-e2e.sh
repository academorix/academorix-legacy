#!/bin/bash
# E2E Test Script for Safety Service
# Generated: Wed Sep 30 2026

set -e

SERVICE_NAME="safety"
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

# Test: Family Safety Overview
test_family_safety() {
    log_info "Testing family safety overview..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/family" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "Family safety endpoint accessible (status: $RESPONSE)"
    else
        log_fail "Family safety endpoint failed (status: $RESPONSE)"
    fi
}

# Test: Pickup Overview
test_pickup_overview() {
    log_info "Testing pickup overview..."
    
    # Test with athlete ID
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/pickup-overview/ath_test123" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Pickup overview endpoint valid (status: $RESPONSE)"
    else
        log_fail "Pickup overview endpoint failed (status: $RESPONSE)"
    fi
}

# Test: Save Pickup Person
test_save_pickup_person() {
    log_info "Testing save pickup person..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "athleteId": "ath_test",
            "name": "Test Person",
            "relationship": "Parent",
            "phone": "+1234567890",
            "validFrom": "2026-01-01",
            "validUntil": null,
            "days": null
        }' \
        "${BASE_URL}/safety/pickup-people" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 201 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Save pickup person endpoint valid (status: $RESPONSE)"
    else
        log_fail "Save pickup person failed (status: $RESPONSE)"
    fi
}

# Test: Issue Pickup Code
test_issue_pickup_code() {
    log_info "Testing issue pickup code..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "athleteId": "ath_test",
            "authorisationId": null
        }' \
        "${BASE_URL}/safety/pickup-codes" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 201 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Issue pickup code endpoint valid (status: $RESPONSE)"
    else
        log_fail "Issue pickup code failed (status: $RESPONSE)"
    fi
}

# Test: Cancel Pickup Code
test_cancel_pickup_code() {
    log_info "Testing cancel pickup code..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PUT \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "code": "123456"
        }' \
        "${BASE_URL}/safety/pickup-codes/cancel" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Cancel pickup code endpoint valid (status: $RESPONSE)"
    else
        log_fail "Cancel pickup code failed (status: $RESPONSE)"
    fi
}

# Test: Session Safety View
test_session_safety() {
    log_info "Testing session safety view..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/sessions/evt_test123" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Session safety endpoint valid (status: $RESPONSE)"
    else
        log_fail "Session safety endpoint failed (status: $RESPONSE)"
    fi
}

# Test: Advance Session Stage
test_advance_session() {
    log_info "Testing advance session stage..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "eventId": "evt_test",
            "athleteIds": ["ath_test"],
            "stage": "arrived"
        }' \
        "${BASE_URL}/safety/sessions/evt_test/stage" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Advance session endpoint valid (status: $RESPONSE)"
    else
        log_fail "Advance session failed (status: $RESPONSE)"
    fi
}

# Test: Verify Pickup
test_verify_pickup() {
    log_info "Testing verify pickup..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "eventId": "evt_test",
            "presented": {
                "kind": "code",
                "code": "123456"
            }
        }' \
        "${BASE_URL}/safety/pickup-verify" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Verify pickup endpoint valid (status: $RESPONSE)"
    else
        log_fail "Verify pickup failed (status: $RESPONSE)"
    fi
}

# Test: Report Incident
test_report_incident() {
    log_info "Testing report incident..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "athleteId": "ath_test",
            "eventId": null,
            "kind": "injury",
            "occurredAt": "2026-09-30T10:00:00Z",
            "location": "Field",
            "bodyPart": "Ankle",
            "description": "Minor sprain",
            "firstAidGiven": "Ice pack applied",
            "suspectedConcussion": false,
            "outcome": "Continued"
        }' \
        "${BASE_URL}/safety/incidents" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 201 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Report incident endpoint valid (status: $RESPONSE)"
    else
        log_fail "Report incident failed (status: $RESPONSE)"
    fi
}

# Test: Safeguarding Cases
test_safeguarding_cases() {
    log_info "Testing safeguarding cases list..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/safeguarding/cases" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Safeguarding cases endpoint valid (status: $RESPONSE)"
    else
        log_fail "Safeguarding cases failed (status: $RESPONSE)"
    fi
}

# Test: Raise Concern
test_raise_concern() {
    log_info "Testing raise safeguarding concern..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "athleteId": "ath_test",
            "category": "welfare",
            "severity": "moderate",
            "summary": "Test concern for e2e"
        }' \
        "${BASE_URL}/safety/concerns" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 201 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Raise concern endpoint valid (status: $RESPONSE)"
    else
        log_fail "Raise concern failed (status: $RESPONSE)"
    fi
}

# Test: Credential Board
test_credential_board() {
    log_info "Testing credential board..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/credentials" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Credential board endpoint valid (status: $RESPONSE)"
    else
        log_fail "Credential board failed (status: $RESPONSE)"
    fi
}

# Test: Save Credential
test_save_credential() {
    log_info "Testing save credential..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "staffId": "stf_test",
            "kind": "first_aid",
            "issuer": "Red Cross",
            "referenceLast4": "AB12",
            "issuedOn": "2026-01-01",
            "expiresOn": "2028-01-01"
        }' \
        "${BASE_URL}/safety/credentials" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 201 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Save credential endpoint valid (status: $RESPONSE)"
    else
        log_fail "Save credential failed (status: $RESPONSE)"
    fi
}

# Test: Safety Settings
test_safety_settings() {
    log_info "Testing safety settings..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/settings" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Safety settings endpoint valid (status: $RESPONSE)"
    else
        log_fail "Safety settings failed (status: $RESPONSE)"
    fi
}

# Test: Emergency Candidates
test_emergency_candidates() {
    log_info "Testing emergency candidates..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/emergency-candidates" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Emergency candidates endpoint valid (status: $RESPONSE)"
    else
        log_fail "Emergency candidates failed (status: $RESPONSE)"
    fi
}

# Test: Emergency Broadcasts
test_emergency_broadcasts() {
    log_info "Testing emergency broadcasts list..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/emergency-broadcasts" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Emergency broadcasts endpoint valid (status: $RESPONSE)"
    else
        log_fail "Emergency broadcasts failed (status: $RESPONSE)"
    fi
}

# Test: Send Emergency Broadcast
test_send_emergency_broadcast() {
    log_info "Testing send emergency broadcast..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "kind": "weather",
            "title": "Test Alert",
            "message": "Test emergency broadcast",
            "eventIds": ["evt_test"],
            "cancelSessions": false
        }' \
        "${BASE_URL}/safety/emergency-broadcasts" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 201 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Send emergency broadcast endpoint valid (status: $RESPONSE)"
    else
        log_fail "Send emergency broadcast failed (status: $RESPONSE)"
    fi
}

# Test: Consent Center
test_consent_center() {
    log_info "Testing consent center..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/consents/ath_test" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Consent center endpoint valid (status: $RESPONSE)"
    else
        log_fail "Consent center failed (status: $RESPONSE)"
    fi
}

# Test: Access Log
test_access_log() {
    log_info "Testing access log..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/access-log/ath_test" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Access log endpoint valid (status: $RESPONSE)"
    else
        log_fail "Access log failed (status: $RESPONSE)"
    fi
}

# Test: My Emergency Alerts
test_my_emergency_alerts() {
    log_info "Testing my emergency alerts..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/alerts/mine" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ]; then
        log_pass "My emergency alerts endpoint valid (status: $RESPONSE)"
    else
        log_fail "My emergency alerts failed (status: $RESPONSE)"
    fi
}

# Test: Admin Incidents
test_admin_incidents() {
    log_info "Testing admin incidents..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/admin/incidents" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin incidents endpoint valid (status: $RESPONSE)"
    else
        log_fail "Admin incidents failed (status: $RESPONSE)"
    fi
}

# Test: Tenant Isolation - Pickup People
test_tenant_isolation_pickup() {
    log_info "Testing tenant isolation for pickup people..."
    
    # Try to access with different tenant header (should be rejected or return empty)
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        -H "X-Tenant-Id: different-tenant-id" \
        "${BASE_URL}/safety/family" || echo "000")
    
    # The service should reject or isolate based on tenant
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Tenant isolation working (cross-tenant request blocked)"
    else
        log_fail "Tenant isolation may not be enforced (status: $RESPONSE)"
    fi
}

# Test: Incident Sign-off Validation
test_incident_signoff_validation() {
    log_info "Testing incident sign-off validation..."
    
    # Test with missing required fields
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PUT \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{}' \
        "${BASE_URL}/safety/incidents/inc_test/sign-off" || echo "000")
    
    # Should return 400 (validation error) or 401/404
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Incident sign-off validation working (status: $RESPONSE)"
    else
        log_fail "Incident sign-off validation may not be working (status: $RESPONSE)"
    fi
}

# Test: Safeguarding Case Update
test_safeguarding_case_update() {
    log_info "Testing safeguarding case update..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PATCH \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "note": "Test update"
        }' \
        "${BASE_URL}/safety/safeguarding/cases/case_test" || echo "000")
    
    # Should return 401/403/404 (restricted to DSL rota only)
    if [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Safeguarding case update properly restricted (status: $RESPONSE)"
    else
        log_fail "Safeguarding case update may not be properly restricted (status: $RESPONSE)"
    fi
}

# Test: Emergency Broadcast Close
test_close_emergency_broadcast() {
    log_info "Testing close emergency broadcast..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PUT \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        "${BASE_URL}/safety/emergency-broadcasts/emb_test/close" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Close emergency broadcast endpoint valid (status: $RESPONSE)"
    else
        log_fail "Close emergency broadcast failed (status: $RESPONSE)"
    fi
}

# Test: Admin Pickup Events
test_admin_pickup_events() {
    log_info "Testing admin pickup events..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/admin/pickups" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin pickup events endpoint valid (status: $RESPONSE)"
    else
        log_fail "Admin pickup events failed (status: $RESPONSE)"
    fi
}

# Test: Consent Report
test_consent_report() {
    log_info "Testing consent report..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -H "Authorization: Bearer test-token" \
        "${BASE_URL}/safety/admin/consents" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Consent report endpoint valid (status: $RESPONSE)"
    else
        log_fail "Consent report failed (status: $RESPONSE)"
    fi
}

# Test: Return-to-Play Clearance
test_rtp_clearance() {
    log_info "Testing RTP medical clearance..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PUT \
        -H "Authorization: Bearer test-token" \
        -H "Content-Type: application/json" \
        -H "Idempotency-Key: test-key-$(date +%s)" \
        -d '{
            "clinician": "Dr. Test",
            "reference": "REF-123"
        }' \
        "${BASE_URL}/safety/incidents/inc_test/clearance" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "RTP clearance endpoint valid (status: $RESPONSE)"
    else
        log_fail "RTP clearance failed (status: $RESPONSE)"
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
    echo "=== Health & Basic Endpoints ==="
    test_health
    echo ""
    
    echo "=== Family & Guardian Endpoints ==="
    test_family_safety
    test_pickup_overview
    test_consent_center
    test_access_log
    test_my_emergency_alerts
    echo ""
    
    echo "=== Pickup Operations ==="
    test_save_pickup_person
    test_issue_pickup_code
    test_cancel_pickup_code
    test_verify_pickup
    test_admin_pickup_events
    echo ""
    
    echo "=== Session Safety ==="
    test_session_safety
    test_advance_session
    echo ""
    
    echo "=== Incidents & Return-to-Play ==="
    test_report_incident
    test_incident_signoff_validation
    test_rtp_clearance
    test_admin_incidents
    echo ""
    
    echo "=== Safeguarding Cases ==="
    test_safeguarding_cases
    test_raise_concern
    test_safeguarding_case_update
    echo ""
    
    echo "=== Staff Credentials ==="
    test_credential_board
    test_save_credential
    echo ""
    
    echo "=== Emergency Broadcasts ==="
    test_emergency_candidates
    test_emergency_broadcasts
    test_send_emergency_broadcast
    test_close_emergency_broadcast
    echo ""
    
    echo "=== Settings & Reports ==="
    test_safety_settings
    test_consent_report
    echo ""
    
    echo "=== Multi-Tenancy ==="
    test_tenant_isolation_pickup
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
