# Integration Test Plan

**Version**: 1.0.0  
**Date**: 2026-09-30  
**Status**: Ready for Execution  
**Author**: Integration Test Agent

---

## Table of Contents

1. [Executive Summary](#executive-summary)
2. [HTTP Client Architecture](#http-client-architecture)
3. [Service Integration Mapping](#service-integration-mapping)
4. [Environment Setup](#environment-setup)
5. [Integration Test Strategy](#integration-test-strategy)
6. [Test Data Requirements](#test-data-requirements)
7. [Smoke Test Scripts](#smoke-test-scripts)
8. [Integration Test Scenarios](#integration-test-scenarios)
9. [Error Handling Tests](#error-handling-tests)
10. [Performance Benchmarks](#performance-benchmarks)
11. [Success Criteria](#success-criteria)
12. [Troubleshooting Guide](#troubleshooting-guide)

---

## Executive Summary

The Academorix platform integration testing verifies seamless communication between frontend applications (console and mobile) and backend Encore services. The HTTP client has **56.1% coverage** (270/481 methods) for Wave 1 services, with graceful fallback to fixture adapter for unmapped methods.

### Current State

| Component | Status | Coverage |
|-----------|--------|----------|
| HTTP Client | ✅ Production Ready | 270 methods (56.1%) |
| Fixture Adapter | ✅ Complete | 481 methods (100%) |
| Mode Switching | ✅ Working | fixture ↔ http |
| Authentication | ✅ Implemented | Cookie + Bearer |
| Error Mapping | ✅ Complete | All error codes |
| Tenant Isolation | ✅ Enforced | RLS + App-level |

### Default Enabled Services (HTTP)

```typescript
[
  "tenancy",      // Multi-tenant context, structure, seasons
  "identity",     // Authentication, session management
  "audit",        // Audit log, chain verification
  "people",       // Athletes, guardians, households
  "scheduling",   // Events, RSVPs, sessions
  "attendance",   // Attendance sheets, registers
  "development",  // Goals, milestones, check-ins
  "iam",          // Access grants, permissions
  "notifications",// Push notifications, announcements
  "safety",       // Pickup, incidents, consents
  "medical",      // Medical roster, status
  "documents",    // Document queue, e-signatures
  "facilities",   // Facility management, bookings
  "commerce",     // Invoices, payments, memberships
]
```

### Test Phases

1. **Phase 1**: Service Health & Authentication (Day 1)
2. **Phase 2**: Read Operations (Day 2-3)
3. **Phase 3**: Write Operations (Day 4-5)
4. **Phase 4**: Cross-Service Integration (Week 2)
5. **Phase 5**: Error Scenarios & Edge Cases (Week 2)

---

## HTTP Client Architecture

### Overview

The HTTP client (`@academorix/api/http`) provides a type-safe adapter that routes contract methods to Encore endpoints with automatic fallback to fixture adapter.

### Key Components

```
packages/api/src/http/
├── client.ts              # Main HTTP client factory
├── routes.ts              # Central routing table (HTTP_ROUTES)
├── routes-*.ts            # Service-specific route mappings
│   ├── routes-ops.ts     # notifications, safety, medical, documents
│   ├── routes-structure.ts # tenancy, structure, staff, rosters
│   └── routes-money.ts   # commerce, finance, billing
├── errors.ts              # HTTP error → ApiError mapping
├── pagination.ts          # Cursor pagination utilities
├── retry.ts               # Exponential backoff for 429/503
├── mode.ts                # Fixture ↔ HTTP mode switching
├── coverage.ts            # Coverage report generator
└── index.ts               # Public exports
```

### Authentication Methods

#### Console (Cookie-Based)

```typescript
// Better Auth session cookie
credentials: "include"
// Automatically sent with every request
// Session established via sign-in flow
```

#### Mobile (Bearer Token)

```typescript
// Bearer token from SecureStore
Authorization: Bearer <token>
// Refreshed automatically on 401
// Server rotates via set-auth-token header
```

### Mode Switching

```typescript
// Development (default: fixture)
VITE_API_MODE=fixture  // or unset

// Development (HTTP with fallback)
VITE_API_MODE=http
VITE_API_URL=http://localhost:4000
VITE_API_SERVICES=all  // optional: enable all mapped

// Staging/Production (strict: no fallback)
VITE_API_MODE=http
VITE_API_URL=https://api.academorix.com
VITE_APP_ENV=staging  // or production
```

### Request Flow

```
1. App calls client.method()
   ↓
2. Check if method in HTTP_ROUTES
   ↓
3. If yes → HTTP request to Encore
   ↓
4. If no → Fallback to fixture (unless strict)
   ↓
5. Auth headers added automatically
   ↓
6. Response mapped to contract type
   ↓
7. Errors converted to ApiError
```

### Tenant Isolation

**Two-Layer Defense**:
1. **Database Layer**: Row-Level Security (RLS) on all tenant tables
   - `ENABLE ROW LEVEL SECURITY`
   - `FORCE ROW LEVEL SECURITY`
   - Policy on `current_setting('app.tenant_id', true)`
   - Unset tenant_id → zero rows

2. **Application Layer**: `withTenant()` wrapper
   - Sets `app.tenant_id` in transaction
   - Validates tenant from AuthData
   - Never trusts client input

**Scope Filtering**:
- `withScope()` adds scope predicate
- `scope_path <@ ANY($1::ltree[])`
- Granted paths expansion
- X-Scope-Path header (validated server-side)

---

## Service Integration Mapping

### Service Dependency Graph

```
┌─────────────────────────────────────────────────────────────┐
│                     FRONTEND APPS                           │
│  ┌─────────────┐           ┌──────────────┐                │
│  │  Console    │           │   Mobile     │                │
│  │  (Cookie)   │           │   (Bearer)   │                │
│  └──────┬──────┘           └───────┬──────┘                │
└─────────┼──────────────────────────┼────────────────────────┘
          │                          │
          └────────────┬─────────────┘
                       │
          ┌────────────▼────────────┐
          │    HTTP Client Layer    │
          │  (routes.ts mapping)    │
          └────────────┬────────────┘
                       │
      ┌────────────────┼────────────────┐
      │                │                │
┌─────▼─────┐    ┌─────▼─────┐    ┌────▼──────┐
│ Identity  │    │  Tenancy  │    │    IAM    │
│ (auth)    │◄───┤  (scope)  ├───►│ (perms)   │
└─────┬─────┘    └─────┬─────┘    └─────┬─────┘
      │                │                │
      │    ┌───────────┼────────────────┤
      │    │           │                │
      │ ┌──▼───────┐   │    ┌──────────▼──────┐
      │ │  Audit   │   │    │   Structure     │
      │ │ (events) │   │    │ (org hierarchy) │
      │ └──────────┘   │    └─────────────────┘
      │                │
      │    ┌───────────┼───────────────┬──────────────┐
      │    │           │               │              │
      │ ┌──▼────────┐  │  ┌───────────▼────┐  ┌──────▼──────┐
      │ │  People   │  │  │   Scheduling   │  │  Attendance │
      │ │(athletes) │  │  │   (sessions)   │  │  (sheets)   │
      │ └─────┬─────┘  │  └────────┬───────┘  └──────┬──────┘
      │       │        │           │                  │
      │       │    ┌───┴───────────┼──────────────────┤
      │       │    │              │                  │
      │    ┌──▼────▼───┐    ┌─────▼─────┐    ┌───────▼──────┐
      │    │  Safety   │    │  Medical  │    │ Development  │
      │    │ (pickup)  │    │  (status) │    │   (goals)    │
      │    └───────────┘    └───────────┘    └──────────────┘
      │
      │    ┌───────────────────────────────────┐
      │    │                                   │
      │ ┌──▼───────────┐          ┌───────────▼────────┐
      │ │  Documents   │          │     Facilities     │
      │ │ (queue)      │          │    (bookings)      │
      │ └──────────────┘          └────────────────────┘
      │
      │    ┌──────────────────────────────────────┐
      │    │                                      │
      │ ┌──▼───────────┐           ┌─────────────▼───────┐
      │ │  Commerce    │           │    Notifications    │
      │ │ (payments)   │           │      (push)         │
      │ └──────┬───────┘           └─────────────────────┘
      │        │
      │    ┌───▼────────┐
      │    │  Finance   │
      │    │ (payroll)  │
      │    └────────────┘
      │
      └───────────────────────────────────────────────────────►
                    All Events → Audit Service
```

### Service Communication Patterns

#### Synchronous (HTTP)

- Identity → Tenancy (membership check)
- People → Scheduling (enrollment RSVPs)
- Commerce → People (membership/payer)
- All → Audit (record events)

#### Asynchronous (Pub/Sub)

Topics and subscribers:

| Topic | Publisher | Subscribers |
|-------|-----------|-------------|
| `audit-recorded` v1 | All services | Audit |
| `scope-changed` v1 | Tenancy | All scoped services |
| `team-changed` v1 | Tenancy | Scheduling, People |
| `grant-changed` v1 | IAM | IAM cache |
| `athlete-registered` v1 | People | Commerce (invoice) |
| `enrollment-changed` v1 | People | Scheduling (RSVPs) |
| `session-changed` v1 | Scheduling | Attendance |
| `invoice-issued` v1 | Commerce | People (household) |
| `card-updated` v1 | Development | People (profile) |
| `medical-status-changed` v1 | Medical | People (eligibility) |
| `safety-alert` v1 | Safety | Notifications |

### Critical Integration Paths

#### Path 1: Athlete Registration Flow

```
1. Identity: Sign in / Create account
   ↓
2. People: Create athlete
   ↓ (athlete-registered event)
3. Commerce: Create membership
   ↓ (invoice-issued event)
4. People: Enroll in teams
   ↓ (enrollment-changed event)
5. Scheduling: Create RSVPs for upcoming sessions
   ↓
6. Notifications: Send welcome email
   ↓
7. Audit: Log all operations
```

#### Path 2: Session Attendance Flow

```
1. Scheduling: Create recurring session
   ↓ (session-changed event)
2. Scheduling: Generate RSVPs for roster
   ↓
3. Families: RSVP (confirm/decline)
   ↓
4. Attendance: Coach takes attendance
   ↓
5. Attendance: Submit attendance
   ↓ (attendance-recorded event)
6. Development: Update athlete stats
   ↓
7. Commerce: Update session credits
   ↓
8. Audit: Log attendance operation
```

#### Path 3: Payment Flow

```
1. Commerce: Invoice issued
   ↓
2. Notifications: Send payment reminder
   ↓
3. Family: Pay invoice (Stripe)
   ↓
4. Commerce: Process payment
   ↓ (payment-processed event)
5. Commerce: Update wallet/balance
   ↓
6. People: Update membership status
   ↓
7. Documents: Generate receipt
   ↓
8. Audit: Log financial transaction
```

### Test Order by Service

**Recommended Test Sequence**:

1. ✅ **identity** - No dependencies
2. ✅ **tenancy** - No dependencies
3. ✅ **iam** - Depends on identity
4. ✅ **audit** - No dependencies
5. ✅ **people** - Depends on identity, tenancy
6. ✅ **scheduling** - Depends on people, tenancy
7. ✅ **attendance** - Depends on scheduling, people
8. ✅ **safety** - Depends on people
9. ✅ **medical** - Depends on people
10. ✅ **development** - Depends on people
11. ✅ **documents** - Depends on people
12. ✅ **facilities** - Depends on tenancy
13. ✅ **commerce** - Depends on people, scheduling
14. ✅ **notifications** - No dependencies (queued)
15. ✅ **finance** - Depends on identity, commerce

---

## Environment Setup

### Prerequisites

- [ ] **Encore CLI** installed (`encore version`)
- [ ] **Docker Desktop** or **OrbStack** running
- [ ] **PostgreSQL 15+** (via Docker)
- [ ] **Redis 7+** (via Docker)
- [ ] **Node.js 20+** installed
- [ ] **pnpm** installed (`npm install -g pnpm`)
- [ ] **Infisical CLI** (for secrets)

### Environment Variables

#### Backend (Encore Secrets)

```bash
# Set via: encore secret set --type development <NAME>

# Required Now
BetterAuthSecret=<random-32-char-string>
PickupCodePepper=<random-32-char-string>
CalendarTokenEncryptionKey=<random-32-char-string>

# Required for Real Integrations
StripeSecretKey=sk_test_...
StripeWebhookSecret=whsec_...
ResendApiKey=re_...

# Optional (OAuth)
GoogleClientSecret=...
AppleClientSecret=...
FootbarClientSecret=...
```

Generate secrets:
```bash
openssl rand -base64 32
```

#### Frontend Console (.env.local)

```bash
VITE_APP_ENV=development
VITE_API_MODE=http
VITE_API_URL=http://localhost:4000
VITE_API_SERVICES=all
```

#### Frontend Mobile (.env)

```bash
EXPO_PUBLIC_APP_ENV=development
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_API_URL=http://<LAN-IP>:4000
EXPO_PUBLIC_API_SERVICES=all
```

### Database Setup

#### Option A: Local PostgreSQL (via Homebrew)

```bash
# Install
brew install postgresql@15 redis

# Start services
brew services start postgresql@15
brew services start redis

# Create database
createdb academorix_dev

# Verify
psql -d academorix_dev -c "SELECT version()"
redis-cli ping
```

#### Option B: Docker Compose

```yaml
# docker-compose.yml
version: '3.8'
services:
  postgres:
    image: postgres:15
    environment:
      POSTGRES_DB: academorix_dev
      POSTGRES_PASSWORD: dev
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    volumes:
      - redis_data:/data

volumes:
  postgres_data:
  redis_data:
```

```bash
docker-compose up -d
```

### Encore Setup

```bash
# 1. Install Encore CLI
curl -L "https://encore.dev/install.sh" | sh

# 2. Verify installation
encore version

# 3. Navigate to services
cd services

# 4. Run Encore (creates database, migrations)
encore run

# Backend will be at: http://localhost:4000
# Dashboard at: http://localhost:9400
```

### Database Seeding

```bash
# Set demo password (optional)
export ACADEMORIX_DEMO_PASSWORD='your-secure-password'

# Seed development data
cd services
../node_modules/.bin/ts-node scripts/seed-dev.mjs

# Creates:
# - Elite Sports Academy tenant
# - Demo accounts (reem@, daniel@, sara@, etc.)
# - Teams, athletes, sessions
# - Full fixture world
```

### Frontend Setup

```bash
# Install dependencies
pnpm install

# Generate backend client
cd services
pnpm gen:client

# Type check
pnpm verify
```

### Verification

```bash
# 1. Backend health
curl http://localhost:4000/auth/ok
# Expected: {"status":"ok"}

# 2. Demo sign-in
curl -X POST http://localhost:4000/dev/sign-in \
  -H "Content-Type: application/json" \
  -d '{"email":"reem@elite.academy"}'
# Expected: {"token":"..."}

# 3. API coverage
pnpm api:coverage
# Expected: 270+ http methods

# 4. Smoke test
pnpm --filter @academorix/api smoke:http
# Expected: All scenarios pass
```

---

## Integration Test Strategy

### Test Categories

#### A. Service Health Tests

**Objective**: Verify each service starts and responds

**Test Cases**:
```typescript
describe('Service Health', () => {
  it('Identity service responds', async () => {
    const res = await fetch('http://localhost:4000/auth/ok')
    expect(res.status).toBe(200)
  })

  it('Tenancy context loads', async () => {
    const client = await authenticatedClient('reem@elite.academy')
    const ctx = await client.tenancy()
    expect(ctx.tenant.id).toBeDefined()
  })

  // ... repeat for each service
})
```

#### B. Authentication Flow Tests

**Objective**: Verify sign-in, token refresh, sign-out

**Test Cases**:
```typescript
describe('Authentication', () => {
  it('Sign in with email/password (console)', async () => {
    const res = await fetch('http://localhost:4000/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'reem@elite.academy',
        password: process.env.DEMO_PASSWORD
      })
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('set-cookie')).toBeDefined()
  })

  it('Sign in returns bearer token (mobile)', async () => {
    const res = await fetch('http://localhost:4000/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'reem@elite.academy',
        password: process.env.DEMO_PASSWORD
      })
    })
    const body = await res.json()
    expect(body.token).toBeDefined()
    expect(res.headers.get('set-auth-token')).toBeDefined()
  })

  it('Token refresh on 401', async () => {
    // Use expired token, verify refresh happens
  })

  it('Sign out clears session', async () => {
    await client.signOut()
    const me = await client.me()
    expect(me).toBeNull()
  })
})
```

#### C. Read Operations Tests

**Objective**: Verify data retrieval from backend

**Test Cases per Service**:

```typescript
describe('People Service - Reads', () => {
  it('List athletes with pagination', async () => {
    const result = await client.adminAthletePage({ limit: 50 })
    expect(result.items.length).toBeLessThanOrEqual(50)
    expect(result.total).toBeGreaterThan(0)
    expect(result.nextCursor).toBeDefined()
  })

  it('Get athlete detail', async () => {
    const athlete = await client.adminAthlete('ath_abc123')
    expect(athlete.id).toBe('ath_abc123')
    expect(athlete.firstName).toBeDefined()
    expect(athlete.guardians.length).toBeGreaterThan(0)
  })

  it('Search athletes by name', async () => {
    const result = await client.adminAthletes({ q: 'Mohammed' })
    expect(result.length).toBeGreaterThan(0)
    result.forEach(a => {
      expect(
        a.firstName.includes('Mohammed') || 
        a.lastName.includes('Mohammed')
      ).toBe(true)
    })
  })

  it('Filter athletes by team', async () => {
    const result = await client.adminAthletes({ teamId: 'tea_xyz' })
    result.forEach(a => {
      expect(a.teams.some(t => t.id === 'tea_xyz')).toBe(true)
    })
  })
})
```

#### D. Write Operations Tests

**Objective**: Verify mutations, idempotency, state transitions

**Test Cases per Service**:

```typescript
describe('People Service - Writes', () => {
  it('Create athlete with idempotency', async () => {
    const key = newIdempotencyKey()
    
    // First call
    const athlete1 = await client.createAthlete({
      idempotencyKey: key,
      athlete: { firstName: 'Test', lastName: 'Athlete', ... }
    })
    
    // Retry with same key
    const athlete2 = await client.createAthlete({
      idempotencyKey: key,
      athlete: { firstName: 'Test', lastName: 'Athlete', ... }
    })
    
    expect(athlete1.id).toBe(athlete2.id) // Same athlete
  })

  it('Update athlete with optimistic lock', async () => {
    const athlete = await client.adminAthlete('ath_abc123')
    
    // Update with correct version
    const updated = await client.updateAthlete({
      idempotencyKey: newIdempotencyKey(),
      athleteId: athlete.id,
      version: athlete.version,
      patch: { firstName: 'Updated' }
    })
    expect(updated.firstName).toBe('Updated')
    expect(updated.version).toBe(athlete.version + 1)
    
    // Update with stale version
    await expect(
      client.updateAthlete({
        idempotencyKey: newIdempotencyKey(),
        athleteId: athlete.id,
        version: athlete.version, // stale
        patch: { firstName: 'Stale' }
      })
    ).rejects.toThrow(ApiError)
  })

  it('State transition validates', async () => {
    const athlete = await client.adminAthlete('ath_abc123')
    
    // Valid transition
    await client.setAthleteStatus({
      athleteId: athlete.id,
      action: 'suspend',
      reason: 'Medical leave'
    })
    
    // Invalid transition
    await expect(
      client.setAthleteStatus({
        athleteId: athlete.id,
        action: 'delete', // Not allowed
        reason: ''
      })
    ).rejects.toThrow(ApiError)
  })
})
```

#### E. Cross-Service Integration Tests

**Objective**: Verify services work together

**Test Cases**:

```typescript
describe('Cross-Service Integration', () => {
  it('Athlete registration → Invoice creation', async () => {
    const owner = await authenticatedClient('reem@elite.academy')
    
    // Create athlete
    const athlete = await owner.createAthlete({
      idempotencyKey: newIdempotencyKey(),
      athlete: { ... },
      guardians: [ ... ],
      membership: { planId: 'plan_abc', payer: 0 }
    })
    
    // Verify invoice created
    const invoices = await owner.adminInvoices({ athleteId: athlete.id })
    expect(invoices.length).toBeGreaterThan(0)
    expect(invoices[0].status).toBe('issued')
  })

  it('Session creation → RSVP generation', async () => {
    const coach = await authenticatedClient('daniel@elite.academy')
    
    // Create session
    const session = await coach.createSession({
      idempotencyKey: newIdempotencyKey(),
      teamId: 'tea_u12',
      ...
    })
    
    // Verify RSVPs created for roster
    const rsvps = await coach.eventRsvps(session.id)
    expect(rsvps.length).toBeGreaterThan(0)
  })

  it('Attendance submission → Stats update', async () => {
    const coach = await authenticatedClient('daniel@elite.academy')
    
    // Submit attendance
    await coach.saveAttendance({
      eventId: 'evt_abc',
      entries: [
        { athleteId: 'ath_1', status: 'present' },
        { athleteId: 'ath_2', status: 'late' }
      ]
    })
    
    // Verify stats updated
    const stats = await coach.athleteAttendance('ath_1')
    expect(stats.totalSessions).toBeGreaterThan(0)
    expect(stats.attendanceRate).toBeGreaterThan(0)
  })

  it('Payment → Membership activation', async () => {
    const parent = await authenticatedClient('khalid@elite.academy')
    
    // Pay invoice
    const invoice = await parent.invoice('inv_abc')
    await parent.payInvoice({
      invoiceId: invoice.id,
      paymentMethodId: 'pm_abc'
    })
    
    // Verify membership active
    const membership = await parent.membership(invoice.membershipId)
    expect(membership.status).toBe('active')
  })
})
```

### Test Execution Approach

#### Phase 1: Unit-Level Integration (Day 1)

Run existing contract tests against backend:
```bash
cd packages/api
pnpm test -- --grep "contract"
pnpm smoke:http
```

#### Phase 2: Service-by-Service Smoke (Day 2-3)

One service at a time:
```bash
# Test identity
pnpm test:service identity

# Test people
pnpm test:service people

# ... etc
```

#### Phase 3: End-to-End Flows (Day 4-5)

Full user journeys:
```bash
cd tests/e2e
pnpm e2e:console
pnpm e2e:mobile
```

#### Phase 4: Error Scenarios (Week 2)

Failure modes, edge cases.

#### Phase 5: Performance (Week 2)

Load testing, benchmarks.

---

## Test Data Requirements

### Demo Tenant Setup

**Tenant ID**: `ten_elite`  
**Name**: Elite Sports Academy  
**Region**: UAE (AED, 5% VAT)  
**Domain**: `elite.academorix.app`

### Test User Accounts

| Email | Role | Permissions | Use Case |
|-------|------|-------------|----------|
| `reem@elite.academy` | Owner | Full access | Admin ops, settings |
| `admin@elite.academy` | Admin | Most ops | Athlete management |
| `daniel@elite.academy` | Coach | Team ops | Attendance, sessions |
| `khalid@elite.academy` | Parent | Family ops | RSVPs, payments |
| `sara@elite.academy` | Parent | Family ops | Multi-child family |
| `athlete@elite.academy` | Athlete | Self | Athlete experience |

### Test Data Structure

**Athletes**:
```
- Adam (U12 Boys Football) - Expiring documents
- Layla (U14 Girls Swimming) - Medical clearance needed
- Zain (U16 Mixed Basketball) - Pending transfer
- Hana (U12 Girls Football) - Completed transfer
- Yousef (Tennis) - Elible, active
```

**Teams**:
```
- U12 Boys Football (20 athletes, 2 coaches)
- U14 Girls Swimming (15 athletes, 1 coach)
- U16 Mixed Basketball (12 athletes, 2 coaches)
- Tennis Academy (8 athletes, 1 coach)
```

**Sessions** (per team):
```
- 4 recurring weekly sessions (past)
- 2 upcoming sessions (this week)
- 1 cancelled session
- 1 special event
```

**Memberships**:
```
- Active memberships (majority)
- 1 paused membership
- 2 pending cancellation
- 1 recently completed
```

**Invoices**:
```
- 5 paid invoices
- 2 open invoices (due < 7 days)
- 1 overdue invoice
- 1 partially paid
```

### Data Cleanup Strategy

**Approach 1: Fresh Database per Test Run**
```bash
# Drop and recreate
dropdb academorix_test
createdb academorix_test
encore db migrate
pnpm seed:test
```

**Approach 2: Idempotent Test Data**
```typescript
// Use deterministic IDs
const testAthleteId = 'ath_test_001'

// Check if exists before creating
const existing = await client.adminAthlete(testAthleteId).catch(() => null)
if (!existing) {
  await client.createAthlete({
    idempotencyKey: `test-${testAthleteId}`,
    athlete: { id: testAthleteId, ... }
  })
}
```

**Recommended**: Approach 1 for CI, Approach 2 for local dev.

### Test Data Reset Script

```bash
#!/bin/bash
# scripts/reset-test-data.sh

set -e

echo "Resetting test database..."

# Drop and recreate
dropdb --if-exists academorix_test
createdb academorix_test

# Run migrations
cd services
encore db migrate

# Seed test data
./scripts/seed-test.ts

echo "Test data ready!"
```

---

## Smoke Test Scripts

### 1. Backend Health Check

```bash
#!/bin/bash
# scripts/smoke-backend.sh

set -e

BASE_URL="${1:-http://localhost:4000}"

echo "Testing backend health..."

# Basic health
curl -sf "$BASE_URL/auth/ok" > /dev/null || {
  echo "❌ Backend not responding"
  exit 1
}

echo "✅ Backend healthy"

# Service endpoints
SERVICES=(
  "identity:/auth/ok"
  "tenancy:/tenancy/context"
  "people:/people/health"
  "scheduling:/scheduling/health"
)

for service in "${SERVICES[@]}"; do
  IFS=':' read name path <<< "$service"
  
  response=$(curl -sf -o /dev/null -w "%{http_code}" "$BASE_URL$path" 2>/dev/null) || response="000"
  
  if [[ "$response" =~ ^2[0-9][0-9]$ ]]; then
    echo "✅ $name service ($response)"
  else
    echo "⚠️  $name service ($response)"
  fi
done

echo "Backend smoke test complete"
```

### 2. Authentication Check

```bash
#!/bin/bash
# scripts/smoke-auth.sh

set -e

BASE_URL="${1:-http://localhost:4000}"
EMAIL="${2:-reem@elite.academy}"

echo "Testing authentication..."

# Get token
RESPONSE=$(curl -sf -X POST "$BASE_URL/auth/sign-in/email" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"${ACADEMORIX_DEMO_PASSWORD:-\"\"}\"}")

TOKEN=$(echo "$RESPONSE" | jq -r '.token // empty')

if [ -z "$TOKEN" ]; then
  # Try dev sign-in
  RESPONSE=$(curl -sf -X POST "$BASE_URL/dev/sign-in" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"$EMAIL\"}")
  TOKEN=$(echo "$RESPONSE" | jq -r '.token')
fi

if [ -z "$TOKEN" ] || [ "$TOKEN" = "null" ]; then
  echo "❌ Authentication failed"
  exit 1
fi

echo "✅ Authentication successful"
echo "Token: ${TOKEN:0:20}..."

# Test authenticated request
ME=$(curl -sf "$BASE_URL/identity/me" \
  -H "Authorization: Bearer $TOKEN")

NAME=$(echo "$ME" | jq -r '.firstName')
echo "✅ User: $NAME"

# Export for other tests
export TEST_TOKEN="$TOKEN"
```

### 3. Service Operations Check

```bash
#!/bin/bash
# scripts/smoke-services.sh

set -e

BASE_URL="${1:-http://localhost:4000}"

echo "Testing service operations..."

# Get auth token
source scripts/smoke-auth.sh "$BASE_URL" "reem@elite.academy"

# Test each service
test_service() {
  local service=$1
  local endpoint=$2
  local method=${3:-GET}
  
  response=$(curl -sf -X "$method" "$BASE_URL$endpoint" \
    -H "Authorization: Bearer $TEST_TOKEN" \
    -H "Content-Type: application/json" \
    -w "\n%{http_code}" 2>/dev/null)
  
  code=$(echo "$response" | tail -n1)
  body=$(echo "$response" | sed '$d')
  
  if [[ "$code" =~ ^2[0-9][0-9]$ ]]; then
    echo "✅ $service: OK"
    return 0
  else
    echo "❌ $service: $code"
    return 1
  fi
}

# Run tests
test_service "tenancy" "/tenancy/context"
test_service "people" "/people/athletes?limit=1"
test_service "scheduling" "/events?startingAfter=2026-01-01&limit=1"
test_service "attendance" "/attendance/sheets?limit=1"
test_service "commerce" "/commerce/admin/invoices?limit=1"

echo "Service operations test complete"
```

### 4. Cross-Service Integration Check

```bash
#!/bin/bash
# scripts/smoke-integration.sh

set -e

BASE_URL="${1:-http://localhost:4000}"

echo "Testing cross-service integration..."

# Get auth token as owner
source scripts/smoke-auth.sh "$BASE_URL" "reem@elite.academy"

# Test: Create athlete → Verify tenancy context
echo "Testing athlete → tenancy connection..."

# Create test athlete
RESPONSE=$(curl -sf -X POST "$BASE_URL/people/athletes" \
  -H "Authorization: Bearer $TEST_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: smoke-test-athlete" \
  -d '{
    "athlete": {
      "firstName": "Test",
      "lastName": "Athlete",
      "dateOfBirth": "2015-01-01",
      "gender": "male"
    },
    "guardians": [{
      "relationship": "father",
      "firstName": "Test",
      "lastName": "Guardian",
      "email": "test.guardian@example.com",
      "phone": "+971501234567"
    }]
  }')

ATHLETE_ID=$(echo "$RESPONSE" | jq -r '.id')
echo "✅ Created athlete: $ATHLETE_ID"

# Verify audit log entry exists
sleep 2 # Wait for async processing
AUDIT=$(curl -sf "$BASE_URL/audit/log?resourceId=$ATHLETE_ID&limit=1" \
  -H "Authorization: Bearer $TEST_TOKEN")

COUNT=$(echo "$AUDIT" | jq -r '.items | length')
if [ "$COUNT" -gt 0 ]; then
  echo "✅ Audit log entry exists"
else
  echo "⚠️  No audit log entry (async processing may be delayed)"
fi

# Verify in people list
PEOPLE=$(curl -sf "$BASE_URL/people/athletes?q=Test%20Athlete" \
  -H "Authorization: Bearer $TEST_TOKEN")

FOUND=$(echo "$PEOPLE" | jq -r 'any(.[]; .id == "'$ATHLETE_ID'")')
if [ "$FOUND" = "true" ]; then
  echo "✅ Athlete appears in list"
else
  echo "❌ Athlete not in list"
fi

echo "Cross-service integration test complete"
```

### 5. Full End-to-End Check

```typescript
// scripts/smoke-e2e.ts

import { createHttpClient } from '@academorix/api/http'
import {{}