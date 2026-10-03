# E2E Test Script for Development Service

## Overview
This script provides comprehensive end-to-end testing for the development service, covering goals, pathways, and awards endpoints.

## Endpoints Tested

### Goal Operations
- `GET /development/athletes/:athleteId/goals` - List athlete's goals
- `GET /development/goals/:goalId` - Get goal detail
- `GET /development/athletes/:athleteId/goal-options` - Get goal creation options
- `GET /development/goals-overview` - Staff goals dashboard
- `POST /development/goals` - Create new goal
- `GET /development/settings/goals` - Goal settings
- `PUT /development/goals/:goalId/decision` - Approve/decline proposed goal
- `POST /development/goals/:goalId/check-ins` - Record goal check-in
- `POST /development/goals/:goalId/cheers` - Guardian cheer
- `PUT /development/goals/:goalId/confirm` - Confirm milestone completion
- `PUT /development/goals/:goalId/extend` - Extend goal due date
- `PUT /development/goals/:goalId/drop` - Drop goal

### Pathway Management
- `GET /development/pathways` - List pathways
- `GET /development/pathways/:id/board` - Pathway board with promotion candidates
- `POST /development/pathways` - Create/update pathway
- `PUT /development/pathways/:pathwayId/recommendations` - Recommend athlete for promotion
- `POST /development/pathways/:pathwayId/promotions` - Promote athlete to next stage

### Award Tracking
- `GET /development/award-templates` - List award templates
- `POST /development/award-templates` - Create/update award template
- `GET /development/awards` - List awards
- `POST /development/awards` - Issue award
- `PUT /development/awards/:awardId/revoke` - Revoke award
- `GET /development/awards/:awardId/share` - Get shareable certificate

## Test Coverage

### Authentication Tests
All endpoints are tested for proper authentication:
- Requests without auth should return 401/403
- Requests with invalid tokens should be rejected

### Authorization Tests
- Staff-only endpoints (pathways, award templates) are protected
- Team-specific permissions are enforced
- Role-based access control is verified

### Validation Tests
- Missing required fields return 400
- Invalid data formats are rejected
- Business rule violations return appropriate errors

### Tenant Isolation Tests
- Goals created by tenant A are not visible to tenant B
- Cross-tenant data access attempts fail
- Tenant context is enforced on all operations

### Idempotency Tests
- Duplicate requests with same idempotency key return same result
- No duplicate entities are created

## Running Tests

### Prerequisites
1. Backend must be running: `cd services && encore run`
2. Service must be accessible at `http://localhost:4000`

### Execute Tests
```bash
./services/development/test-e2e.sh
```

### Custom Port
```bash
SERVICE_PORT=4001 ./services/development/test-e2e.sh
```

## Test Data Strategy
The script uses timestamped identifiers to avoid collisions:
- Test tenant IDs: `tenant_test_<timestamp>`
- Test athlete IDs: `athlete_test_<timestamp>`
- Test goal/pathway/award IDs with timestamps

## Success Criteria
- All tests pass (authentication, authorization, validation, isolation)
- Clear pass/fail output with colored indicators
- Non-zero exit code on failure
- Comprehensive coverage of all public endpoints

## Notes
- This is a lightweight e2e test focused on endpoint connectivity and auth
- Full integration tests are in `*.test.ts` files using Vitest
- Uses curl for HTTP requests (no external dependencies)
- Tests are read-only; no data is persisted

## Related Documentation
- API definitions: `services/development/api-*.ts`
- Domain rules: `@academorix/domain` package
- Business logic: `services/development/{goals,pathways,awards}.ts`
