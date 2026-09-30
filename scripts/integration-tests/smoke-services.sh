#!/bin/bash
# smoke-services.sh - Test each service's basic operations
# Usage: ./smoke-services.sh [BASE_URL]

set -e

BASE_URL="${1:-http://localhost:4000}"
TIMEOUT="${TIMEOUT:-10}"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# Test results tracking
TOTAL_TESTS=0
PASSED_TESTS=0
FAILED_TESTS=0

echo "========================================="
echo "Service Operations Smoke Test"
echo "========================================="
echo ""

# Get auth token as owner
get_token() {
  local email="$1"
  local response
  
  response=$(curl -sf --max-time "$TIMEOUT" "$BASE_URL/dev/sign-in" \
    -X POST \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"$email\"}" 2>&1)
  
  echo "$response" | jq -r '.token'
}

# Test helper
test_operation() {
  local service="$1"
  local operation="$2"
  local method="${3:-GET}"
  local endpoint="$4"
  local data="$5"
  local token="$6"
  
  ((TOTAL_TESTS++))
  
  echo -n "  Testing $operation... "
  
  # Build curl command
  local curl_args=(-s --max-time "$TIMEOUT" -w "\n%{http_code}")
  
  if [ -n "$token" ]; then
    curl_args+=(-H "Authorization: Bearer $token")
  fi
  
  curl_args+=(-H "Content-Type: application/json")
  
  if [ "$method" = "POST" ] || [ "$method" = "PUT" ] || [ "$method" = "PATCH" ]; then
    curl_args+=(-X "$method")
    if [ -n "$data" ]; then
      curl_args+=(-d "$data")
    fi
  fi
  
  # Run request
  response=$(curl "${curl_args[@]}" "$BASE_URL$endpoint" 2>&1) || {
    echo -e "${RED}FAILED${NC} (curl error)"
    ((FAILED_TESTS++))
    return 1
  }
  
  code=$(echo "$response" | tail -n1)
  body=$(echo "$response" | sed '$d')
  
  if [[ "$code" =~ ^2[0-9][0-9]$ ]]; then
    echo -e "${GREEN}✓${NC} ($code)"
    ((PASSED_TESTS++))
    return 0
  else
    echo -e "${RED}✗${NC} ($code)"
    ((FAILED_TESTS++))
    return 1
  fi
}

echo "Getting authentication tokens..."
OWNER_TOKEN=$(get_token "reem@elite.academy")
COACH_TOKEN=$(get_token "daniel@elite.academy")
PARENT_TOKEN=$(get_token "khalid@elite.academy")

if [ -z "$OWNER_TOKEN" ] || [ "$OWNER_TOKEN" = "null" ]; then
  echo -e "${RED}Failed to get owner token${NC}"
  exit 1
fi

echo -e "${GREEN}✓ Owner authenticated${NC} (reem@elite.academy)"
echo -e "${GREEN}✓ Coach authenticated${NC} (daniel@elite.academy)
"
echo -e "${GREEN}✓ Parent authenticated${NC} (khalid@elite.academy)
"
echo ""

# Test Identity Service
echo -e "${BLUE}1. Identity Service${NC}"
test_operation "identity" "Get current user" "GET" "/identity/me" "" "$OWNER_TOKEN"
test_operation "identity" "Get demo accounts" "GET" "/identity/demo-accounts" "" "$OWNER_TOKEN"
echo ""

# Test Tenancy Service
echo -e "${BLUE}2. Tenancy Service${NC}"
test_operation "tenancy" "Get tenant context" "GET" "/tenancy/context" "" "$OWNER_TOKEN"
test_operation "tenancy" "Get tenant plan" "GET" "/tenancy/plan" "" "$OWNER_TOKEN"
echo ""

# Test IAM Service
echo -e "${BLUE}3. IAM Service${NC}"
test_operation "iam" "Get access grants" "GET" "/iam/grants" "" "$OWNER_TOKEN"
test_operation "iam" "Get roles" "GET" "/iam/roles" "" "$OWNER_TOKEN"
echo ""

# Test Audit Service
echo -e "${BLUE}4. Audit Service${NC}"
test_operation "audit" "Get audit log" "GET" "/audit/log?limit=10" "" "$OWNER_TOKEN"
test_operation "audit" "Verify chain" "GET" "/audit/verify" "" "$OWNER_TOKEN"
echo ""

# Test People Service
echo -e "${BLUE}5. People Service${NC}"
test_operation "people" "List athletes" "GET" "/people/athletes?limit=10" "" "$OWNER_TOKEN"
test_operation "people" "List households" "GET" "/people/households?limit=10" "" "$OWNER_TOKEN"
test_operation "people" "List teams" "GET" "/teams?limit=10" "" "$OWNER_TOKEN"
echo ""

# Test Scheduling Service
echo -e "${BLUE}6. Scheduling Service${NC}"
test_operation "scheduling" "List events" "GET" "/events?limit=10" "" "$COACH_TOKEN"
test_operation "scheduling" "Get calendar feed" "GET" "/calendar/feed" "" "$COACH_TOKEN"
echo ""

# Test Attendance Service
echo -e "${BLUE}7. Attendance Service${NC}"
test_operation "attendance" "List attendance sheets" "GET" "/attendance/sheets?limit=10" "" "$COACH_TOKEN"
echo ""

# Test Safety Service
echo -e "${BLUE}8. Safety Service${NC}"
test_operation "safety" "List pickup people" "GET" "/safety/pickup?limit=10" "" "$PARENT_TOKEN"
test_operation "safety" "List incidents" "GET" "/safety/incidents?limit=10" "" "$OWNER_TOKEN"
test_operation "safety" "Get consents" "GET" "/safety/consents?limit=10" "" "$PARENT_TOKEN"
echo ""

# Test Medical Service
echo -e "${BLUE}9. Medical Service${NC}"
test_operation "medical" "Medical roster" "GET" "/medical/roster?limit=10" "" "$OWNER_TOKEN"
echo ""

# Test Development Service
echo -e "${BLUE}10. Development Service${NC}"
test_operation "development" "List goals" "GET" "/development/goals?limit=10" "" "$COACH_TOKEN"
echo ""

# Test Documents Service
echo -e "${BLUE}11. Documents Service${NC}"
test_operation "documents" "Document queue" "GET" "/documents/queue?limit=10" "" "$OWNER_TOKEN"
echo ""

# Test Facilities Service
echo -e "${BLUE}12. Facilities Service${NC}"
test_operation "facilities" "List facilities" "GET" "/facilities?limit=10" "" "$OWNER_TOKEN"
test_operation "facilities" "Facility bookings" "GET" "/facilities/bookings?limit=10" "" "$OWNER_TOKEN"
echo ""

# Test Commerce Service
echo -e "${BLUE}13. Commerce Service${NC}"
test_operation "commerce" "List invoices" "GET" "/commerce/admin/invoices?limit=10" "" "$OWNER_TOKEN"
test_operation "commerce" "List memberships" "GET" "/commerce/admin/memberships?limit=10" "" "$OWNER_TOKEN"
test_operation "commerce" "Family invoices" "GET" "/commerce/family/invoices?limit=10" "" "$PARENT_TOKEN"
echo ""

# Test Notifications Service
echo -e "${BLUE}14. Notifications Service${NC}"
test_operation "notifications" "List notifications" "GET" "/notifications?limit=10" "" "$OWNER_TOKEN"
test_operation "notifications" "Notification settings" "GET" "/notifications/settings" "" "$OWNER_TOKEN"
echo ""

# Test Finance Service
echo -e "${BLUE}15. Finance Service${NC}"
test_operation "finance" "List expenses" "GET" "/finance/expenses?limit=10" "" "$OWNER_TOKEN"
echo ""

# Summary
echo "========================================="
echo "Test Summary"
echo "========================================="
echo "Total:  $TOTAL_TESTS"
echo -e "Passed: ${GREEN}$PASSED_TESTS${NC}"
echo -e "Failed: ${RED}$FAILED_TESTS${NC}"
echo ""

if [ $FAILED_TESTS -eq 0 ]; then
  echo -e "${GREEN}All service operations passed!${NC}"
  exit 0
else
  echo -e "${RED}Some tests failed. Check logs above.${NC}"
  exit 1
fi
