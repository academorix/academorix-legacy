# Production Verification Matrix

> **Purpose**: Step-by-step service verification for production deployment
> **Last Updated**: 2026-09-30

---

## Legend

- ✅ Verified working
- ⚠️ Partially working / needs attention
- ❌ Not working / blocked
- ⏳ Not yet tested

---

## Pre-Deployment Verification

### Infrastructure

| Check | Status | Notes |
|-------|--------|-------|
| DNS records configured | ⏳ | Configure before deployment |
| SSL certificates valid | ⏳ | Auto-provisioned by Cloudflare |
| Database accessible | ⏳ | Encore provisioned |
| Secrets configured | ⏳ | Configure before deployment |
| Monitoring active | ⏳ | PostHog, status page |

### Code Quality

| Check | Status | Notes |
|-------|--------|-------|
| Backend lint passes | ❌ | **BLOCKED**: 25 errors |
| Backend typecheck passes | ⏳ | Blocked by lint |
| Backend tests pass | ⏳ | Blocked by lint |
| Backend build succeeds | ⏳ | Blocked by lint |
| Mobile typecheck passes | ⏳ | Run: `pnpm --filter @academorix/mobile typecheck` |
| Console typecheck passes | ⏳ | Run: `pnpm --filter @academorix/console typecheck` |
| Web typecheck passes | ⏳ | Run: `pnpm --filter @academorix/web typecheck` |
| All tests passing | ⏳ | Run: `pnpm verify` |

---

## Service Verification Matrix

### 1. identity (Authentication)

#### Endpoints

| Endpoint | Method | Purpose | Status |
|----------|--------|---------|--------|
| `/auth/sign-up` | POST | Create account | ⏳ |
| `/auth/sign-in` | POST | Authenticate | ⏳ |
| `/auth/sign-out` | POST | End session | ⏳ |
| `/auth/session` | GET | Get current session | ⏳ |
| `/auth/reset-password` | POST | Request reset | ⏳ |
| `/auth/reset-password` | PUT | Confirm reset | ⏳ |
| `/auth/magic-link` | POST | Request magic link | ⏳ |
| `/auth/oauth/google` | GET | Google OAuth | ⏳ |
| `/auth/oauth/apple` | GET | Apple OAuth | ⏳ |
| `/auth/oauth/microsoft` | GET | Microsoft OAuth | ⏳ |
| `/auth/2fa/enable` | POST | Enable 2FA | ⏳ |
| `/auth/2fa/verify` | POST | Verify 2FA code | ⏳ |
| `/auth/passkey/register` | POST | Register passkey | ⏳ |
| `/auth/passkey/authenticate` | POST | Authenticate with passkey | ⏳ |

#### Test Cases

| Test Case | Steps | Expected | Status |
|-----------|-------|----------|--------|
| Email sign-up | POST `/auth/sign-up` with email + password | 201 Created, session returned | ⏳ |
| Duplicate sign-up | Same email twice | 409 Conflict | ⏳ |
| Email sign-in | POST `/auth/sign-in` | 200 OK, session returned | ⏳ |
| Invalid password | Wrong password | 401 Unauthorized | ⏳ |
| Password reset request | POST `/auth/reset-password` | 200 OK, email sent | ⏳ |
| Password reset confirm | PUT `/auth/reset-password` with token | 200 OK, password changed | ⏳ |
| Magic link request | POST `/auth/magic-link` | 200 OK, email sent | ⏳ |
| Magic link click | GET `/auth/magic-link?token=...` | Redirect to app, session set | ⏳ |
| Google OAuth | GET `/auth/oauth/google` | Redirect to Google | ⏳ |
| Google OAuth callback | GET `/auth/oauth/google/callback` | Redirect to app, session set | ⏳ |
| Apple OAuth | GET `/auth/oauth/apple` | Redirect to Apple | ⏳ |
| Apple OAuth callback | GET `/auth/oauth/apple/callback` | Redirect to app, session set | ⏳ |
| Sign-out | POST `/auth/sign-out` | 200 OK, session cleared | ⏳ |
| Session refresh | GET `/auth/session` with valid token | 200 OK, session returned | ⏳ |
| Expired session | GET `/auth/session` with expired token | 401 Unauthorized | ⏳ |
| 2FA enable | POST `/auth/2fa/enable` | 200 OK, TOTP secret returned | ⏳ |
| 2FA verify | POST `/auth/2fa/verify` with code | 200 OK, 2FA enabled | ⏳ |
| 2FA challenge | Sign-in with 2FA enabled | 200 OK, 2FA required | ⏳ |
| Passkey register | POST `/auth/passkey/register` | 200 OK, challenge returned | ⏳ |
| Passkey authenticate | POST `/auth/passkey/authenticate` | 200 OK, session returned | ⏳ |

---

### 2. people (Athletes & Guardians)

#### Endpoints

| Endpoint | Method | Purpose | Status |
|----------|--------|---------|--------|
| `/athletes` | GET | List athletes | ⏳ |
| `/athletes` | POST | Create athlete | ⏳ |
| `/athletes/:id` | GET | Get athlete details | ⏳ |
| `/athletes/:id` | PATCH | Update athlete | ⏳ |
| `/athletes/:id/status` | POST | Set status (suspend/reactivate/archive) | ⏳ |
| `/athletes/:id/guardians` | POST | Add guardian | ⏳ |
| `/athletes/:id/guardians/:guardianId` | DELETE | Remove guardian | ⏳ |
| `/athletes/:id/consents` | PUT | Set consents | ⏳ |
| `/athletes/:id/documents` | POST | Add document | ⏳ |
| `/athletes/:id/documents/:docId` | PATCH | Update document | ⏳ |
| `/athletes/:id/documents/:docId/verify` | POST | Verify document | ⏳ |
| `/athletes/:id/enrollments` | POST | Enroll in team | ⏳ |
| `/athletes/:id/enrollments/:enrollmentId` | DELETE | End enrollment | ⏳ |
| `/athletes/:id/transfers` | POST | Request transfer | ⏳ |
| `/transfers/:id/decide` | POST | Approve/reject transfer | ⏳ |
| `/transfers/:id/complete` | POST | Complete transfer | ⏳ |
| `/athletes/import` | POST | Import CSV | ⏳ |

#### Test Cases

| Test Case | Steps | Expected | Status |
|-----------|-------|----------|--------|
| Create athlete | POST `/athletes` with details | 201 Created | ⏳ |
| Create with duplicate name+DOB | Same name and DOB | 409 Conflict | ⏳ |
| Get athlete list | GET `/athletes` | 200 OK, array of athletes | ⏳ |
| Get athlete details | GET `/athletes/:id` | 200 OK, full details | ⏳ |
| Update athlete | PATCH `/athletes/:id` | 200 OK, updated | ⏳ |
| Suspend athlete | POST `/athletes/:id/status` with action=suspend | 200 OK, status=suspended | ⏳ |
| Reactivate athlete | POST `/athletes/:id/status` with action=reactivate | 200 OK, status=active | ⏳ |
| Archive athlete | POST `/athletes/:id/status` with action=archive | 200 OK, status=archived | ⏳ |
| Add guardian | POST `/athletes/:id/guardians` | 201 Created | ⏳ |
| Remove last guardian | DELETE `/athletes/:id/guardians/:guardianId` (last) | 403 Forbidden (minor must have guardian) | ⏳ |
| Set consents | PUT `/athletes/:id/consents` | 200 OK, consents updated | ⏳ |
| Add document | POST `/athletes/:id/documents` | 201 Created | ⏳ |
| Verify document | POST `/athletes/:id/documents/:docId/verify` | 200 OK, verified=true | ⏳ |
| Enroll in team | POST `/athletes/:id/enrollments` | 201 Created | ⏳ |
| Enroll over capacity | POST `/athletes/:id/enrollments` (full team) | 403 Forbidden | ⏳ |
| End enrollment | DELETE `/athletes/:id/enrollments/:enrollmentId` | 200 OK, enrollment ended | ⏳ |
| Request transfer | POST `/athletes/:id/transfers` | 201 Created, status=requested | ⏳ |
| Approve transfer | POST `/transfers/:id/decide` with approve | 200 OK, status=approved | ⏳ |
| Complete transfer | POST `/transfers/:id/complete` | 200 OK, status=completed | ⏳ |
| Import CSV | POST `/athletes/import` with CSV | 200 OK, import report | ⏳ |
| Import dry-run | POST `/athletes/import?dryRun=true` | 200 OK, validation only | ⏳ |

---

### 3. scheduling (Sessions & RSVPs)

#### Endpoints

| Endpoint | Method | Purpose | Status |
|----------|--------|---------|--------|
| `/sessions` | GET | List sessions | ⏳ |
| `/sessions` | POST | Create session | ⏳ |
| `/sessions/:id` | GET | Get session details | ⏳ |
| `/sessions/:id` | PATCH | Update session | ⏳ |
| `/sessions/:id` | DELETE | Cancel session | ⏳ |
| `/sessions/:id/attendees` | GET | Get attendees | ⏳ |
| `/sessions/:id/attendees` | POST | Add attendees | ⏳ |
| `/sessions/:id/rsvp` | POST | RSVP (family) | ⏳ |
| `/sessions/:id/calendar.ics` | GET | Export calendar | ⏳ |

#### Test Cases

| Test Case | Steps | Expected | Status |
|-----------|-------|----------|--------|
| Create session | POST `/sessions` | 201 Created | ⏳ |
| Get session list | GET `/sessions` | 200 OK, array | ⏳ |
| Get session details | GET `/sessions/:id` | 200 OK, details | ⏳ |
| Update session | PATCH `/sessions/:id` | 200 OK, updated | ⏳ |
| Cancel session | DELETE `/sessions/:id` | 200 OK, cancelled | ⏳ |
| Add attendees | POST `/sessions/:id/attendees` | 200 OK, attendees added | ⏳ |
| RSVP going | POST `/sessions/:id/rsvp` with status=going | 200 OK, rsvp=going | ⏳ |
| RSVP not going | POST `/sessions/:id/rsvp` with status=not_going | 200 OK, rsvp=not_going | ⏳ |
| Calendar export | GET `/sessions/:id/calendar.ics` | 200 OK, ICS file | ⏳ |
| Recurring session | POST `/sessions` with recurrenceRule | 201 Created, instances generated | ⏳ |

---

### 4. attendance

#### Endpoints

| Endpoint | Method | Purpose | Status |
|----------|--------|---------|--------|
| `/sessions/:id/attendance` | GET | Get attendance | ⏳ |
| `/sessions/:id/attendance` | POST | Submit attendance | ⏳ |
| `/sessions/:id/attendance/draft` | POST | Save draft | ⏳ |

#### Test Cases

| Test Case | Steps | Expected | Status |
|-----------|-------|----------|--------|
| Get attendance | GET `/sessions/:id/attendance` | 200 OK, roster with attendance | ⏳ |
| Mark present | POST `/sessions/:id/attendance` with status=present | 200 OK, marked present | ⏳ |
| Mark late | POST `/sessions/:id/attendance` with status=late | 200 OK, marked late | ⏳ |
| Mark absent | POST `/sessions/:id/attendance` with status=absent | 200 OK, marked absent | ⏳ |
| Mark all present | POST `/sessions/:id/attendance` with markAllPresent=true | 200 OK, all present | ⏳ |
| Save draft | POST `/sessions/:id/attendance/draft` | 200 OK, draft saved | ⏳ |
| Submit (lock) | POST `/sessions/:id/attendance` with submit=true | 200 OK, locked | ⏳ |
| Re-submit locked | POST `/sessions/:id/attendance` (after submit) | 409 Conflict (version mismatch) | ⏳ |

---

### 5. commerce (Billing & Payments)

#### Endpoints

| Endpoint | Method | Purpose | Status |
|----------|--------|---------|--------|
| `/invoices` | GET | List invoices | ⏳ |
| `/invoices` | POST | Create invoice | ⏳ |
| `/invoices/:id` | GET | Get invoice details | ⏳ |
| `/invoices/:id/pay` | POST | Pay invoice | ⏳ |
| `/invoices/:id/refund` | POST | Refund payment | ⏳ |
| `/wallets` | GET | Get wallets | ⏳ |
| `/wallets/:id/transactions` | GET | Get transactions | ⏳ |

#### Test Cases

| Test Case | Steps | Expected | Status |
|-----------|-------|----------|--------|
| Create invoice | POST `/invoices` | 201 Created | ⏳ |
| Get invoices | GET `/invoices` | 200 OK, array | ⏳ |
| Get invoice details | GET `/invoices/:id` | 200 OK, lines + totals | ⏳ |
| Pay invoice | POST `/invoices/:id/pay` with payment method | 200 OK, paid | ⏳ |
| Pay with Stripe | POST `/invoices/:id/pay` with Stripe token | 200 OK, payment processed | ⏳ |
| Refund full | POST `/invoices/:id/refund` with full amount | 200 OK, refunded | ⏳ |
| Refund partial | POST `/invoices/:id/refund` with partial amount | 200 OK, partial refund | ⏳ |
| Invalid refund amount | POST `/invoices/:id/refund` overpaid amount | 400 Bad Request | ⏳ |

---

### 6. safety (Pickup & Emergencies)

#### Endpoints

| Endpoint | Method | Purpose | Status |
|----------|--------|---------|--------|
| `/athletes/:id/pickup` | GET | Get pickup people | ⏳ |
| `/athletes/:id/pickup` | POST | Add pickup person | ⏳ |
| `/athletes/:id/pickup/:personId` | DELETE | Remove pickup person | ⏳ |
| `/athletes/:id/pickup/code` | POST | Generate pickup code | ⏳ |
| `/sessions/:id/pickup/verify` | POST | Verify pickup code | ⏳ |
| `/athletes/:id/medical` | GET | Get medical card | ⏳ |
| `/athletes/:id/incidents` | POST | Report incident | ⏳ |

#### Test Cases

| Test Case | Steps | Expected | Status |
|-----------|-------|----------|--------|
| Add pickup person | POST `/athletes/:id/pickup` | 201 Created | ⏳ |
| Generate pickup code | POST `/athletes/:id/pickup/code` | 200 OK, code returned | ⏳ |
| Verify pickup code (valid) | POST `/sessions/:id/pickup/verify` with valid code | 200 OK, verified | ⏳ |
| Verify pickup code (invalid) | POST `/sessions/:id/pickup/verify` with invalid code | 401 Unauthorized | ⏳ |
| Verify pickup code (expired) | POST `/sessions/:id/pickup/verify` with expired code | 401 Unauthorized | ⏳ |
| Get medical card | GET `/athletes/:id/medical` | 200 OK, medical details | ⏳ |
| Get medical card (unauthorized) | GET `/athletes/:id/medical` (no access) | 403 Forbidden | ⏳ |

---

### 7. notifications

#### Endpoints

| Endpoint | Method | Purpose | Status |
|----------|--------|---------|--------|
| `/notifications` | GET | Get notifications | ⏳ |
| `/notifications/:id/read` | POST | Mark as read | ⏳ |
| `/push/register` | POST | Register push token | ⏳ |
| `/preferences/notifications` | GET | Get preferences | ⏳ |
| `/preferences/notifications` | PUT | Update preferences | ⏳ |

#### Test Cases

| Test Case | Steps | Expected | Status |
|-----------|-------|----------|--------|
| Get notifications | GET `/notifications` | 200 OK, array | ⏳ |
| Mark as read | POST `/notifications/:id/read` | 200 OK | ⏳ |
| Register push token | POST `/push/register` | 200 OK | ⏳ |
| Send push notification | Trigger notification event | Push received on device | ⏳ |
| Get preferences | GET `/preferences/notifications` | 200 OK, preferences | ⏳ |
| Update preferences | PUT `/preferences/notifications` | 200 OK, updated | ⏳ |

---

### 8. files & documents

#### Endpoints

| Endpoint | Method | Purpose | Status |
|----------|--------|---------|--------|
| `/files/upload-url` | POST | Get upload URL | ⏳ |
| `/files/:id` | GET | Download file | ⏳ |

#### Test Cases

| Test Case | Steps | Expected | Status |
|-----------|-------|----------|--------|
| Get upload URL | POST `/files/upload-url` | 200 OK, signed URL | ⏳ |
| Upload file | PUT to signed URL | 200 OK, file stored | ⏳ |
| Download file | GET `/files/:id` | 200 OK, file content | ⏳ |
| Signed URL expiry | GET `/files/:id` with expired URL | 403 Forbidden | ⏳ |

---

## End-to-End User Flows

### Coach Flow

| Step | Action | Expected | Status |
|------|--------|----------|--------|
| 1 | Sign in as coach | Redirect to Today screen | ⏳ |
| 2 | View Today screen | List of today's sessions | ⏳ |
| 3 | Open session | Session details | ⏳ |
| 4 | Mark attendance | Attendance saved | ⏳ |
| 5 | View team roster | List of athletes | ⏳ |
| 6 | Send message | Message sent | ⏳ |

### Family Flow

| Step | Action | Expected | Status |
|------|--------|----------|--------|
| 1 | Sign in as guardian | Redirect to Home screen | ⏳ |
| 2 | View children | List of children | ⏳ |
| 3 | View upcoming session | Session details | ⏳ |
| 4 | RSVP | RSVP confirmed | ⏳ |
| 5 | View invoice | Invoice details | ⏳ |
| 6 | Pay invoice | Payment processed | ⏳ |

### Athlete Flow

| Step | Action | Expected | Status |
|------|--------|----------|--------|
| 1 | Sign in as athlete | Redirect to Home screen | ⏳ |
| 2 | View schedule | List of sessions | ⏳ |
| 3 | Self-RSVP | RSVP confirmed | ⏳ |
| 4 | View progress | Progress cards | ⏳ |

### Console Admin Flow

| Step | Action | Expected | Status |
|------|--------|----------|--------|
| 1 | Sign in as admin | Redirect to Dashboard | ⏳ |
| 2 | Create athlete | Athlete created | ⏳ |
| 3 | Enroll in team | Enrollment created | ⏳ |
| 4 | Create invoice | Invoice created | ⏳ |
| 5 | Process payment | Payment processed | ⏳ |
| 6 | Generate report | Report downloaded | ⏳ |

---

## Performance Verification

### Response Time (API)

| Endpoint | P50 Target | P99 Target | Status |
|----------|-------------|-------------|--------|
| GET `/auth/session` | <100ms | <500ms | ⏳ |
| GET `/athletes` | <200ms | <1s | ⏳ |
| POST `/sessions` | <300ms | <2s | ⏳ |
| POST `/invoices` | <500ms | <3s | ⏳ |

### Load Testing

| Test | Target | Status |
|------|--------|--------|
| 100 concurrent users | <1s response time | ⏳ |
| 1000 requests/min | <5% error rate | ⏳ |
| 10k athletes list | Pagination works | ⏳ |

---

## Security Verification

### Authentication & Authorization

| Test | Expected | Status |
|------|----------|--------|
| Access protected endpoint without token | 401 Unauthorized | ⏳ |
| Access protected endpoint with invalid token | 401 Unauthorized | ⏳ |
| Access protected endpoint with expired token | 401 Unauthorized | ⏳ |
| Access other tenant's data | 403 Forbidden | ⏳ |
| Access other user's data | 403 Forbidden | ⏳ |
| Coach can't access admin endpoints | 403 Forbidden | ⏳ |
| Family can't access coach endpoints | 403 Forbidden | ⏳ |

### Input Validation

| Test | Expected | Status |
|------|----------|--------|
| SQL injection attempt | 400 Bad Request / sanitized | ⏳ |
| XSS attempt | 400 Bad Request / escaped | ⏳ |
| Invalid JSON | 400 Bad Request | ⏳ |
| Missing required field | 400 Bad Request with details | ⏳ |
| Invalid field type | 400 Bad Request with details | ⏳ |

### Rate Limiting

| Test | Expected | Status |
|------|----------|--------|
| 100 requests/min (normal) | 200 OK | ⏳ |
| 1000 requests/min (abuse) | 429 Too Many Requests | ⏳ |

---

## Notes

- Run all verifications in staging first
- Document any deviations from expected behavior
- Create tickets for any failed tests
- Re-run after fixes before declaring production ready

---

**Document Version**: 1.0.0
**Last Updated**: 2026-09-30
