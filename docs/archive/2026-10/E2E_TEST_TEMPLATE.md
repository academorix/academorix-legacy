# E2E Testing Agent Template

## YOUR MISSION

Create **service-specific test script** for your assigned backend service.

## WHAT TO CREATE

### File Location
```
services/[service-name]/test-e2e.sh
```

### Script Template

```bash
#!/bin/bash
# E2E Test Script for [Service Name]
# Generated: $(date)

set -e

SERVICE_NAME="[service-name]"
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
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/${SERVICE_NAME}/health" || echo "000")
    
    if [ "$RESPONSE" -eq 200 ]; then
        log_pass "Health check returned 200"
    else
        log_fail "Health check failed (expected 200, got $RESPONSE)"
    fi
}

# Test: Service-Specific Tests
# [ADD YOUR SERVICE-SPECIFIC TESTS HERE]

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
    # [CALL YOUR SERVICE-SPECIFIC TEST FUNCTIONS]
    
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
```

## YOUR SERVICE: [SERVICE-NAME]

### Service Details
- **Service**: [service-name]
- **Base Path**: `/[service-name]`
- **Port**: 4000 (default)

### Endpoints to Test (GET FROM service/api.ts)

Check `services/[service-name]/api.ts` for all endpoints:
1. Read all `@api` annotations
2. For each endpoint, create a test function
3. Test both success and error cases

### Test Requirements

**For EACH endpoint**:
1. Test successful request (200 response)
2. Test validation errors (400 response)
3. Test authorization (401/403 response)
4. Test not found (404 response - if applicable)

### Test Data

Use **FIXTURE DATA** from your service:
- Check `services/[service-name]/fixtures/` directory
- Use known tenant IDs and entity IDs
- Test tenant isolation

### Example Test Cases

```bash
# Test: Create [Entity]
test_create_entity() {
    log_info "Testing create [entity]..."
    
    RESPONSE=$(curl -s -X POST "${BASE_URL}/[service]/[endpoint]" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" \
        -d '{"name":"Test","field":"value"}')
    
    STATUS=$(echo "$RESPONSE" | jq -r '.status // empty')
    
    if [ "$STATUS" = "success" ]; then
        log_pass "Create [entity] succeeded"
    else
        log_fail "Create [entity] failed"
    fi
}

# Test: List [Entities]
test_list_entities() {
    log_info "Testing list [entities]..."
    
    RESPONSE=$(curl -s "${BASE_URL}/[service]/[endpoint]" \
        -H "X-Tenant-Id: test-tenant")
    
    COUNT=$(echo "$RESPONSE" | jq -r 'length')
    
    if [ "$COUNT" -gt 0 ]; then
        log_pass "List [entities] returned $COUNT items"
    else
        log_fail "List [entities] returned no items"
    fi
}

# Test: Get [Entity]
test_get_entity() {
    log_info "Testing get [entity]..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        "${BASE_URL}/[service]/[endpoint]/test-id")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 404 ]; then
        log_pass "Get [entity] returned valid response ($RESPONSE)"
    else
        log_fail "Get [entity] failed ($RESPONSE)"
    fi
}

# Test: Update [Entity]
test_update_entity() {
    log_info "Testing update [entity]..."
    
    RESPONSE=$(curl -s -X PATCH "${BASE_URL}/[service]/[endpoint]/test-id" \
        -H "Content-Type: application/json" \
        -H "X-Tenant-Id: test-tenant" \
        -d '{"field":"new-value"}')
    
    STATUS=$(echo "$RESPONSE" | jq -r '.status // empty')
    
    if [ "$STATUS" = "success" ]; then
        log_pass "Update [entity] succeeded"
    else
        log_fail "Update [entity] failed"
    fi
}

# Test: Delete [Entity]
test_delete_entity() {
    log_info "Testing delete [entity]..."
    
    RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" \
        -X DELETE "${BASE_URL}/[service]/[endpoint]/test-id")
    
    if [ "$RESPONSE" -eq 200 ] || [ "$RESPONSE" -eq 204 ]; then
        log_pass "Delete [entity] succeeded"
    else
        log_fail "Delete [entity] failed ($RESPONSE)"
    fi
}

# Test: Tenant Isolation
test_tenant_isolation() {
    log_info "Testing tenant isolation..."
    
    # Create entity with tenant A
    curl -s -X POST "${BASE_URL}/[service]/[endpoint]" \
        -H "X-Tenant-Id: tenant-a" \
        -d '{"name":"Tenant A Entity"}' > /dev/null
    
    # Try to access with tenant B (should return empty or 404)
    RESPONSE=$(curl -s "${BASE_URL}/[service]/[endpoint]" \
        -H "X-Tenant-Id: tenant-b")
    
    COUNT=$(echo "$RESPONSE" | jq -r 'length')
    
    if [ "$COUNT" -eq 0 ]; then
        log_pass "Tenant isolation working (tenant B sees 0 items from tenant A)"
    else
        log_fail "Tenant isolation FAILED (tenant B sees $COUNT items from tenant A)"
    fi
}
```

## EXECUTION INSTRUCTIONS

1. **Read API Definition**:
   ```bash
   cat services/[service-name]/api.ts
   grep "@api" services/[service-name]/api.ts
   ```

2. **Identify Endpoints**:
   - Look for all `api({...})` calls
   - Extract endpoint paths and methods
   - Document expected request/response shapes

3. **Create Test Script**:
   ```bash
   touch services/[service-name]/test-e2e.sh
   chmod +x services/[service-name]/test-e2e.sh
   ```

4. **Write Test Functions**:
   - One function per endpoint
   - Include positive and negative tests
   - Always test tenant isolation

5. **Test Your Script**:
   ```bash
   # Start backend (if not running)
   cd services
   encore run &
   
   # Run your test script
   ./[service-name]/test-e2e.sh
   ```

## SUCCESS CRITERIA

- ✅ Script is executable
- ✅ Tests all endpoints in api.ts
- ✅ Includes health check
- ✅ Tests tenant isolation
- ✅ Reports pass/fail clearly
- ✅ Returns non-zero on failure
- ✅ Can run independently

## OUTPUT

After creating the script:
1. Verify it runs: `./test-e2e.sh`
2. Capture output
3. Report any failures
4. Suggest fixes if needed

---

**BEGIN MISSION**: Create `services/[service-name]/test-e2e.sh` now!

Execute immediately and report results.
