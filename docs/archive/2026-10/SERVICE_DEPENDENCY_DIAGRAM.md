# Service Dependency Diagram

**Version**: 1.0  
**Date**: 2026-09-30

---

## Visual Architecture

```
╔════════════════════════════════════════════════════════════════════════════╗
║                         FRONTEND APPLICATIONS                              ║
╠════════════════════════════════════════════════════════════════════════════╣
║                                                                            ║
║  ┌──────────────────┐                    ┌──────────────────┐              ║
║  │   Console App    │                    │   Mobile App     │              ║
║  │   (React + Vite) │                    │   (Expo)         │              ║
║  │                  │                    │                  │              ║
║  │  • Cookie auth   │                    │  • Bearer token  │              ║
║  │  • Admin UI      │                    │  • Family UI     │              ║
║  │  • Dashboard     │                    │  • Coach UI      │              ║
║  └────────┬─────────┘                    └────────┬─────────┘              ║
║           │                                        │                        ║
╚───────────┼────────────────────────────────────────┼────────────────────────╝
            │                                        │
            └────────────────┬───────────────────────┘
                             │
                  ╔══════════▼══════════╗
                  ║   HTTP Client Layer ║
                  ║  (packages/api)    ║
                  ║                     ║
                  ║ • Route mapping    ║
                  ║ • Auth handling    ║
                  ║ • Error mapping    ║
                  ╚══════════┬══════════╝
                             │
            ┌────────────────┴────────────────┐
            │  Mode Switching & Fallback      │
            │  (fixture ⇄ http)               │
            └────────────────┬────────────────┘
                             │
╔════════════════════════════▼═══════════════════════════════════════════════╗
║                         ENCORE BACKEND SERVICES                            ║
╠════════════════════════════════════════════════════════════════════════════╣
║                                                                             ║
║  ┌──────────────────────────────────┐   ┌───────────────────────────────┐ ║
║  │      CORE SERVICES (Layer 1)     │   │  AUDIT (Event Sink)            │ ║
║  │                                  │   │                                │ ║
║  │  ┌────────────┐  ┌─────────────┐ │   │  • Append-only log            │ ║
║  │  │  Identity  │◄─┤   Tenancy   │ │   │  • Hash chain                 │ ║
║  │  │            │  │             │ │   │  • Record viewing              │ ║
║  │  │ • Auth     │  │ • Tenant    │ │   │                                │ ║
║  │  │ • Session  │  │ • Scope     │ │   │  All Services ─────► Audit    │ ║
║  │  │ • Persons  │  │ • Structure │ │   │                                │ ║
║  │  └─────┬──────┘  └──────┬──────┘ │   └───────────────────────────────┘ ║
║  │        │                │        │                                      ║
║  │  ┌─────▼────────────────▼─────┐  │                                      ║
║  │  │           IAM               │  │                                      ║
║  │  │                             │  │                                      ║
║  │  │ • Access grants             │  │                                      ║
║  │  │ • Permission checks         │  │                                      ║
║  │  │ • Role management           │  │                                      ║
║  │  └─────────────────────────────┘  │                                      ║
║  └──────────────────────────────────┘                                      ║
║                                                                             ║
║  ┌──────────────────────────────────────────────────────────────────────┐  ║
║  │                    DOMAIN SERVICES (Layer 2)                         │  ║
║  │                                                                       │  ║
║  │  ┌───────────────┐     ┌────────────────┐     ┌──────────────┐     │  ║
║  │  │    People      │────►│   Scheduling    │────►│  Attendance │     │  ║
║  │  │                │     │                 │     │              │     │  ║
║  │  │ • Athletes     │     │ • Sessions      │     │ • Sheets     │     │  ║
║  │  │ • Guardians    │     │ • Events        │     │ • Registers  │     │  ║
║  │  │ • Households   │     │ • RSVPs         │     │ • Analytics  │     │  ║
║  │  │ • Enrollments  │     │ • Calendar      │     │              │     │  ║
║  │  └────────┬───────┘     └────────┬─────────┘     └──────┬───────┘     │  ║
║  │           │                      │                      │            │  ║
║  │           └──────────────────────┴──────────────────────┘            │  ║
║  │                                  │                                   │  ║
║  │  ┌───────────────────────────────▼───────────────────────────────┐  │  ║
║  │  │              SAFETY & MEDICAL (Layer 3)                        │  │  ║
║  │  │                                                                 │  │  ║
║  │  │  ┌───────────────┐       ┌────────────────┐                   │  │  ║
║  │  │  │    Safety      │       │     Medical    │                   │  │  ║
║  │  │  │                │       │                │                   │  │  ║
║  │  │  │ • Pickup       │       │ • Roster       │                   │  │  ║
║  │  │  │ • Incidents    │       │ • Clearances   │                   │  │  ║
║  │  │  │ • Consents     │       │ • RTP          │                   │  │  ║
║  │  │  │ • Emergencies   │       │ • Status       │                   │  │  ║
║  │  │  └────────────────┘       └────────────────┘                   │  │  ║
║  │  └─────────────────────────────────────────────────────────────────┘  │  ║
║  │                                                                        │  ║
║  │  ┌─────────────────────────────────────────────────────────────────┐   │  ║
║  │  │            DEVELOPMENT & DOCUMENTS (Layer 3)                    │   │  ║
║  │  │                                                                  │   │  ║
║  │  │  ┌─────────────────┐      ┌──────────────────┐                  │   │  ║
║  │  │  │  Development    │      │    Documents     │                  │   │  ║
║  │  │  │                 │      │                  │                  │   │  ║
║  │  │  │ • Goals         │      │ • Queue          │                  │   │  ║
║  │  │  │ • Milestones    │      │ • Templates      │                  │   │  ║
║  │  │  │ • Check-ins     │      │ • E-signatures   │                  │   │  ║
║  │  │  └─────────────────┘      └──────────────────┘                  │   │  ║
║  │  └──────────────────────────────────────────────────────────────────┘   │  ║
║  └──────────────────────────────────────────────────────────────────────────┘  ║
║                                                                                ║
║  ┌────────────────────────────────────────────────────────────────────────┐  ║
║  │                  BUSINESS SERVICES (Layer 4)                           │  ║
║  │                                                                         │  ║
║  │  ┌──────────────┐  ┌───────────────┐  ┌──────────────┐              │  ║
║  │  │   Commerce    │  │  Facilities   │  │ Notifications │              │  ║
║  │  │               │  │               │  │               │              │  ║
║  │  │ • Invoices    │  │ • Venues      │  │ • Push        │              │  ║
║  │  │ • Payments    │  │ • Bookings    │  │ • Email       │              │  ║
║  │  │ • Memberships │  │ • Resources   │  │ • Preferences │              │  ║
║  │  │ • Wallet      │  │ • Calendar    │  │ • Announcements│             │  ║
║  │  └───────┬───────┘  └───────────────┘  └───────────────┘              │  ║
║  │          │                                                              │  ║
║  │          │       ┌────────────────┐                                    │  ║
║  │          └──────►│    Finance     │                                    │  ║
║  │                  │                │                                    │  ║
║  │                  │ • Expenses     │                                    │  ║
║  │                  │ • Payroll      │                                    │  ║
║  │                  │ • Vendors      │                                    │  ║
║  │                  └────────────────┘                                    │  ║
║  └────────────────────────────────────────────────────────────────────────┘  ║
╚═══════════════════════════════════════════════════════════════════════════════╝

                             │
                             │ Pub/Sub
                             ▼

╔═════════════════════════════════════════════════════════════════════════════╗
║                           EVENT FLOW                                         ║
╠═════════════════════════════════════════════════════════════════════════════╣
║                                                                               ║
║  Publishers                        Topics                         Subscribers ║
║  ─────────────────────────────────────────────────────────────────────────── ║
║                                                                               ║
║  All Services  ────────────►  audit-recorded v1  ──────►  Audit             ║
║                                                                               ║
║  Tenancy       ────────────►  scope-changed v1   ──────►  All scoped        ║
║                ────────────►  team-changed v1     ──────►  Scheduling, People ║
║                                                                               ║
║  IAM           ────────────►  grant-changed v1   ──────►  IAM (cache)        ║
║                                                                               ║
║  People        ────────────►  athlete-registered v1 ──►  Commerce           ║
║                ────────────►  enrollment-changed v1 ───►  Scheduling          ║
║                ────────────►  guardian-linked v1   ───►  Safety              ║
║                                                                               ║
║  Scheduling    ────────────►  session-changed v1  ────►  Attendance          ║
║                ────────────►  roster-changed v1    ───►  People              ║
║                                                                               ║
║  Commerce      ────────────►  invoice-issued v1   ───►  People, Notif       ║
║                                                                               ║
║  Development   ────────────►  card-updated v1     ───►  People              ║
║                                                                               ║
║  Medical       ────────────►  medical-status-changed v1 ► People           ║
║                                                                               ║
║  Safety        ────────────►  safety-alert v1     ───►  Notifications       ║
║                                                                               ║
╚═════════════════════════════════════════════════════════════════════════════╝
```

---

## Service Layers

### Layer 1: Core Services (No Dependencies)

| Service | Purpose | HTTP Enabled |
|---------|---------|--------------|
| **Identity** | Authentication, sessions, persons | ✅ Yes |
| **Tenancy** | Tenant context, scope tree, structure | ✅ Yes |
| **IAM** | Access grants, permissions, roles | ✅ Yes |
| **Audit** | Event logging, chain verification | ✅ Yes |

**Characteristics**:
- No cross-service dependencies
- Provide foundational capabilities
- All other services depend on these

### Layer 2: Domain Services (Depend on Core)

| Service | Purpose | Dependencies | HTTP Enabled |
|---------|---------|--------------|--------------|
| **People** | Athletes, guardians, households, enrollments | Identity, Tenancy, IAM | ✅ Yes |
| **Scheduling** | Sessions, events, RSVPs, calendar | People, Tenancy | ✅ Yes |
| **Attendance** | Attendance sheets, registers, analytics | Scheduling, People | ✅ Yes |

**Characteristics**:
- Depend on Layer 1 services
- Core domain model
- High traffic volume

### Layer 3: Safety & Compliance Services

| Service | Purpose | Dependencies | HTTP Enabled |
|---------|---------|--------------|--------------|
| **Safety** | Pickup, incidents, consents, emergencies | People | ✅ Yes |
| **Medical** | Medical roster, clearances, RTP | People, Safety | ✅ Yes |
| **Development** | Goals, milestones, check-ins | People | ✅ Yes |
| **Documents** | Document queue, templates, e-signatures | People, Files | ✅ Yes |

**Characteristics**:
- Special PII handling
- Strict access controls
- Audit logging required

### Layer 4: Business Services

| Service | Purpose | Dependencies | HTTP Enabled |
|---------|---------|--------------|--------------|
| **Commerce** | Invoices, payments, memberships, wallets | People, Scheduling | ✅ Yes |
| **Facilities** | Venues, bookings, resources | Tenancy | ✅ Yes |
| **Notifications** | Push, email, preferences, announcements | Identity | ✅ Yes |
| **Finance** | Expenses, payroll, vendors | Identity, Commerce | ✅ Yes |

**Characteristics**:
- Financial data (minor units)
- External integrations (Stripe, email)
- Batch processing

---

## Critical Integration Paths

### Path 1: Athlete Onboarding Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                  ATHLETE ONBOARDING FLOW                        │
└─────────────────────────────────────────────────────────────────┘

1. Identity: Create account / Sign in
   ↓
2. Tenancy: Get tenant context
   ↓
3. People: Create athlete record
   │  POST /people/athletes
   │  └─► audit-recorded
   ↓
4. People: Link guardians
   │  POST /people/athletes/:id/guardians
   │  └─► guardian-linked
   ↓
5. People: Create enrollment
   │  POST /people/enrollments
   │  └─► enrollment-changed
   ↓
6. Commerce: Create membership + Invoice
   │  (triggered by athlete-registered)
   │  POST /commerce/memberships
   │  POST /commerce/invoices
   │  └─► invoice-issued
   ↓
7. Scheduling: Generate RSVPs for upcoming sessions
   │  (triggered by enrollment-changed)
   │  POST /events/:id/rsvps
   ↓
8. Notifications: Send welcome email
   │  POST /notifications/email
   ↓
9. Audit: Log entire flow
   └─► Multiple audit events

Response Time: ~2-3s (async)
Events Generated: 5-8
Services Involved: 7
```

### Path 2: Session Management Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                  SESSION MANAGEMENT FLOW                        │
└─────────────────────────────────────────────────────────────────┘

1. Scheduling: Create recurring session
   │  POST /events
   │  └─► session-changed
   ↓
2. Scheduling: Generate RSVPs for roster
   │  (triggered by session-changed)
   │  POST /events/:id/rsvps/bulk
   ↓
3. People: Get roster athletes
   │  GET /teams/:id/roster
   ↓
4. Notifications: Send session reminders
   │  POST /notifications/bulk
   ↓
5. Family: Parent responds to RSVP
   │  PATCH /events/rsvps/:id
   ↓
6. Scheduling: Update RSVP status
   │  └─► session-changed
   ↓
7. Attendance: Create attendance sheet
   │  (triggered by session time)
   │  POST /attendance/sheets
   ↓
8. Attendance: Coach takes attendance
   │  POST /attendance/sheets/:id/submit
   ↓
9. Development: Update athlete stats
   │  (triggered by attendance)
   │  POST /development/stats
   ↓
10. Commerce: Update session credits
    │  POST /commerce/credits
    └─► audit-recorded

Response Time: ~500ms per operation
Events Generated: 4-6
Services Involved: 5
```

### Path 3: Payment Processing Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                  PAYMENT PROCESSING FLOW                        │
└─────────────────────────────────────────────────────────────────┘

1. Commerce: Issue invoice
   │  POST /commerce/invoices
   │  └─► invoice-issued
   ↓
2. Notifications: Send payment reminder
   │  POST /notifications/email
   ↓
3. Family: View invoice
   │  GET /commerce/family/invoices/:id
   ↓
4. Commerce: Initiate payment (Stripe)
   │  POST /commerce/payments
   │  └─► External: Stripe API
   ↓
5. Commerce: Process webhook
   │  POST /commerce/webhooks/stripe
   │  └─► payment-processed
   ↓
6. Commerce: Update wallet/balance
   │  POST /commerce/wallets/:id
   ↓
7. People: Update membership status
   │  (triggered by payment-processed)
   │  PATCH /commerce/memberships/:id
   ↓
8. Documents: Generate receipt
   │  POST /documents/receipts
   ↓
9. Notifications: Send receipt email
   │  POST /notifications/email
   ↓
10. Audit: Log financial transaction
    └─► audit-recorded

Response Time: ~3-5s (includes Stripe)
Events Generated: 3-5
Services Involved: 5
External APIs: Stripe
```

---

## Data Flow Patterns

### Request Flow

```
Client Request
      │
      ▼
┌────────────────┐
│ HTTP Client    │
│ (packages/api) │
└────────┬───────┘
         │
         ▼
┌────────────────┐
│ Encore Router  │
│ (API Gateway)  │
└────────┬───────┘
         │
    ┌────┴────┐
    │  Auth   │
    │  Check  │
    └────┬────┘
         │
    ┌────┴────┐
    │ Tenant  │
    │ Inject  │
    └────┬────┘
         │
         ▼
┌────────────────┐
│ Service Handler│
│                │
│ 1. Validate    │
│ 2. Authorize   │
│ 3. Execute     │
│ 4. Audit       │
└────────┬───────┘
         │
         ▼
┌────────────────┐
│   Database     │
│   (Postgres)   │
│                │
│ • RLS enabled  │
│ • Tenant scope │
│ • Optimistic   │
│   locking      │
└────────────────┘
```

### Event Flow

```
Service Operation
        │
        ▼
┌───────────────┐
│ Publish Event │
└───────┬───────┘
        │
        ▼
┌───────────────┐
│  Event Bus    │
│  (Encore     │
│   Topics)    │
└───────┬───────┘
        │
        ├──► Audit Service (all events)
        │
        ├──► Subscriber Service 1
        │
        └──► Subscriber Service N

All events:
• Async processing
• At-least-once delivery
• Idempotent handlers
• Retry on failure
```

---

## Tenant Isolation

### Database Level (RLS)

```sql
-- Every tenant-owned table
CREATE POLICY tenant_policy ON table_name
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- Enabled and FORCED
ALTER TABLE table_name ENABLE ROW LEVEL SECURITY;
ALTER TABLE table_name FORCE ROW LEVEL SECURITY;

-- Unset tenant_id → 0 rows
```

### Application Level

```typescript
// Every query wraps in tenant context
const results = await withTenant(orm, ctx, async (em) => {
  // tenant_id automatically set in transaction
  return await em.find(Entity, { ... })
})

// Scope filtering
const scoped = await withScope(orm, ctx, async (em) => {
  // scope_path <@ ANY(granted_paths)
  return await em.find(ScopedEntity, { ... })
})
```

### Request Flow

```
1. Request arrives with auth token
   ↓
2. AuthData extracted (tenant, user, scope)
   ↓
3. Tenant ID set in SQL transaction
   ↓
4. All queries automatically filtered by RLS
   ↓
5. Results returned to client
   ↓
6. Cross-tenant access → empty results or not_found
```

---

## Testing Strategy by Dependency

### Phase 1: Isolated Service Tests

Test each service in isolation:
```bash
# Test identity (no dependencies)
pnpm test identity

# Test tenancy (no dependencies)
pnpm test tenancy

# Test IAM (depends on identity)
pnpm test iam
```

### Phase 2: Integration Tests

Test service interactions:
```bash
# Test people → identity integration
pnpm test people:integration

# Test scheduling → people integration
pnpm test scheduling:integration

# Test attendance → scheduling integration
pnpm test attendance:integration
```

### Phase 3: End-to-End Tests

Test complete flows:
```bash
# Test athlete onboarding flow
pnpm test e2e:athlete-onboarding

# Test session management flow
pnpm test e2e:session-flow

# Test payment flow
pnpm test e2e:payment
```

---

## Service Health Endpoints

| Service | Health Endpoint | Status Code | Notes |
|---------|----------------|-------------|-------|
| identity | `/auth/ok` | 200 | No auth required |
| tenancy | `/tenancy/context` | 200 | Requires auth |
| Audit | `/audit/health` | 200 | Requires auth |
| All others | `/:service/health` | 200/404 | Some may not have explicit endpoints |

**Health Check Script**:
```bash
for service in identity tenancy audit people scheduling; do
  curl -sf "$BASE_URL/$service/health" && echo "$service: OK"
done
```

---

## Configuration Requirements

### Per-Service Databases

Each service has its own database connection:
```typescript
// services/people/db.ts
export const db = new SQLDatabase("people", {
  migrations: "./migrations"
})
```

### Shared Infrastructure

| Component | Service | Purpose |
|-----------|---------|---------|
| Redis | All | Session cache, idempotency |
| Postgres | All | Primary data store |
| S3/MinIO | Files | Document storage |
| Stripe | Commerce | Payment processing |
| Email | Notifications | Transactional emails |

### Secret Dependencies

| Service | Secrets Required |
|---------|------------------|
| identity | `BetterAuthSecret` |
| safety | `PickupCodePepper` |
| commerce | `StripeSecretKey`, `StripeWebhookSecret` |
| notifications | `ResendApiKey` |
| calendar-sync | `CalendarTokenEncryptionKey` |
| wearables | `FootbarClientSecret`, `FootbarTokenEncryptionKey` |

---

**Last Updated**: 2026-09-30  
**Maintained By**: Integration Test Agent
