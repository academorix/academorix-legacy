# Integration Test Quick Checklist

**Date**: 2026-09-30
**Purpose**: Quick reference for integration testing

---

## Pre-Flight Checks (Do These First!)

### 1. Database Setup
```bash
# Start PostgreSQL
brew services start postgresql@15
# OR
docker start academorix-db

# Verify connection
psql -h localhost -U postgres -d academorix_dev -c "SELECT 1"
```
- [ ] PostgreSQL running
- [ ] Database `academorix_dev` exists
- [ ] Can connect with psql

### 2. Redis Setup
```bash
# Start Redis
brew services start redis
# OR
docker start academorix-redis

# Verify connection
redis-cli ping
```
- [ ] Redis running
- [ ] Can connect with redis-cli

### 3. Encore Secrets
```bash
cd services

# Check if secrets exist
encore secret list

# Set required secrets
encore secret set --type development DatabaseURL
encore secret set --type development RedisURL
encore secret set --type development SessionSecret
```
- [ ] DatabaseURL set
- [ ] RedisURL set
- [ ] SessionSecret set
- [ ] All other secrets from SECRETS.md

### 4. Database Migrations
```bash
cd services

# Run migrations
encore db migrate

# Verify tables exist
psql -d academorix_dev -c "\dt"
```
- [ ] All migrations applied
- [ ] Tables exist
- [ ] No pending migrations

### 5. Generate Client
```bash
cd services

# Generate frontend client
pnpm gen:client

# Verify generation
ls -la ../packages/api/src/generated/
```
- [ ] Client generated
- [ ] No TypeScript errors
- [ ] Routes file updated

---

## Start Services

### Backend (Encore)
```bash
cd services
encore run

# Backend will be at: http://localhost:4000
```
- [ ] Backend starts without errors
- [ ] Health endpoint works: `curl http://localhost:4000/health`
- [ ] All services initialized

### Frontend Console
```bash
cd apps/console
VITE_API_MODE=http VITE_API_URL=http://localhost:4000 pnpm dev

# Console will be at: http://localhost:5173
```
- [ ] Console starts
- [ ] Can load in browser
- [ ] No console errors

### Frontend Mobile
```bash
cd apps/mobile
EXPO_PUBLIC_API_MODE=http EXPO_PUBLIC_API_URL=http://localhost:4000 pnpm start

# Press 'i' for iOS or 'a' for Android
```
- [ ] Metro bundler starts
- [ ] Can load on device/simulator
- [ ] No runtime errors

---

## Quick Smoke Tests

### Test 1: Backend Health
```bash
curl http://localhost:4000/health
```
- [ ] Returns 200 OK
- [ ] Response has status: "ok"

### Test 2: Tenant Context (with demo user)
```bash
# Get demo user email from fixture
curl http://localhost:4000/tenancy/context \
  -H "X-Demo-User: reem@elite.academy"
```
- [ ] Returns tenant data
- [ ] Has tenant id
- [ ] Has user memberships

### Test 3: Console Sign In
1. Open http://localhost:5173
2. Click "Sign In"
3. Enter: `reem@elite.academy`
4. Click "Continue"
- [ ] Sign in succeeds
- [ ] Redirects to dashboard
- [ ] Shows tenant name

### Test 4: Mobile Sign In
1. Open app on device
2. Enter: `reem@elite.academy`
3. Click "Continue"
- [ ] Sign in succeeds
- [ ] Shows family/coach view
- [ ] No errors

### Test 5: List Athletes (Console)
1. Navigate to Athletes page
2. Check athlete list loads
- [ ] Athletes display
- [ ] Can search
- [ ] Can filter

### Test 6: List Events (Mobile)
1. Open Schedule tab
2. Check events display
- [ ] Events show
- [ ] Can switch dates
- [ ] RSVP buttons work

---

## HTTP Client Verification

### Check Mode
```bash
cd packages/api
pnpm api:coverage
```
- [ ] Shows coverage report
- [ ] HTTP methods: 270+
- [ ] Fixture methods: 195+
- [ ] Ready methods: 16+

### Check Service Enablement
```typescript
// In browser console (console app)
import { api } from '@academorix/api';

console.log(api.backing);
```
- [ ] `tenancy` = "http"
- [ ] `identity` = "http"
- [ ] `people` = "http"
- [ ] `scheduling` = "http"

---

## Integration Test Matrix

### By Service

| Service | Health | List | Get | Create | Update | Delete |
|---------|--------|------|-----|--------|--------|--------|
| identity | ⬜ | - | ⬜ | - | - | - |
| tenancy | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | - |
| people | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ |
| scheduling | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ |
| attendance | ⬜ | ⬜ | ⬜ | ⬜ | - | - |
| safety | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | - |
| medical | ⬜ | ⬜ | ⬜ | - | - | - |
| commerce | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | - |
| documents | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | - |
| finance | ⬜ | ⬜ | - | ⬜ | ⬜ | - |

### By Platform

| Platform | Auth | Navigation | Data Load | Actions | Error Handling |
|----------|------|------------|-----------|---------|----------------|
| Console | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ |
| Mobile | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ |

---

## Common Issues & Fixes

### Issue: "Connection Refused"
**Symptom**: Backend not reachable
**Fix**:
```bash
# Check if Encore is running
ps aux | grep encore

# Restart backend
cd services
encore run
```

### Issue: "Authentication Failed"
**Symptom**: Can't sign in
**Fix**:
```bash
# Check demo user exists
cd packages/api
pnpm test -- --grep "demo accounts"

# Check session secret
encore secret get SessionSecret
```

### Issue: "Type Mismatch"
**Symptom**: TypeScript errors
**Fix**:
```bash
# Regenerate client
cd services
pnpm gen:client

# Type check
cd ../packages/api
pnpm typecheck
```

### Issue: "Data Not Found"
**Symptom**: Empty lists
**Fix**:
```bash
# Check database has data
psql -d academorix_dev -c "SELECT COUNT(*) FROM athletes"

# Run seeds if empty
cd services
pnpm db:seed
```

### Issue: "CORS Error"
**Symptom**: Browser blocks requests
**Fix**:
```bash
# Check Encore CORS settings
# vite.config.ts should allow localhost:4000
```

---

## Test Data

### Demo Users
- Owner: `reem@elite.academy`
- Admin: `admin@elite.academy`
- Coach: `coach@elite.academy`
- Parent: `parent@elite.academy`
- Athlete: `athlete@elite.academy`

### Test Tenant
- Name: Elite Sports Academy
- Slug: `elite`
- ID: `ten_elite`

### Test Teams
- U12 Boys Football
- U14 Girls Swimming
- U16 Mixed Basketball

---

## Success Criteria

✅ **Backend**: All services start and respond
✅ **Frontend**: Both apps load and authenticate
✅ **Integration**: HTTP requests work end-to-end
✅ **Fallback**: Unmapped features use fixtures
✅ **Data**: Real data flows from database
✅ **Auth**: Sessions work correctly
✅ **Errors**: Failures are handled gracefully

---

## Need Help?

1. **Check Logs**:
   ```bash
   # Backend
   encore logs
   
   # Console
   Browser DevTools Console
   
   # Mobile
   Metro bundler output
   ```

2. **Check Network**:
   - Open browser DevTools
   - Network tab
   - Look for failed requests

3. **Check Database**:
   ```bash
   psql -d academorix_dev
   \dt  # List tables
   SELECT COUNT(*) FROM users;
   ```

4. **Check Redis**:
   ```bash
   redis-cli
   KEYS *
   ```

5. **Reset Everything**:
   ```bash
   # Stop all services
   # Drop database
   dropdb academorix_dev
   createdb academorix_dev
   
   # Run migrations
   cd services
   encore db migrate
   
   # Restart backend
   encore run
   ```

---

**Quick Reference**: See INTEGRATION_TEST_PREP.md for full details
