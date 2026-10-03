#!/bin/bash

# =============================================================================
# Master E2E Test Runner - All Services
# =============================================================================

set -euo pipefail

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m' # No Color

# Configuration
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PARALLEL=false
SERVICE_FILTER=""
BACKEND_URL="${BACKEND_URL:-http://localhost:4000}"

# Services in dependency order (identity first, then core services, then features)
declare -a SERVICES=(
    "identity"
    "tenancy"
    "iam"
    "audit"
    "files"
    "profiles"
    "notifications"
    "billing"
    "payments"
    "wallets"
    "finance"
    "calendar"
    "scheduling"
    "safety"
    "medical"
    "messaging"
    "documents"
    "academies"
    "teams"
    "wearables"
)

# Results storage
declare -A SERVICE_RESULTS
declare -A SERVICE_PASSED
declare -A SERVICE_FAILED
TOTAL_PASSED=0
TOTAL_FAILED=0
TOTAL_TESTS=0

# =============================================================================
# Helper Functions
# =============================================================================

print_header() {
    echo -e "${CYAN}${BOLD}"
    echo "====================================="
    echo "E2E Test Suite - All Services"
    echo "====================================="
    echo -e "${NC}"
}

usage() {
    echo "Usage: $0 [OPTIONS] [SERVICE-NAME]"
    echo ""
    echo "Options:"
    echo "  --parallel     Run tests in parallel"
    echo "  --help, -h     Show this help message"
    echo ""
    echo "Services:"
    echo "  ${SERVICES[*]}"
    echo ""
    echo "Examples:"
    echo "  $0                    # Run all services"
    echo "  $0 identity           # Run only identity service tests"
    echo "  $0 --parallel         # Run all services in parallel"
    echo "  $0 identity iam       # Run identity and iam tests"
    exit 0
}

check_backend() {
    echo -e "${YELLOW}Checking backend at ${BACKEND_URL}...${NC}"
    
    if ! curl -sf "${BACKEND_URL}/health" > /dev/null 2>&1; then
        echo -e "${RED}✗ Backend is not running at ${BACKEND_URL}${NC}"
        echo -e "${YELLOW}Please start the backend first:${NC}"
        echo "  cd services && pnpm dev"
        exit 1
    fi
    
    echo -e "${GREEN}✓ Backend is running${NC}"
    echo ""
}

run_service_test() {
    local service="$1"
    local test_script="${SCRIPT_DIR}/${service}/test-e2e.sh"
    
    local output_file
    output_file=$(mktemp)
    local start_time
    start_time=$(date +%s)
    
    echo -n "[$(printf '%2d' "$((CURRENT_SERVICE))")/$(printf '%2d' "${TOTAL_SERVICES}")] ${service}: "
    
    if [[ ! -f "$test_script" ]]; then
        echo -e "${YELLOW}⚠ SKIP (no test script)${NC}"
        SERVICE_RESULTS[$service]="SKIP"
        SERVICE_PASSED[$service]=0
        SERVICE_FAILED[$service]=0
        return 0
    fi
    
    # Run the test and capture output
    local exit_code=0
    if bash "$test_script" > "$output_file" 2>&1; then
        exit_code=0
    else
        exit_code=$?
    fi
    
    local end_time
    end_time=$(date +%s)
    local duration=$((end_time - start_time))
    
    # Parse results from output
    local passed=0
    local failed=0
    
    if grep -q "tests passed" "$output_file" 2>/dev/null; then
        passed=$(grep -oE '[0-9]+(?=/[0-9]+ tests passed)' "$output_file" 2>/dev/null || echo "0")
        if [[ -z "$passed" ]]; then
            passed=$(grep "tests passed" "$output_file" | grep -oE '[0-9]+' | head -1 || echo "0")
        fi
    fi
    
    if grep -q "tests failed" "$output_file" 2>/dev/null; then
        failed=$(grep -oE '[0-9]+(?=/[0-9]+ tests failed)' "$output_file" 2>/dev/null || echo "0")
        if [[ -z "$failed" ]]; then
            failed=$(grep "tests failed" "$output_file" | grep -oE '[0-9]+' | head -1 || echo "0")
        fi
    fi
    
    # Fallback: count test lines if parsing failed
    if [[ "$passed" -eq 0 ]] && [[ "$failed" -eq 0 ]]; then
        passed=$(grep -c "✓\|PASS\|passed" "$output_file" 2>/dev/null || echo "0")
        failed=$(grep -c "✗\|FAIL\|failed\|Error:" "$output_file" 2>/dev/null || echo "0")
    fi
    
    passed=${passed:-0}
    failed=${failed:-0}
    
    SERVICE_PASSED[$service]=$passed
    SERVICE_FAILED[$service]=$failed
    
    if [[ $exit_code -eq 0 ]]; then
        SERVICE_RESULTS[$service]="PASS"
        echo -e "${GREEN}✅ PASS${NC} (${passed}/${failed} tests, ${duration}s)"
    else
        SERVICE_RESULTS[$service]="FAIL"
        echo -e "${RED}❌ FAIL${NC} (${passed}/$((passed + failed)) tests, ${duration}s)"
        
        # Show last 5 lines of error output
        echo -e "${RED}  Last 5 lines of output:${NC}"
        tail -5 "$output_file" | sed 's/^/  /'
    fi
    
    rm -f "$output_file"
    return $exit_code
}

run_service_test_background() {
    local service="$1"
    local test_script="${SCRIPT_DIR}/${service}/test-e2e.sh"
    local output_file
    output_file=$(mktemp)
    
    if [[ ! -f "$test_script" ]]; then
        echo "${service}:SKIP:0:0" > "${output_file}.result"
        return
    fi
    
    local start_time
    start_time=$(date +%s)
    
    if timeout 300 bash "$test_script" > "$output_file" 2>&1; then
        local exit_code=0
    else
        local exit_code=$?
    fi
    
    local end_time
    end_time=$(date +%s)
    local duration=$((end_time - start_time))
    
    # Parse results
    local passed=0
    local failed=0
    
    if grep -q "tests passed" "$output_file" 2>/dev/null; then
        passed=$(grep "tests passed" "$output_file" | grep -oE '[0-9]+' | head -1 || echo "0")
    fi
    
    if grep -q "tests failed" "$output_file" 2>/dev/null; then
        failed=$(grep "tests failed" "$output_file" | grep -oE '[0-9]+' | head -1 || echo "0")
    fi
    
    if [[ "$passed" -eq 0 ]] && [[ "$failed" -eq 0 ]]; then
        passed=$(grep -c "✓\|PASS\|passed" "$output_file" 2>/dev/null || echo "0")
        failed=$(grep -c "✗\|FAIL\|failed\|Error:" "$output_file" 2>/dev/null || echo "0")
    fi
    
    echo "${service}:${exit_code}:${passed}:${failed}:${duration}" > "${output_file}.result"
    rm -f "$output_file"
}

print_summary() {
    echo ""
    echo -e "${CYAN}${BOLD}=====================================${NC}"
    echo -e "${CYAN}${BOLD}Summary${NC}"
    echo -e "${CYAN}${BOLD}=====================================${NC}"
    
    local services_tested=0
    local services_passed=0
    local services_failed=0
    local services_skipped=0
    
    for service in "$@"; do
        case "${SERVICE_RESULTS[$service]:-UNKNOWN}" in
            PASS)
                ((services_passed++))
                ((services_tested++))
                ;;
            FAIL)
                ((services_failed++))
                ((services_tested++))
                ;;
            SKIP)
                ((services_skipped++))
                ((services_tested++))
                ;;
        esac
        
        TOTAL_PASSED=$((TOTAL_PASSED + ${SERVICE_PASSED[$service]:-0}))
        TOTAL_FAILED=$((TOTAL_FAILED + ${SERVICE_FAILED[$service]:-0}))
    done
    
    TOTAL_TESTS=$((TOTAL_PASSED + TOTAL_FAILED))
    
    echo ""
    echo -e "Services Tested: ${BOLD}${services_tested}/${TOTAL_SERVICES}${NC}"
    echo ""
    
    # Print per-service breakdown
    for service in "$@"; do
        local status="${SERVICE_RESULTS[$service]:-UNKNOWN}"
        local passed="${SERVICE_PASSED[$service]:-0}"
        local failed="${SERVICE_FAILED[$service]:-0}"
        
        case "$status" in
            PASS)
                echo -e "  ${GREEN}✅ ${service}${NC}: ${passed}/${failed} tests passed"
                ;;
            FAIL)
                echo -e "  ${RED}❌ ${service}${NC}: ${passed}/${failed} tests passed"
                ;;
            SKIP)
                echo -e "${YELLOW}  ⚠ ${service}: SKIP${NC}"
                ;;
        esac
    done
    
    echo ""
    echo -e "Tests Passed: ${GREEN}${BOLD}${TOTAL_PASSED}/${TOTAL_TESTS}${NC}"
    
    if [[ $TOTAL_FAILED -gt 0 ]]; then
        echo -e "Tests Failed: ${RED}${BOLD}${TOTAL_FAILED}/${TOTAL_TESTS}${NC}"
    else
        echo -e "Tests Failed: ${TOTAL_FAILED}/${TOTAL_TESTS}"
    fi
    
    echo ""
    
    if [[ $services_failed -gt 0 ]] || [[ $TOTAL_FAILED -gt 0 ]]; then
        echo -e "${RED}${BOLD}❌ SOME TESTS FAILED${NC}"
        echo ""
        exit 1
    else
        echo -e "${GREEN}${BOLD}✅ ALL TESTS PASSED${NC}"
        echo ""
        exit 0
    fi
}

# =============================================================================
# Parse Arguments
# =============================================================================

while [[ $# -gt 0 ]]; do
    case "$1" in
        --parallel|-p)
            PARALLEL=true
            shift
            ;;
        --help|-h)
            usage
            ;;
        -*)
            echo -e "${RED}Unknown option: $1${NC}"
            usage
            ;;
        *)
            # Check if it's a valid service name
            if [[ " ${SERVICES[*]} " =~ " $1 " ]]; then
                SERVICE_FILTER="$1"
            else
                echo -e "${RED}Unknown service: $1${NC}"
                echo "Valid services: ${SERVICES[*]}"
                exit 1
            fi
            shift
            ;;
    esac
done

# =============================================================================
# Main Execution
# =============================================================================

print_header

# Determine which services to run
declare -a SERVICES_TO_RUN=()

if [[ -n "$SERVICE_FILTER" ]]; then
    SERVICES_TO_RUN=("$SERVICE_FILTER")
else
    SERVICES_TO_RUN=("${SERVICES[@]}")
fi

TOTAL_SERVICES=${#SERVICES_TO_RUN[@]}
CURRENT_SERVICE=0

# Check backend health
check_backend

# Run tests
if [[ "$PARALLEL" == "true" ]]; then
    echo -e "${YELLOW}Running tests in parallel...${NC}"
    echo ""
    
    # Start all tests in background
    declare -a PIDS=()
    for service in "${SERVICES_TO_RUN[@]}"; do
        run_service_test_background "$service" &
        PIDS+=("$!")
    done
    
    # Wait for all to complete
    wait
    
    # Collect results
    CURRENT_SERVICE=0
    for service in "${SERVICES_TO_RUN[@]}"; do
        ((CURRENT_SERVICE++))
        
        local result_file
        result_file=$(find /tmp -name "*.result" -mmin -5 2>/dev/null | grep "$service" | head -1 || echo "")
        
        if [[ -f "${result_file}" ]]; then
            local result
            result=$(cat "${result_file}")
            local exit_code="${result#*:}"
            exit_code="${exit_code%%:*}"
            
            if [[ "$exit_code" -eq 0 ]]; then
                SERVICE_RESULTS[$service]="PASS"
                echo -e "[$(printf '%2d' "$CURRENT_SERVICE")/$(printf '%2d' "$TOTAL_SERVICES")] ${service}: ${GREEN}✅ PASS${NC}"
            else
                SERVICE_RESULTS[$service]="FAIL"
                echo -e "[$(printf '%2d' "$CURRENT_SERVICE")/$(printf '%2d' "$TOTAL_SERVICES")] ${service}: ${RED}❌ FAIL${NC}"
            fi
            
            rm -f "${result_file}"
        else
            SERVICE_RESULTS[$service]="SKIP"
            echo -e "[$(printf '%2d' "$CURRENT_SERVICE")/$(printf '%2d' "$TOTAL_SERVICES")] ${service}: ${YELLOW}⚠ SKIP${NC}"
        fi
    done
else
    for service in "${SERVICES_TO_RUN[@]}"; do
        ((CURRENT_SERVICE++))
        run_service_test "$service" || true
    done
fi

# Print summary
print_summary "${SERVICES_TO_RUN[@]}"
