#!/bin/bash
# smoke-backend.sh - Backend health verification
# Usage: ./smoke-backend.sh [BASE_URL]

set -e

BASE_URL="${1:-http://localhost:4000}"
TIMEOUT="${TIMEOUT:-5}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo "========================================="
echo "Backend Health Check"
echo "========================================="
echo "Base URL: $BASE_URL"
echo "Timeout: ${TIMEOUT}s"
echo ""

# Check if backend is reachable
check_backend() {
  echo "1. Checking backend availability..."
  
  response=$(curl -sf --max-time "$TIMEOUT" "$BASE_URL/auth/ok" 2>&1) && status=$? || status=$?
  
  if [ $status -eq 0 ]; then
    echo -e "${GREEN}✓ Backend is responding${NC}"
  else
    echo -e "${RED}✗ Backend is not responding${NC}"
    echo "  Make sure Encore is running: cd services && encore run"
    exit 1
  fi
}

# Check database connectivity
check_database() {
  echo ""
  echo "2. Checking database connection..."
  
  # Try to sign in with a known test account
  response=$(curl -sf --max-time "$TIMEOUT" "$BASE_URL/dev/sign-in" \
    -X POST \
    -H "Content-Type: application/json" \
    -d '{"email":"reem@elite.academy"}' 2>&1) && status=$? || status=$?
  
  if [ $status -eq 0 ]; then
    echo -e "${GREEN}✓ Database connected${NC}"
    # Extract tenant info
    tenant=$(echo "$response" | jq -r '.tenant.name // "unknown"')
    echo "  Demo tenant: $tenant"
  else
    echo -e "${RED}✗ Database connection failed${NC}"
    echo "  Make sure database is seeded: cd services && pnpm seed:dev"
    exit 1
  fi
}

# Check each enabled service
check_services() {
  echo ""
  echo "3. Checking service health..."
  
  # Service endpoints to check
  declare -A services=(
    ["identity"]="/auth/ok"
    ["tenancy"]="/tenancy/context"
    ["iam"]="/iam/health"
    ["audit"]="/audit/health"
    ["people"]="/people/health"
    ["scheduling"]="/scheduling/health"
    ["attendance"]="/attendance/health"
    ["safety"]="/safety/health"
    ["medical"]="/medical/health"
    ["development"]="/development/health"
    ["documents"]="/documents/health"
    ["facilities"]="/facilities/health"
    ["commerce"]="/commerce/health"
    ["notifications"]="/notifications/health"
    ["finance"]="/finance/health"
  )
  
  # Get auth token first
  token_response=$(curl -sf --max-time "$TIMEOUT" "$BASE_URL/dev/sign-in" \
    -X POST \
    -H "Content-Type: application/json" \
    -d '{"email":"reem@elite.academy"}')
  
  token=$(echo "$token_response" | jq -r '.token')
  
  if [ -z "$token" ] || [ "$token" = "null" ]; then
    echo -e "${RED}✗ Failed to get auth token${NC}"
    exit 1
  fi
  
  passed=0
  failed=0
  
  for service in "${!services[@]}"; do
    endpoint="${services[$service]}"
    
    # Try to call health endpoint
    response=$(curl -sf --max-time "$TIMEOUT" -o /dev/null -w "%{http_code}" \
      "$BASE_URL$endpoint" \
      -H "Authorization: Bearer $token" \
      -H "Content-Type: application/json" 2>&1) && status=$? || status=$?
    
    if [ $status -eq 0 ] && [[ "$response" =~ ^2[0-9][0-9]$ ]]; then
      echo -e "${GREEN}✓${NC} $service ${YELLOW}($response)${NC}"
      ((passed++))
    else
      # Check if service might not have health endpoint
      if [ "$response" = "404" ]; then
        echo -e "${YELLOW}?${NC} $service ${YELLOW}(no health endpoint)${NC}"
      else
        echo -e "${RED}✗${NC} $service ${YELLOW}($response)${NC}"
        ((failed++))
      fi
    fi
  done
  
  echo ""
  echo "Services: $passed passed, $failed failed"
}

# Check Redis connection
check_redis() {
  echo ""
  echo "4. Checking Redis..."
  
  if command -v redis-cli &> /dev/null; then
    response=$(redis-cli ping 2>&1)
    if [ "$response" = "PONG" ]; then
      echo -e "${GREEN}✓ Redis is running${NC}"
    else
      echo -e "${YELLOW}⚠ Redis not responding${NC}"
      echo "  Session cache may not work properly"
    fi
  else
    echo -e "${YELLOW}⚠ redis-cli not found${NC}"
  fi
}

# Check CORS configuration
check_cors() {
  echo ""
  echo "5. Checking CORS..."
  
  # Try console origin
  response=$(curl -sf --max-time "$TIMEOUT" -I "$BASE_URL/auth/ok" \
    -H "Origin: http://localhost:3200" 2>&1)
  
  if echo "$response" | grep -q "access-control-allow-origin"; then
    echo -e "${GREEN}✓ CORS headers present${NC}"
  else
    echo -e "${YELLOW}⚠ CORS headers not found${NC}"
    echo "  Check encore.app configuration"
  fi
}

# Summary
echo "========================================="
echo "Running health checks..."
echo "========================================="

check_backend
check_database
check_services
check_redis
check_cors

echo ""
echo "========================================="
echo "Backend health check complete!"
echo "========================================="
