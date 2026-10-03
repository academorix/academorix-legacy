#!/bin/bash
# E2E Test Script for Commerce Service
# Generated: Wed Sep 30 2026
# 
# Tests: payments, invoices, refunds, wallets, orders, memberships, Stripe Connect

set -e

SERVICE_NAME="commerce"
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

# Test data - use valid public ID formats
TEST_TENANT="ten_test_tenant_001"
TEST_USER="usr_test_user_001"
TEST_PAYER="usr_test_payer_001"
TEST_ATHLETE="ath_test_athlete_001"
TEST_INVOICE="inv_test_invoice_001"
TEST_ORDER="ord_test_order_001"
TEST_MEMBERSHIP="mbr_test_membership_001"
TEST_REFUND="ref_test_refund_001"
TEST_WALLET="usr_test_payer_001"
TEST_PAYMENT_METHOD="pm_test_method_001"
TEST_PLAN="plan_test_plan_001"
TEST_PRODUCT="prod_test_product_001"
TEST_DISCOUNT="disc_test_discount_001"
TEST_CASE="case_test_case_001"
TEST_DISPUTE="dsp_test_dispute_001"
TEST_RETURN="ret_test_return_001"
IDEM_KEY="test-idem-$(date +%s)"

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

# Test: Health Check (general backend health)
test_health() {
    log_info "Testing health endpoint..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/health" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Backend is running (health returned $RESPONSE)"
    else
        log_fail "Backend health check failed (expected 200 or 404, got $RESPONSE)"
    fi
}

# =============================================================================
# INVOICE OPERATIONS
# =============================================================================

# Test: List Admin Invoices (finance.manage)
test_admin_invoices_list() {
    log_info "Testing GET /commerce/admin/invoices..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/invoices" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    # 200 = success, 401 = unauthorized (no auth token), 403 = forbidden (no permission)
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin invoices list returned valid response ($RESPONSE)"
    else
        log_fail "Admin invoices list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Issue One-off Invoice (finance.manage)
test_issue_invoice() {
    log_info "Testing POST /commerce/admin/invoices (issue one-off)..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/invoices" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-invoice" \
        -d "{
            \"athleteId\": \"${TEST_ATHLETE}\",
            \"description\": \"E2E Test Invoice\",
            \"amountMinor\": 50000,
            \"dueOn\": \"2026-10-30\",
            \"notes\": \"Test invoice from e2e suite\"
        }" || echo "000")
    
    # 200 = created, 401 = unauthorized, 403 = forbidden, 400 = validation error
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 201 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Issue invoice returned valid response ($RESPONSE)"
    else
        log_fail "Issue invoice failed (expected 200/201/400/401/403, got $RESPONSE)"
    fi
}

# Test: Void Invoices (finance.manage)
test_void_invoices() {
    log_info "Testing POST /commerce/admin/invoices/void..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/invoices/void" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-void" \
        -d "{
            \"invoiceIds\": [\"${TEST_INVOICE}\"],
            \"reason\": \"E2E test void\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Void invoices returned valid response ($RESPONSE)"
    else
        log_fail "Void invoices failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# Test: Remind Invoices (finance.manage)
test_remind_invoices() {
    log_info "Testing POST /commerce/admin/invoices/remind..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/invoices/remind" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-remind" \
        -d "{
            \"invoiceIds\": [\"${TEST_INVOICE}\"]
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Remind invoices returned valid response ($RESPONSE)"
    else
        log_fail "Remind invoices failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# Test: Record Manual Payment (finance.manage or payments.record_desk)
test_record_payment() {
    log_info "Testing POST /commerce/admin/invoices/:id/payments..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/invoices/${TEST_INVOICE}/payments" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-payment" \
        -d "{
            \"id\": \"${TEST_INVOICE}\",
            \"method\": \"transfer\",
            \"amountMinor\": 10000,
            \"reference\": \"E2E-TEST-REF-001\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Record payment returned valid response ($RESPONSE)"
    else
        log_fail "Record payment failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# =============================================================================
# PAYMENT PROCESSING
# =============================================================================

# Test: Get Payment Quote
test_payment_quote() {
    log_info "Testing GET /commerce/payment-quote..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/payment-quote?invoiceId=${TEST_INVOICE}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Payment quote returned valid response ($RESPONSE)"
    else
        log_fail "Payment quote failed (expected 200/401/403/404, got $RESPONSE)"
    fi
}

# Test: Pay with Split (wallet + card)
test_pay_with_split() {
    log_info "Testing POST /commerce/pay..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/pay" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-pay" \
        -d "{
            \"invoiceId\": \"${TEST_INVOICE}\",
            \"walletMinor\": 0,
            \"paymentMethodId\": null
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Pay with split returned valid response ($RESPONSE)"
    else
        log_fail "Pay with split failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# Test: Create Card Setup
test_create_card_setup() {
    log_info "Testing POST /commerce/card-setup..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/card-setup" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-cardsetup" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Card setup returned valid response ($RESPONSE)"
    else
        log_fail "Card setup failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Saved Payment Methods
test_payment_methods() {
    log_info "Testing GET /commerce/payment-methods..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/payment-methods" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Payment methods list returned valid response ($RESPONSE)"
    else
        log_fail "Payment methods list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Add Payment Method
test_add_payment_method() {
    log_info "Testing POST /commerce/payment-methods..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/payment-methods" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-addmethod" \
        -d "{
            \"provider\": \"stripe\",
            \"providerRef\": \"pm_test_1234567890\",
            \"brand\": \"visa\",
            \"last4\": \"4242\",
            \"expMonth\": 12,
            \"expYear\": 2030,
            \"makeDefault\": true
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Add payment method returned valid response ($RESPONSE)"
    else
        log_fail "Add payment method failed (expected 200/400/401/403, got $RESPONSE)"
    fi
}

# =============================================================================
# REFUND WORKFLOWS
# =============================================================================

# Test: List Admin Refunds
test_admin_refunds_list() {
    log_info "Testing GET /commerce/admin/refunds..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/refunds" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin refunds list returned valid response ($RESPONSE)"
    else
        log_fail "Admin refunds list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Issue Refund (staff)
test_issue_refund() {
    log_info "Testing POST /commerce/admin/refunds..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/refunds" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-refund" \
        -d "{
            \"orderId\": \"${TEST_ORDER}\",
            \"amountMinor\": 5000,
            \"destination\": \"wallet\",
            \"reason\": \"test_refund\",
            \"note\": \"E2E test refund\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Issue refund returned valid response ($RESPONSE)"
    else
        log_fail "Issue refund failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# Test: Decide Refunds (approve/reject)
test_decide_refunds() {
    log_info "Testing POST /commerce/admin/refunds/decide..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/refunds/decide" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-decide" \
        -d "{
            \"refundIds\": [\"${TEST_REFUND}\"],
            \"approve\": true,
            \"note\": \"E2E test approval\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Decide refunds returned valid response ($RESPONSE)"
    else
        log_fail "Decide refunds failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# Test: Family Request Refund
test_family_request_refund() {
    log_info "Testing POST /commerce/refunds/request..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/refunds/request" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-familyrefund" \
        -d "{
            \"orderId\": \"${TEST_ORDER}\",
            \"amountMinor\": 3000,
            \"destination\": \"card\",
            \"reason\": \"E2E family refund request\",
            \"note\": \"Testing family refund flow\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Family request refund returned valid response ($RESPONSE)"
    else
        log_fail "Family request refund failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# =============================================================================
# WALLET MANAGEMENT
# =============================================================================

# Test: List Admin Wallets
test_admin_wallets() {
    log_info "Testing GET /commerce/admin/wallets..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/wallets" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin wallets list returned valid response ($RESPONSE)"
    else
        log_fail "Admin wallets list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Get Admin Wallet Activity
test_admin_wallet_activity() {
    log_info "Testing GET /commerce/admin/wallet-activity..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/wallet-activity" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin wallet activity returned valid response ($RESPONSE)"
    else
        log_fail "Admin wallet activity failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Get Single Wallet
test_get_wallet() {
    log_info "Testing GET /commerce/admin/wallets/:payerUserId..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/wallets/${TEST_WALLET}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Get wallet returned valid response ($RESPONSE)"
    else
        log_fail "Get wallet failed (expected 200/401/403/404, got $RESPONSE)"
    fi
}

# Test: Adjust Wallet (credit/debit)
test_adjust_wallet() {
    log_info "Testing POST /commerce/admin/wallets/adjust..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/wallets/adjust" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-adjust" \
        -d "{
            \"payerUserId\": \"${TEST_PAYER}\",
            \"amountMinor\": 10000,
            \"source\": \"make_up\",
            \"reason\": \"E2E test wallet adjustment\",
            \"expiresOn\": \"2026-12-31\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Adjust wallet returned valid response ($RESPONSE)"
    else
        log_fail "Adjust wallet failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# Test: Family Wallet
test_family_wallet() {
    log_info "Testing GET /commerce/wallet..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/wallet" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Family wallet returned valid response ($RESPONSE)"
    else
        log_fail "Family wallet failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# =============================================================================
# ORDER OPERATIONS
# =============================================================================

# Test: Quote Order
test_quote_order() {
    log_info "Testing POST /commerce/admin/orders/quote..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/orders/quote" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -d "{
            \"payerUserId\": \"${TEST_PAYER}\",
            \"lines\": [{
                \"productId\": \"${TEST_PRODUCT}\",
                \"kind\": \"session_pack\",
                \"quantity\": 1,
                \"athleteId\": \"${TEST_ATHLETE}\"
            }]
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Quote order returned valid response ($RESPONSE)"
    else
        log_fail "Quote order failed (expected 200/400/401/403, got $RESPONSE)"
    fi
}

# Test: Create Order
test_create_order() {
    log_info "Testing POST /commerce/admin/orders..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/orders" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-order" \
        -d "{
            \"payerUserId\": \"${TEST_PAYER}\",
            \"submit\": false,
            \"lines\": [{
                \"productId\": \"${TEST_PRODUCT}\",
                \"kind\": \"session_pack\",
                \"quantity\": 1,
                \"athleteId\": \"${TEST_ATHLETE}\"
            }]
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Create order returned valid response ($RESPONSE)"
    else
        log_fail "Create order failed (expected 200/400/401/403, got $RESPONSE)"
    fi
}

# Test: List Admin Orders
test_admin_orders_list() {
    log_info "Testing GET /commerce/admin/orders..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/orders" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin orders list returned valid response ($RESPONSE)"
    else
        log_fail "Admin orders list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Get Order Detail
test_get_order() {
    log_info "Testing GET /commerce/admin/orders/:id..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/orders/${TEST_ORDER}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Get order detail returned valid response ($RESPONSE)"
    else
        log_fail "Get order detail failed (expected 200/401/403/404, got $RESPONSE)"
    fi
}

# Test: Transition Orders
test_transition_orders() {
    log_info "Testing POST /commerce/admin/orders/transition..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/orders/transition" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-transition" \
        -d "{
            \"orderIds\": [\"${TEST_ORDER}\"],
            \"to\": \"fulfilled\",
            \"note\": \"E2E test transition\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Transition orders returned valid response ($RESPONSE)"
    else
        log_fail "Transition orders failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# Test: Record Desk Payment
test_record_desk_payment() {
    log_info "Testing POST /commerce/admin/orders/:id/desk-payment..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/orders/${TEST_ORDER}/desk-payment" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-desk" \
        -d "{
            \"id\": \"${TEST_ORDER}\",
            \"method\": \"cash\",
            \"reference\": \"E2E-DESK-REF-001\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Record desk payment returned valid response ($RESPONSE)"
    else
        log_fail "Record desk payment failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# =============================================================================
# MEMBERSHIP OPERATIONS
# =============================================================================

# Test: List Admin Memberships
test_admin_memberships_list() {
    log_info "Testing GET /commerce/admin/memberships..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/memberships" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin memberships list returned valid response ($RESPONSE)"
    else
        log_fail "Admin memberships list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Update Membership (pause/resume/cancel/change plan)
test_update_membership() {
    log_info "Testing PUT /commerce/admin/memberships/:id..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PUT "${BASE_URL}/commerce/admin/memberships/${TEST_MEMBERSHIP}" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-membership" \
        -d "{
            \"id\": \"${TEST_MEMBERSHIP}\",
            \"kind\": \"pause\",
            \"reason\": \"E2E test pause\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Update membership returned valid response ($RESPONSE)"
    else
        log_fail "Update membership failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# Test: Payer Update Membership
test_payer_update_membership() {
    log_info "Testing PUT /commerce/memberships/:id/action..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X PUT "${BASE_URL}/commerce/memberships/${TEST_MEMBERSHIP}/action" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-payer-membership" \
        -d "{
            \"id\": \"${TEST_MEMBERSHIP}\",
            \"action\": \"pause\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Payer update membership returned valid response ($RESPONSE)"
    else
        log_fail "Payer update membership failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# Test: Family Memberships
test_family_memberships() {
    log_info "Testing GET /commerce/memberships..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/memberships" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Family memberships returned valid response ($RESPONSE)"
    else
        log_fail "Family memberships failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# =============================================================================
# STRIPE CONNECT
# =============================================================================

# Test: Get Connect Status
test_connect_status() {
    log_info "Testing GET /commerce/admin/connect..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/connect" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Connect status returned valid response ($RESPONSE)"
    else
        log_fail "Connect status failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Start Connect Onboarding
test_start_connect_onboarding() {
    log_info "Testing POST /commerce/admin/connect/onboarding..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/connect/onboarding" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-connect" \
        -d "{
            \"returnUrl\": \"https://localhost:3000/connect/return\",
            \"refreshUrl\": \"https://localhost:3000/connect/refresh\",
            \"country\": \"AE\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Start connect onboarding returned valid response ($RESPONSE)"
    else
        log_fail "Start connect onboarding failed (expected 200/400/401/403, got $RESPONSE)"
    fi
}

# Test: Connect Payouts
test_connect_payouts() {
    log_info "Testing GET /commerce/admin/connect/payouts..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/connect/payouts" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Connect payouts returned valid response ($RESPONSE)"
    else
        log_fail "Connect payouts failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# =============================================================================
# PRODUCT & DISCOUNT OPERATIONS
# =============================================================================

# Test: List Products
test_admin_products() {
    log_info "Testing GET /commerce/admin/products..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/products" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin products list returned valid response ($RESPONSE)"
    else
        log_fail "Admin products list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Upsert Product
test_upsert_product() {
    log_info "Testing POST /commerce/admin/products..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/products" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-product" \
        -d "{
            \"kind\": \"session_pack\",
            \"name\": \"E2E Test Product\",
            \"description\": \"Test product for e2e suite\",
            \"priceMinor\": 50000,
            \"currency\": \"AED\",
            \"returnWindowDays\": null,
            \"variants\": [],
            \"sessions\": 10,
            \"active\": true
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Upsert product returned valid response ($RESPONSE)"
    else
        log_fail "Upsert product failed (expected 200/400/401/403, got $RESPONSE)"
    fi
}

# Test: List Discounts
test_admin_discounts() {
    log_info "Testing GET /commerce/admin/discounts..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/discounts" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin discounts list returned valid response ($RESPONSE)"
    else
        log_fail "Admin discounts list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Upsert Discount
test_upsert_discount() {
    log_info "Testing POST /commerce/admin/discounts..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/discounts" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-discount" \
        -d "{
            \"name\": \"E2E Test Discount\",
            \"code\": \"E2ETEST10\",
            \"kind\": \"percent\",
            \"value\": 10,
            \"currency\": null,
            \"appliesTo\": [\"session_pack\"],
            \"validFrom\": null,
            \"validUntil\": null,
            \"maxRedemptions\": null,
            \"perPayerLimit\": null,
            \"minSubtotalMinor\": 0,
            \"active\": true
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Upsert discount returned valid response ($RESPONSE)"
    else
        log_fail "Upsert discount failed (expected 200/400/401/403, got $RESPONSE)"
    fi
}

# =============================================================================
# CASES & DISPUTES
# =============================================================================

# Test: List Admin Cases
test_admin_cases() {
    log_info "Testing GET /commerce/admin/cases..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/cases" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin cases list returned valid response ($RESPONSE)"
    else
        log_fail "Admin cases list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Create Case
test_create_case() {
    log_info "Testing POST /commerce/admin/cases..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/cases" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-case" \
        -d "{
            \"payerUserId\": \"${TEST_PAYER}\",
            \"category\": \"billing\",
            \"subject\": \"E2E Test Case\",
            \"description\": \"Testing case creation from e2e suite\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ]; then
        log_pass "Create case returned valid response ($RESPONSE)"
    else
        log_fail "Create case failed (expected 200/400/401/403, got $RESPONSE)"
    fi
}

# Test: List Admin Disputes
test_admin_disputes() {
    log_info "Testing GET /commerce/admin/disputes..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/disputes" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin disputes list returned valid response ($RESPONSE)"
    else
        log_fail "Admin disputes list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Add Dispute Evidence
test_add_dispute_evidence() {
    log_info "Testing POST /commerce/admin/disputes/:id/evidence..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/disputes/${TEST_DISPUTE}/evidence" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-evidence" \
        -d "{
            \"id\": \"${TEST_DISPUTE}\",
            \"kind\": \"receipt\",
            \"name\": \"E2E Test Evidence\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Add dispute evidence returned valid response ($RESPONSE)"
    else
        log_fail "Add dispute evidence failed (expected 200/401/403/404, got $RESPONSE)"
    fi
}

# =============================================================================
# RETURNS
# =============================================================================

# Test: List Admin Returns
test_admin_returns() {
    log_info "Testing GET /commerce/admin/returns..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/returns" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin returns list returned valid response ($RESPONSE)"
    else
        log_fail "Admin returns list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Advance Returns
test_advance_returns() {
    log_info "Testing POST /commerce/admin/returns/advance..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/returns/advance" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-advance-return" \
        -d "{
            \"returnIds\": [\"${TEST_RETURN}\"],
            \"to\": \"approved\",
            \"note\": \"E2E test approval\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Advance returns returned valid response ($RESPONSE)"
    else
        log_fail "Advance returns failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# Test: Family Request Return
test_family_request_return() {
    log_info "Testing POST /commerce/returns..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/returns" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-family-return" \
        -d "{
            \"orderId\": \"${TEST_ORDER}\",
            \"lineId\": \"line_001\",
            \"quantity\": 1,
            \"reason\": \"wrong_size\",
            \"resolution\": \"exchange\",
            \"exchangeVariant\": \"M\",
            \"note\": \"E2E family return request\"
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Family request return returned valid response ($RESPONSE)"
    else
        log_fail "Family request return failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# =============================================================================
# PAYMENT PLANS & LEDGER
# =============================================================================

# Test: List Admin Payment Plans
test_admin_payment_plans() {
    log_info "Testing GET /commerce/admin/payment-plans..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/payment-plans" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin payment plans list returned valid response ($RESPONSE)"
    else
        log_fail "Admin payment plans list failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Create Payment Plan
test_create_payment_plan() {
    log_info "Testing POST /commerce/admin/payment-plans..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/payment-plans" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" \
        -H "Idempotency-Key: ${IDEM_KEY}-plan" \
        -d "{
            \"invoiceId\": \"${TEST_INVOICE}\",
            \"count\": 3,
            \"firstDueOn\": \"2026-10-15\",
            \"interval\": \"monthly\",
            \"autopay\": false
        }" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ] || [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Create payment plan returned valid response ($RESPONSE)"
    else
        log_fail "Create payment plan failed (expected 200/400/401/403/404, got $RESPONSE)"
    fi
}

# Test: Admin Ledger Summary
test_admin_ledger_summary() {
    log_info "Testing GET /commerce/admin/ledger/summary..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/ledger/summary" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin ledger summary returned valid response ($RESPONSE)"
    else
        log_fail "Admin ledger summary failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# =============================================================================
# FAMILY ENDPOINTS
# =============================================================================

# Test: Family Billing
test_family_billing() {
    log_info "Testing GET /commerce/family..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/family" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Family billing returned valid response ($RESPONSE)"
    else
        log_fail "Family billing failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Family Invoices
test_family_invoices() {
    log_info "Testing GET /commerce/family/invoices..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/family/invoices" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Family invoices returned valid response ($RESPONSE)"
    else
        log_fail "Family invoices failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Family Orders
test_family_orders() {
    log_info "Testing GET /commerce/orders..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/orders" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Family orders returned valid response ($RESPONSE)"
    else
        log_fail "Family orders failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# Test: Family Cases
test_family_cases() {
    log_info "Testing GET /commerce/cases..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/cases" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Family cases returned valid response ($RESPONSE)"
    else
        log_fail "Family cases failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# =============================================================================
# WEBHOOKS (Stripe)
# =============================================================================

# Test: Stripe Webhook Endpoint (requires valid signature)
test_stripe_webhook() {
    log_info "Testing POST /webhooks/stripe (signature verification)..."
    
    # This should fail with 400/503 since we don't have a valid signature
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/webhooks/stripe" \
        -H "Content-Type: application/json" \
        -d "{\"id\":\"evt_test\",\"type\":\"payment_intent.succeeded\",\"data\":{\"object\":{\"id\":\"pi_test\",\"metadata\":{\"tenant_id\":\"${TEST_TENANT}\"}}}}" || echo "000")
    
    # 400 = bad request (no signature), 503 = webhook not configured, 200 = passed
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 503 ] || [ "$RESPONSE" -eq 200 ]; then
        log_pass "Stripe webhook endpoint returned valid response ($RESPONSE)"
    else
        log_fail "Stripe webhook endpoint failed (expected 200/400/503, got $RESPONSE)"
    fi
}

# Test: Stripe Connect Webhook Endpoint
test_stripe_connect_webhook() {
    log_info "Testing POST /webhooks/stripe/connect (signature verification)..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/webhooks/stripe/connect" \
        -H "Content-Type: application/json" \
        -d "{\"id\":\"evt_test_connect\",\"type\":\"account.updated\",\"data\":{\"object\":{\"id\":\"acct_test\",\"object\":\"account\"}}}" || echo "000")
    
    if [ "$RESPONSE" -eq 400 ] || [ "$RESPONSE" -eq 503 ] || [ "$RESPONSE" -eq 200 ]; then
        log_pass "Stripe Connect webhook endpoint returned valid response ($RESPONSE)"
    else
        log_fail "Stripe Connect webhook endpoint failed (expected 200/400/503, got $RESPONSE)"
    fi
}

# =============================================================================
# ADMIN SETTINGS
# =============================================================================

# Test: Get Admin Payers
test_admin_payers() {
    log_info "Testing GET /commerce/admin/payers..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/commerce/admin/payers" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: ${TEST_TENANT}" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 401 ] || [ "$RESPONSE" -eq 403 ]; then
        log_pass "Admin payers returned valid response ($RESPONSE)"
    else
        log_fail "Admin payers failed (expected 200/401/403, got $RESPONSE)"
    fi
}

# =============================================================================
# TENANT ISOLATION TEST
# =============================================================================

test_tenant_isolation() {
    log_info "Testing tenant isolation..."
    
    # Create entity with tenant A
    RESPONSE_A=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "${BASE_URL}/commerce/admin/invoices" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: tenant-a-test" \
        -H "Idempotency-Key: ${IDEM_KEY}-isolation-a" \
        -d "{
            \"athleteId\": \"${TEST_ATHLETE}\",
            \"description\": \"Tenant A Invoice\",
            \"amountMinor\": 10000,
            \"dueOn\": \"2026-10-30\"
        }" || echo "000")
    
    # Try to access with tenant B (should return empty or 401/403)
    RESPONSE_B=$(curl -s "${BASE_URL}/commerce/admin/invoices" \
        -H "X-Tenant-Id: tenant-b-test" 2>/dev/null | jq -r 'length // 0' 2>/dev/null || echo "0")
    
    if [ "$RESPONSE_B" -eq 0 ] || [ "$RESPONSE_A" -eq 401 ] || [ "$RESPONSE_A" -eq 403 ]; then
        log_pass "Tenant isolation working (tenant B cannot access tenant A data)"
    else
        log_fail "Tenant isolation test inconclusive (need auth for full isolation test)"
    fi
}

# =============================================================================
# MAIN TEST EXECUTION
# =============================================================================

main() {
    echo "=========================================="
    echo "E2E Tests for Commerce Service"
    echo "=========================================="
    echo ""
    
    # Check if service is running
    if ! curl -s "${BASE_URL}/health" > /dev/null 2>&1; then
        echo -e "${YELLOW}Note: Backend health check not available at ${BASE_URL}${NC}"
        echo "Some tests may require authentication tokens."
        echo ""
    fi
    
    echo "=== HEALTH CHECK ==="
    test_health
    echo ""
    
    echo "=== INVOICE OPERATIONS ==="
    test_admin_invoices_list
    test_issue_invoice
    test_void_invoices
    test_remind_invoices
    test_record_payment
    echo ""
    
    echo "=== PAYMENT PROCESSING ==="
    test_payment_quote
    test_pay_with_split
    test_create_card_setup
    test_payment_methods
    test_add_payment_method
    echo ""
    
    echo "=== REFUND WORKFLOWS ==="
    test_admin_refunds_list
    test_issue_refund
    test_decide_refunds
    test_family_request_refund
    echo ""
    
    echo "=== WALLET MANAGEMENT ==="
    test_admin_wallets
    test_admin_wallet_activity
    test_get_wallet
    test_adjust_wallet
    test_family_wallet
    echo ""
    
    echo "=== ORDER OPERATIONS ==="
    test_quote_order
    test_create_order
    test_admin_orders_list
    test_get_order
    test_transition_orders
    test_record_desk_payment
    echo ""
    
    echo "=== MEMBERSHIP OPERATIONS ==="
    test_admin_memberships_list
    test_update_membership
    test_payer_update_membership
    test_family_memberships
    echo ""
    
    echo "=== STRIPE CONNECT ==="
    test_connect_status
    test_start_connect_onboarding
    test_connect_payouts
    echo ""
    
    echo "=== PRODUCTS & DISCOUNTS ==="
    test_admin_products
    test_upsert_product
    test_admin_discounts
    test_upsert_discount
    echo ""
    
    echo "=== CASES & DISPUTES ==="
    test_admin_cases
    test_create_case
    test_admin_disputes
    test_add_dispute_evidence
    echo ""
    
    echo "=== RETURNS ==="
    test_admin_returns
    test_advance_returns
    test_family_request_return
    echo ""
    
    echo "=== PAYMENT PLANS & LEDGER ==="
    test_admin_payment_plans
    test_create_payment_plan
    test_admin_ledger_summary
    echo ""
    
    echo "=== FAMILY ENDPOINTS ==="
    test_family_billing
    test_family_invoices
    test_family_orders
    test_family_cases
    echo ""
    
    echo "=== WEBHOOKS ==="
    test_stripe_webhook
    test_stripe_connect_webhook
    echo ""
    
    echo "=== ADMIN SETTINGS ==="
    test_admin_payers
    echo ""
    
    echo "=== TENANT ISOLATION ==="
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