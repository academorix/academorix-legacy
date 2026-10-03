# Integration Testing Quick Start Guide

**For developers setting up integration testing in 30 minutes or less**

---

## Prerequisites Check (5 minutes)

```bash
# 1. Check Encore CLI
encore version
# Expected: encore version X.Y.Z

# 2. Check Node.js
node --version
# Expected: v20.x or higher

# 3. Check pnpm
pnpm --version
# Expected: 8.x or higher

# 4. Check Docker
docker ps
# Expected: List of running containers (or empty list)

# 5. Check Redis (if installed locally)
redis-cli ping
# Expected: PONG
```

If any checks fail, install missing tools:
```bash
# Encore
curl -L "https://encore.dev/install.sh" | sh

# Node.js (via nvm)
nvm install 20

# pnpm
npm install -g pnpm

# Docker Desktop
# Download from: https://docker.com
```

---

## Quick Setup (10 minutes)

### Step 1: Install Dependencies

```bash
cd /Users/akouta/Projects/academorix
pnpm install
```

### Step 2: Set Up Secrets

```bash
# Create .env file with demo password
echo "ACADEMORIX_DEMO_PASSWORD=your-secure-password-here" > .env.local

# Add to your shell (temporary)
export ACADEMORIX_DEMO_PASSWORD="your-secure-password-here"
```

### Step 3: Start Backend

```bash
# Terminal 1: Start Encore backend
cd services
encore run

# Wait for:
# ✓ Services initialized
# ✓ Database migrated
# ✓ Backend running on http://localhost:4000
```

### Step 4: Seed Database (First Time Only)

```bash
# Terminal 2: Seed demo data
cd services
ACADEMORIX_DEMO_PASSWORD="your-password" ../node_modules/.bin/ts-node scripts/seed-dev.mjs

# Creates:
# • Elite Sports Academy tenant
# • Demo accounts (reem@, daniel@, khalid@)
# • Test teams, athletes, sessions
```

### Step 5: Verify Backend

```bash
# Quick health check
curl http://localhost:4000/auth/ok

# Expected: {"status":"ok"}

# Sign in as owner
curl -X POST http://localhost:4000/dev/sign-in \
  -H "Content-Type: application/json" \
  -d '{"email":"reem@elite.academy"}' | jq '.'

# Expected: {"token":"...", "user":{...}}
```

---

## Start Frontend Apps (10 minutes)

### Option A: Console App (HTTP Mode)

```bash
# Terminal 3: Start console
cd apps/console
VITE_API_MODE=http VITE_API_URL=http://localhost:4000 pnpm dev

# Open: http://localhost:3200
# Sign in with: reem@elite.academy
# Password: your-secure-password-here
```

### Option B: Console App (Fixture Mode - No Backend)

```bash
# Start without backend (uses in-memory fixtures)
cd apps/console
pnpm dev

# Open: http://localhost:3200
# Sign in with any demo email (no password needed)
```

### Option C: Mobile App

```bash
# Terminal 3: Start Metro
cd apps/mobile
EXPO_PUBLIC_API_MODE=http EXPO_PUBLIC_API_URL=http://localhost:4000 pnpm start

# Press 'i' for iOS simulator or 'a' for Android
# Sign in with: reem@elite.academy
```

---

## Run Integration Tests

### Quick Smoke Tests

```bash
# Backend health
chmod +x scripts/integration-tests/*.sh
./scripts/integration-tests/smoke-backend.sh

# Service operations
./scripts/integration-tests/smoke-services.sh

# Cross-service integration
./scripts/integration-tests/smoke-integration.sh
```

### Existing Smoke Test

```bash
# Run HTTP client smoke test (starts its own backend)
cd /Users/akouta/Projects/academorix
pnpm --filter @academorix/api smoke:http

# Expected: All scenarios pass
```

### Coverage Report

```bash
# Check HTTP coverage
pnpm api:coverage

# Expected: 270+ http methods (56%)
```

---

## Common Workflows

### Workflow 1: Test Athlete Creation

```bash
# Get auth token
TOKEN=$(curl -sf http://localhost:4000/dev/sign-in \
  -H "Content-Type: application/json" \
  -d '{"email":"reem@elite.academy"}' | jq -r '.token')

# Create athlete
curl -X POST http://localhost:4000/people/athletes \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: test-$(date +%s)" \
  -d '{
    "firstName": "Test",
    "lastName": "Athlete",
    "dateOfBirth": "2015-01-01",
    "gender": "male"
  }' | jq '.'
```

### Workflow 2: Test Session Creation

```bash
# Get coach token
TOKEN=$(curl -sf http://localhost:4000/dev/sign-in \
  -H "Content-Type: application/json" \
  -d '{"email":"daniel@elite.academy"}' | jq -r '.token')

# Create session
TOMORROW=$(date -v+1d +"%Y-%m-%d")
curl -X POST http://localhost:4000/events \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: session-$(date +%s)" \
  -d "{
    \"teamId\": \"tea_u12_football\",
    \"title\": \"Test Session\",
    \"kind\": \"training\",
    \"startsAt\": \"${TOMORROW}T10:00:00Z\",
    \"endsAt\": \"${TOMORROW}T11:00:00Z\"
  }" | jq '.'
```

### Workflow 3: Test Invoice Generation

```bash
# Get parent token
TOKEN=$(curl -sf http://localhost:4000/dev/sign-in \
  -H "Content-Type: application/json" \
  -d '{"email":"khalid@elite.academy"}' | jq -r '.token')

# List family invoices
curl http://localhost:4000/commerce/family/invoices \
  -H "Authorization: Bearer $TOKEN" | jq '.'
```

---

## Troubleshooting

### Issue: Backend Won't Start

**Symptom**: `encore run` hangs or fails

**Solutions**:
```bash
# Check if port 4000 is in use
lsof -i :4000
kill -9 <PID>

# Check Docker is running
docker ps

# Reset Encore namespace
cd services
encore app delete smoke-http --force
encore run
```

### Issue: Database Connection Failed

**Symptom**: "connection refused" or "database does not exist"

**Solutions**:
```bash
# Check Encore has created database
cd services
encore db list

# Create database manually (if needed)
encore db create

# Run migrations
encore db migrate
```

### Issue: Authentication Fails

**Symptom**: 401 Unauthorized or "invalid credentials"

**Solutions**:
```bash
# Use dev sign-in (no password)
curl -X POST http://localhost:4000/dev/sign-in \
  -H "Content-Type: application/json" \
  -d '{"email":"reem@elite.academy"}'

# Or set demo password
export ACADEMORIX_DEMO_PASSWORD="your-password"
# Re-seed database
cd services && pnpm seed:dev
```

### Issue: CORS Errors

**Symptom**: Browser blocks requests with CORS error

**Solutions**:
```bash
# Check console is using correct origin
# Use http://localhost:3200 (not 127.0.0.1)

# Verify CORS in encore.app
cat services/encore.app | grep -A5 cors

# Should include:
# "allow_origins_with_credentials": [
#   "http://localhost:3200",
#   ...
# ]
```

### Issue: Type Mismatches

**Symptom**: TypeScript errors in frontend

**Solutions**:
```bash
# Regenerate client
cd services
pnpm gen:client

# Verify client matches
cd ../packages/api
pnpm typecheck

# Check coverage
pnpm api:coverage
```

### Issue: No Data in Database

**Symptom**: Lists return empty arrays

**Solutions**:
```bash
# Check if seeded
cd services
node -e "console.log(process.env.ACADEMORIX_DEMO_PASSWORD)"

# Re-seed if empty
ACADEMORIX_DEMO_PASSWORD="test" pnpm seed:dev

# Verify data
curl http://localhost:4000/people/athletes?limit=1 \
  -H "Authorization: Bearer $TOKEN"
```

---

## Test Data Reference

### Demo Accounts

| Email | Role | Use For |
|-------|------|---------|
| `reem@elite.academy` | Owner | Admin operations, settings |
| `admin@elite.academy` | Admin | Athlete management |
| `daniel@elite.academy` | Coach | Attendance, sessions |
| `khalid@elite.academy` | Guardian | RSVPs, payments |
| `sara@elite.academy` | Guardian | Multi-child family |
| `athlete@elite.academy` | Athlete | Athlete experience |

### Test Entities

```
Teams:
• tea_u12_football (U12 Boys Football)
• tea_u14_swimming (U14 Girls Swimming)
• tea_u16_basketball (U16 Mixed Basketball)

Athletes (sample):
• Adam Mohammed - U12 Football - Expiring docs
• Layla Hassan - U14 Swimming - Medical needed
• Zain Ibrahim - U16 Basketball - Pending transfer
```

---

## Environment Variables Cheat Sheet

### Backend (Encore)

```bash
# All optional for local dev except:
ACADEMORIX_DEMO_PASSWORD="..."  # If you want password auth

# Encore auto-provisions:
# • Database (Postgres)
# • Cache (Redis)
# • Secrets (local dev)
```

### Console (.env.local)

```bash
VITE_APP_ENV=development
VITE_API_MODE=http              # or 'fixture'
VITE_API_URL=http://localhost:4000
VITE_API_SERVICES=all           # or comma-separated
```

### Mobile (.env)

```bash
EXPO_PUBLIC_APP_ENV=development
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_API_URL=http://<LAN-IP>:4000
EXPO_PUBLIC_API_SERVICES=all
```

---

## Quick Reference Commands

```bash
# Backend
cd services && encore run                    # Start backend
encore db migrate                             # Run migrations
ACADEMORIX_DEMO_PASSWORD="x" pnpm seed:dev   # Seed data
encore logs                                   # View logs

# Frontend - Console
cd apps/console && pnpm dev                   # Fixture mode
VITE_API_MODE=http pnpm dev                   # HTTP mode

# Frontend - Mobile
cd apps/mobile && pnpm start                  # Expo
EXPO_PUBLIC_API_MODE=http pnpm start          # HTTP mode

# Testing
pnpm api:coverage                             # Coverage report
pnpm --filter @academorix/api smoke:http     # Smoke test
pnpm --filter @academorix/api test            # Unit tests
pnpm verify                                   # All checks

# Integration Tests
./scripts/integration-tests/smoke-backend.sh
./scripts/integration-tests/smoke-services.sh
./scripts/integration-tests/smoke-integration.sh

# Utilities
curl http://localhost:4000/auth/ok            # Health check
encore secret list                            # List secrets
encore app ls                                 # List apps
docker ps                                     # Running containers
redis-cli ping                                # Redis check
```

---

## Success Checklist

Use this checklist to verify everything is working:

### Backend
- [ ] Encore CLI installed (`encore version`)
- [ ] Backend running (`curl http://localhost:4000/auth/ok`)
- [ ] Database seeded (can sign in as `reem@elite.academy`)
- [ ] Redis connected (if applicable)
- [ ] All services healthy (smoke-backend.sh passes)

### Frontend
- [ ] Console app starts (`pnpm dev`)
- [ ] Can sign in with demo account
- [ ] Data loads correctly (athletes, teams, sessions)
- [ ] Mode switching works (`VITE_API_MODE=http`)

### Integration
- [ ] HTTP coverage > 50% (`pnpm api:coverage`)
- [ ] Smoke tests pass (`smoke-backend.sh`, `smoke-services.sh`)
- [ ] Cross-service tests pass (`smoke-integration.sh`)
- [ ] HTTP client smoke passes (`smoke:http`)

---

## Next Steps

1. **Run Full Test Suite**
   ```bash
   pnpm verify  # Typecheck + tests
   ```

2. **Test Specific Scenarios**
   ```bash
   cd tests/e2e
   pnpm e2e:console  # Console E2E tests
   ```

3. **Explore Service APIs**
   ```bash
   # View Encore dashboard
   open http://localhost:9400
   ```

4. **Read Documentation**
   - Service dependencies: `SERVICE_DEPENDENCY_DIAGRAM.md`
   - Full test plan: `INTEGRATION_TEST_PLAN.md`
   - Test checklist: `INTEGRATION_TEST_CHECKLIST.md`
   - HTTP client: `HTTP_CLIENT_COMPLETE.md`

---

## Getting Help

1. **Check Logs**
   ```bash
   encore logs                    # Backend logs
   Browser DevTools Console       # Frontend logs
   ```

2. **Check Network**
   ```bash
   # Browser DevTools → Network tab
   # Look for failed requests (red)
   ```

3. **Check Database**
   ```bash
   psql -d academorix_dev
   \dt              # List tables
   SELECT * FROM users LIMIT 5;
   ```

4. **Check Documentation**
   - `INTEGRATION_TEST_PLAN.md` - Comprehensive testing guide
   - `SERVICE_DEPENDENCY_DIAGRAM.md` - Service interactions
   - `SECRETS.md` - Secret management
   - `README.md` - Project overview

---

**Quick Start Complete!** 🎉

You should now have:
- ✅ Backend running and verified
- ✅ Frontend apps connected
- ✅ Integration tests passing
- ✅ Understanding of service architecture

For detailed testing, proceed to `INTEGRATION_TEST_PLAN.md`.
