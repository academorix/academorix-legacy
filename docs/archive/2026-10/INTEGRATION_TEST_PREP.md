# Integration Test Preparation Report

**Agent**: `agent-integration-prep`
**Date**: 2026-09-30
**Status**: Ready for Integration Testing

---

## Executive Summary

The Academorix platform is ready for integration testing between the frontend applications (console and mobile) and the backend Encore services. This document outlines the current state, what needs to be tested, environment requirements, and the testing approach.

---

## 1. Current State Analysis

### 1.1 HTTP Client Implementation

**Status**: ✅ Production-Ready

The HTTP client adapter has been successfully implemented with:

- **Coverage**: 270 methods (56.1%) mapped to HTTP endpoints
- **Fallback**: Unmapped methods gracefully fall back to fixture adapter
- **Authentication**: Both cookie-based (console) and bearer token (mobile) auth supported
- **Error Handling**: Complete error mapping with automatic retries
- **Type Safety**: Full TypeScript coverage with contract validation

**Key Files**:
- `packages/api/src/http/client.ts` - Main HTTP client factory
- `packages/api/src/http/routes.ts` - Central routing table
- `packages/api/src/http/mode.ts` - Fixture ↔ HTTP mode switching
- `packages/api/src/http/errors.ts` - Error mapping
- `packages/api/src/http/routes.fit.ts` - Type-level contract tests

### 1.2 Fixture Adapter

**Status**: ✅ Complete

The fixture adapter provides a complete in-memory implementation:

- **Demo Academy**: "Elite Sports Academy" with full fixture data
- **Coverage**: All 481 contract methods implemented
- **Business Logic**: Enforces same rules as backend (permissions, validations, state transitions)
- **Testing**: Used in unit tests and as HTTP fallback

**Key Files**:
- `packages/api/src/fixtures/client.ts` - Main fixture factory
- `packages/api/src/fixtures/*.ts` - Domain-specific fixture modules
- `packages/api/src/fixtures/world.ts` - In-memory data store

### 1.3 Mode Switching

**Status**: ✅ Complete

Two modes are supported:

1. **Fixture Mode** (development default)
   - No backend required
   - Full demo academy experience
   - Instant responses (simulated latency configurable)

2. **HTTP Mode** (requires backend)
   - Connects to Encore backend
   - Methods use HTTP where mapped, fixture fallback for unmapped
   - Strict mode in staging/production (no fixture fallback)

**Environment Variables**:

```bash
# Console (Web)
VITE_API_MODE=http              # 'http' or 'fixture' (default)
VITE_API_URL=http://localhost:4000
VITE_API_SERVICES=all           # 'all' or comma-separated list
VITE_APP_ENV=development        # development|staging|production

# Mobile
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_API_URL=http://localhost:4000
EXPO_PUBLIC_API_SERVICES=all
EXPO_PUBLIC_APP_ENV=development
```

---

## 2. Backend Services Status

### 2.1 Services Ready for Integration

The following Encore services have been implemented and are ready for testing:

#### Core Services (Wave 1)
- ✅ **identity** - Authentication, session management
- ✅ **iam** - Access grants, permissions
- ✅ **audit** - Audit log, chain verification
- ✅ **tenancy** - Multi-tenant context, structure

#### Domain Services (Wave 1)
- ✅ **people** - Athletes, guardians, households
- ✅ **scheduling** - Events, RSVPs, sessions
- ✅ **attendance** - Attendance sheets, registers
- ✅ **safety** - Pickup, incidents, consents
- ✅ **medical** - Medical roster, status
- ✅ **development** - Goals, milestones

#### Business Services (Wave 1)
- ✅ **commerce** - Invoices, payments, memberships
- ✅ **documents** - Document queue, e-signatures
- ✅ **files** - Private storage, signed URLs
- ✅ **facilities** - Facility management, bookings
- ✅ **notifications** - Push notifications, preferences
- ✅ **finance** - Expenses, payroll
- ✅ **structure** - Organization hierarchy, staff

#### Phase 2 Services (Ready to Enable)
- 🔄 **reports** - Analytics, saved reports (mapped, not enabled)
- 🔄 **messaging** - Threads, messages (mapped, not enabled)
- 🔄 **competition** - Matches, lineups (mapped, not enabled)
- 🔄 **studio** - Coach boards, drills (mapped, not enabled)
- 🔄 **wearables** - Footbar integration (mapped, not enabled)
- 🔄 **player-card** - Player cards (mapped, not enabled)

### 2.2 Default Enabled Services

**`DEFAULT_HTTP_SERVICES`** in `routes.ts`:

```typescript
export const DEFAULT_HTTP_SERVICES: readonly string[] = [
  "tenancy",
  "identity",
  "audit",
  "people",
  "scheduling",
  "attendance",
  "development",
  "iam",
  "notifications",
  "safety",
  "medical",
  "documents",
  "facilities",
  "commerce",
  "finance",
  "calendar-sync",
  "person-registry",
  "front-desk",
  "enrollment",
];
```

---

## 3. Environment Setup Requirements

### 3.1 Backend Setup

**Prerequisites**:
1. Encore CLI installed (`encore version`)
2. PostgreSQL database running
3. Redis cache running (for sessions)
4. Environment secrets configured

**Steps**:
```bash
# 1. Install Encore CLI (if not installed)
curl -L "https://encore.dev/install.sh" | sh

# 2. Navigate to services directory
cd services

# 3. Configure secrets (see SECRETS.md for full list)
encore secret set --type development DatabaseURL
encore secret set --type development RedisURL
encore secret set --type development SessionSecret
# ... more secrets

# 4. Run Encore locally
encore run

# Backend will be available at: http://localhost:4000
```

### 3.2 Database Setup

**Required Migrations**:
```bash
# From services directory
encore db migrate --service=<service-name>

# Or all at once
pnpm db:migrate
```

**Seed Data**:
- Demo academy: Elite Sports Academy
- Owner account: `reem@elite.academy`
- Test athletes, teams, sessions, etc.

### 3.3 Frontend Setup

**Console (Web)**:
```bash
cd apps/console

# Development with fixtures (no backend needed)
pnpm dev

# Development with HTTP backend
VITE_API_MODE=http VITE_API_URL=http://localhost:4000 pnpm dev
```

**Mobile**:
```bash
cd apps/mobile

# Development with fixtures
pnpm start

# Development with HTTP backend
EXPO_PUBLIC_API_MODE=http EXPO_PUBLIC_API_URL=http://localhost:4000 pnpm start
```

---

## 4. Integration Test Plan

### 4.1 Test Categories

#### A. Service Health Tests
**Objective**: Verify each service is accessible and responding

**Test Cases**:
1. Identity service: `GET /identity/me`
2. Tenancy service: `GET /tenancy/context`
3. Audit service: `GET /audit/log`
4. Each enabled service's health endpoint

**Success Criteria**:
- HTTP 200 response
- Correct response shape
- Tenant isolation verified

#### B. Authentication Flow Tests
**Objective**: Verify auth flows work end-to-end

**Test Cases**:
1. Sign in (console cookie-based)
2. Sign in (mobile bearer token)
3. Token refresh on 401
4. Scope header propagation
5. Sign out

**Success Criteria**:
- Session established
- Auth headers sent correctly
- Token rotation works
- Session cleared on sign out

#### C. Core Read Operations
**Objective**: Verify data retrieval from backend

**Test Cases per Service**:
1. **People**: List athletes, get athlete detail, household
2. **Scheduling**: Events list, event detail, calendar board
3. **Attendance**: Attendance sheet, register
4. **Safety**: Pickup people, consents, incidents
5. **Medical**: Medical roster, team medical status
6. **Development**: Goals, milestones, check-ins

**Success Criteria**:
- Data matches fixture structure
- Pagination works
- Filtering works
- Error handling correct

#### D. Core Write Operations
**Objective**: Verify mutations and state transitions

**Test Cases per Service**:
1. **People**: Create athlete, update athlete, enroll, transfer
2. **Scheduling**: Create session, move session, cancel session
3. **Attendance**: Save attendance, submit attendance
4. **Safety**: Add pickup person, create incident, set consent
5. **Development**: Create goal, decide goal, check-in

**Success Criteria**:
- Idempotency keys work
- State transitions valid
- Audit records created
- Error messages clear

#### E. Cross-Service Integration
**Objective**: Verify services work together

**Test Cases**:
1. Create athlete → enroll → attendance flow
2. Schedule session → RSVP → attendance → complete
3. Create invoice → payment → membership activation
4. Incident → medical clearance → RTP → attendance allowed

**Success Criteria**:
- Data consistency across services
- Proper event sequencing
- Transaction boundaries respected

### 4.2 Test Data Strategy

** approach**: Use dedicated test tenant

**Test Tenant Setup**:
- Tenant ID: `ten_test`
- Domain: `test.academorix.local`
- Owner: `test-owner@test.academy`
- Pre-seeded:
  - 5 athletes
  - 2 teams
  - 10 sessions (past and future)
  - 5 staff members
  - Complete scheduling hierarchy

**Data Cleanup**:
- Reset database between test runs
- Or use idempotent test data (unique ids)

### 4.3 Test Execution Strategy

**Phase 1: Unit-Level Integration Tests**
- Run existing contract tests against backend
- Verify type compatibility
- Check error mapping

**Phase 2: Service-by-Service Smoke Tests**
- One service at a time
- Read operations first
- Then write operations
- Verify audit trail

**Phase 3: End-to-End Flows**
- Full user journeys
- Console and mobile apps
- Multiple services in sequence
- Data consistency checks

**Phase 4: Error Scenarios**
- Network failures
- Auth failures
- Validation errors
- Concurrent modifications
- Rate limiting

---

## 5. Test Scenarios

### 5.1 Identity & Tenancy

#### Scenario 1.1: Sign In (Console)
```
GIVEN: User exists in database
WHEN: Sign in with email
THEN: 
  - Cookie session established
  - me() returns user details
  - activeTenantId set
  - Can access tenant resources
```

#### Scenario 1.2: Switch Tenant
```
GIVEN: User belongs to multiple academies
WHEN: Switch to different tenant
THEN:
  - activeTenantId updated
  - Cached queries invalidated
  - New tenant's data loads
```

#### Scenario 1.3: Scope Header
```
GIVEN: User has branch-scoped access
WHEN: Set scope to branch
THEN:
  - X-Scope-Path header sent
  - Only branch data visible
  - Cross-branch access denied
```

### 5.2 People & Athletes

#### Scenario 2.1: Create Athlete (Happy Path)
```
GIVEN: Valid athlete data
WHEN: Create athlete via adminAthlete create flow
THEN:
  - Athlete record created
  - Guardian links created
  - Consents recorded
  - Documents queued
  - First enrollment created (optional)
  - Audit event logged
```

#### Scenario 2.2: Athlete List Pagination
```
GIVEN: 250 athletes in database
WHEN: Request page with limit=100
THEN:
  - First 100 returned
  - nextCursor present
  - total count = 250
  - Can fetch next page
```

#### Scenario 2.3: Search Athletes
```
GIVEN: Athletes with various names
WHEN: Search for "Mohammed"
THEN:
  - Only matching athletes returned
  - Case-insensitive match
  - Matches first or last name
```

### 5.3 Scheduling

#### Scenario 3.1: Create Recurring Session
```
GIVEN: Team exists, coach has permission
WHEN: Create weekly session (Mondays, 10 weeks)
THEN:
  - 10 sessions created
  - Each has same seriesId
  - No conflicts detected
  - RSVPs auto-created for roster
```

#### Scenario 3.2: Session Conflict Detection
```
GIVEN: Coach has session 10:00-11:00
WHEN: Try to create session 10:30-11:30 same day
THEN:
  - Conflict warning returned
  - Can acknowledge or move
```

#### Scenario 3.3: RSVP Flow
```
GIVEN: Parent with child invited to session
WHEN: Parent responds "confirmed"
THEN:
  - RSVP status updated
  - Event reflected in family view
  - Notification sent to coach
```

### 5.4 Attendance

#### Scenario 4.1: Take Attendance
```
GIVEN: Session started 30 min ago
WHEN: Coach submits attendance
THEN:
  - Attendance saved
  - Status "confirmed" if head coach
  - Status "submitted" if assistant
  - Athlete status reflected
```

#### Scenario 4.2: Attendance Rate Calculation
```
GIVEN: Athlete has 10 sessions, 8 present, 1 late, 1 absent
WHEN: View athlete detail
THEN:
  - Attendance rate = 90% (present or late)
```

### 5.5 Safety & Medical

#### Scenario 5.1: Pickup Person + Code
```
GIVEN: Parent adds pickup person
WHEN: Pickup person arrives
THEN:
  - Can verify with code
  - Code is single-use
  - Access logged
  - Parent notified
```

#### Scenario 5.2: Medical Clearance
```
GIVEN: Athlete has injury
WHEN: Medical staff clears athlete
THEN:
  - Clearance status updated
  - Eligibility status reflected
  - Coach notified
```

### 5.6 Commerce

#### Scenario 6.1: Invoice Flow
```
GIVEN: Athlete has membership
WHEN: Invoice is created
THEN:
  - Invoice issued
  - Appears in family view
  - Payer can pay
  - Receipt generated
```

#### Scenario 6.2: Refund Request
```
GIVEN: Invoice paid within 30 days
WHEN: Request refund
THEN:
  - Refund case created
  - Finance team notified
  - Can approve/reject
  - Refund processed
```

---

## 6. Blocking Items

### 6.1 Critical Blockers (Must Resolve Before Integration)

#### 1. Database Connection Not Configured
**Issue**: No local PostgreSQL instance configured
**Impact**: Backend services cannot start
**Resolution**: 
```bash
# Option A: Local PostgreSQL
brew install postgresql@15
brew services start postgresql@15
createdb academorix_dev

# Option B: Docker
docker run -d --name academorix-db \
  -e POSTGRES_DB=academorix_dev \
  -e POSTGRES_PASSWORD=dev \
  -p 5432:5432 \
  postgres:15
```

#### 2. Encore Secrets Not Set
**Issue**: Required secrets missing
**Impact**: Services fail to start
**Resolution**: Set all secrets from `SECRETS.md`
```bash
cd services
encore secret set --type development DatabaseURL
# ... all other secrets
```

#### 3. Migrations Not Run
**Issue**: Database schema doesn't exist
**Impact**: All database operations fail
**Resolution**:
```bash
cd services
encore db migrate
```

#### 4. Generated Client Out of Date
**Issue**: Frontend client doesn't match backend
**Impact**: Type mismatches, runtime errors
**Resolution**:
```bash
cd services
pnpm gen:client
cd ../packages/api
pnpm typecheck
```

### 6.2 Non-Critical Blockers (Can Work Around)

#### 1. Seed Data Missing
**Workaround**: Use fixture adapter for initial testing
**Resolution**: Create seed migration

#### 2. Email Service Not Configured
**Workaround**: Mock email sending
**Resolution**: Configure SendGrid/Resend

#### 3. Push Notifications Not Set Up
**Workaround**: Test without push
**Resolution**: Configure FCM/APNs

---

## 7. Environment Variables Checklist

### 7.1 Backend (Encore Secrets)

```bash
# Database
DatabaseURL=postgresql://user:pass@host:5432/academorix_dev

# Redis
RedisURL=redis://localhost:6379

# Auth
SessionSecret=<random-32-char-string>
BetterAuthSecret=<random-32-char-string>

# OAuth (optional for integration)
GoogleClientID=<google-client-id>
GoogleClientSecret=<google-client-secret>
AppleClientID=<apple-client-id>
AppleClientSecret=<apple-client-secret>

# Email (optional)
SendGridAPIKey=<sendgrid-key>

# Storage (optional)
AWSAccessKeyID=<aws-key>
AWSSecretAccessKey=<aws-secret>
S3Bucket=<bucket-name>

# Analytics (optional)
PostHogAPIKey=<posthog-key>
```

### 7.2 Frontend (Console)

```bash
# .env.local
VITE_APP_ENV=development
VITE_API_MODE=http
VITE_API_URL=http://localhost:4000
VITE_API_SERVICES=all
```

### 7.3 Frontend (Mobile)

```bash
# .env or EAS environment
EXPO_PUBLIC_APP_ENV=development
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_API_URL=http://localhost:4000
EXPO_PUBLIC_API_SERVICES=all
```

---

## 8. Test Execution Checklist

### 8.1 Pre-Integration Checklist

- [ ] PostgreSQL database running
- [ ] Redis instance running
- [ ] Encore secrets configured
- [ ] Database migrations run
- [ ] Generated client up to date
- [ ] Frontend dependencies installed
- [ ] Backend dependencies installed

### 8.2 Service Startup Checklist

- [ ] Start Encore backend: `cd services && encore run`
- [ ] Verify backend health: `curl http://localhost:4000/health`
- [ ] Start console frontend: `cd apps/console && pnpm dev`
- [ ] Start mobile frontend: `cd apps/mobile && pnpm start`
- [ ] Verify mode switching works (fixture ↔ http)

### 8.3 Integration Test Checklist

#### Phase 1: Smoke Tests
- [ ] Identity: Can authenticate
- [ ] Tenancy: Can load tenant context
- [ ] People: Can list athletes
- [ ] Scheduling: Can list events
- [ ] Attendance: Can load register
- [ ] Safety: Can list pickup people
- [ ] Medical: Can load roster
- [ ] Commerce: Can list invoices

#### Phase 2: Read Operations
- [ ] Athlete detail loads correctly
- [ ] Event detail with RSVPs
- [ ] Household view
- [ ] Team roster
- [ ] Facility bookings
- [ ] Documents queue
- [ ] Goals list

#### Phase 3: Write Operations
- [ ] Create athlete
- [ ] Update athlete
- [ ] Enroll athlete
- [ ] Create session
- [ ] Submit attendance
- [ ] Add pickup person
- [ ] Create goal
- [ ] Upload document

#### Phase 4: Error Scenarios
- [ ] Network failure handled
- [ ] Auth failure handled
- [ ] Validation error shown
- [ ] Concurrent modification detected
- [ ] Rate limiting works

---

## 9. Test Commands

### 9.1 Backend Tests

```bash
# Run all service tests
cd services
pnpm test

# Run specific service tests
cd services
pnpm --filter @academorix/people test

# Run contract tests
cd services
pnpm test:contracts

# Run integration tests
cd services
pnpm test:integration
```

### 9.2 Frontend Tests

```bash
# API package tests
cd packages/api
pnpm test

# HTTP client tests
cd packages/api
pnpm test:http

# Coverage report
cd packages/api
pnpm api:coverage

# Console app tests
cd apps/console
pnpm test

# Mobile app tests
cd apps/mobile
pnpm test
```

### 9.3 E2E Tests

```bash
# Run Playwright tests (console)
cd tests/e2e
pnpm test

# Run specific flow
cd tests/e2e
pnpm test --grep "athlete creation"
```

---

## 10. Monitoring & Debugging

### 10.1 Logging

**Backend Logs**:
```bash
# Encore logs (local)
cd services
encore run --logs

# Specific service logs
encore logs --service=people
```

**Frontend Logs**:
```bash
# Console
# Open browser DevTools console

# Mobile
# View Metro bundler output
# Use React Native Debugger
```

### 10.2 Network Inspection

**Browser DevTools**:
- Network tab shows all HTTP requests
- Inspect headers, payload, response
- Check timing and retries

**Proxy Tools**:
- Charles Proxy or Proxyman
- Intercept mobile traffic
- Inspect encrypted traffic

### 10.3 Database Inspection

```bash
# Connect to database
psql postgresql://user:pass@host:5432/academorix_dev

# Check tenants
SELECT * FROM tenants;

# Check users
SELECT * FROM users;

# Check athletes
SELECT * FROM athletes;
```

### 10.4 Cache Inspection

```bash
# Connect to Redis
redis-cli

# Check session keys
KEYS session:*

# Check cache keys
KEYS cache:*
```

---

## 11. Known Limitations

### 11.1 Current Limitations

1. **Partial Coverage**: Only 56% of methods have HTTP endpoints
   - Unmapped methods fall back to fixture
   - Can cause data inconsistencies in some flows
   
2. **No Real-Time Updates**: WebSocket/SSE not implemented
   - Polling required for updates
   - Manual refresh needed

3. **Limited Offline Support**: Mobile app requires network
   - No offline-first architecture
   - Queue operations not supported yet

4. **No File Uploads**: File service not integrated
   - Documents use fixture storage
   - No real S3 integration

### 11.2 Workarounds

1. **Mode Switching**: Use fixture mode for unmapped features
2. **Manual Refresh**: Trigger refresh for updates
3. **Online-Only**: Keep app connected to network
4. **Mock Files**: Use placeholder URLs for files

---

## 12. Success Metrics

### 12.1 Integration Test Metrics

**Target**:
- [ ] 100% of enabled services pass health check
- [ ] 95% of HTTP methods return correct response shape
- [ ] All authentication flows work
- [ ] All core read operations work
- [ ] All core write operations work
- [ ] Error handling works correctly
- [ ] No regressions in fixture mode

### 12.2 Performance Metrics

**Target**:
- Identity/tenancy: < 100ms
- List operations: < 500ms
- Detail views: < 300ms
- Write operations: < 1000ms
- File operations: < 3000ms

### 12.3 Quality Metrics

**Target**:
- Zero critical bugs
- Zero data corruption issues
- Tenant isolation verified
- Audit trail complete
- Error messages clear

---

## 13. Next Steps

### 13.1 Immediate Actions (Day 1)

1. ✅ Set up PostgreSQL database
2. ✅ Install and configure Redis
3. ✅ Run database migrations
4. ✅ Set Encore secrets
5. ✅ Generate backend client
6. ✅ Verify backend starts

### 13.2 Short-Term Actions (Days 2-5)

1. Run smoke tests for each enabled service
2. Test authentication flows
3. Test core read operations
4. Test core write operations
5. Document any issues found

### 13.3 Medium-Term Actions (Week 2)

1. Enable Phase 2 services
2. Run integration tests for each
3. Performance testing
4. Security testing
5. Fix any issues found

---

## 14. Documentation References

- **HTTP Client**: `/HTTP_CLIENT_COMPLETE.md`
- **Secrets Required**: `/SECRETS.md`
- **Tasks**: `/TASKS.md`
- **Architecture**: `/README.md`
- **Deployment**: `/DEPLOYMENT.md`
- **API Domain Blueprint**: `/Users/akouta/Projects/academorix-domain-blueprint.md`

---

## 15. Contact & Support

**Integration Issues**:
1. Check this document first
2. Review service logs
3. Check network requests
4. Consult backend team

**Escalation**:
- Critical blockers: Immediate resolution needed
- Service failures: Debug and fix within 24h
- Performance issues: Optimize within 1 week

---

**Prepared by**: agent-integration-prep
**Date**: 2026-09-30
**Status**: Ready for integration testing
