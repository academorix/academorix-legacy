# Deployment Documentation Index

This directory contains comprehensive deployment documentation for Academorix production environment.

---

## Documents

### 1. [DEPLOYMENT-CHECKLIST.md](./DEPLOYMENT-CHECKLIST.md)
**Complete deployment checklist** covering:
- Pre-deployment verification
- Account setup guide (all required services)
- Secret configuration guide
- Backend deployment steps (Encore Cloud)
- Frontend deployment steps (Cloudflare Workers, EAS)
- Post-deployment verification
- Rollback procedures

**Use this for**: First production deployment, training new team members

---

### 2. [SECRETS-REFERENCE.md](./SECRETS-REFERENCE.md)
**Secrets and credentials reference** covering:
- Complete inventory of all secrets by service
- Secret generation guidelines
- Setting secrets in Encore, Cloudflare, and CI
- Secret rotation procedures
- Emergency procedures for compromised secrets

**Use this for**: Setting up production secrets, rotating credentials

---

### 3. [ROLLBACK-PROCEDURES.md](./ROLLBACK-PROCEDURES.md)
**Rollback and recovery procedures** covering:
- Decision matrix (when to rollback vs forward-fix)
- Backend rollback (Encore Cloud)
- Frontend rollback (Cloudflare Workers)
- Database rollback and point-in-time recovery
- Mobile app rollback (EAS, app stores)
- Emergency scenarios
- Post-rollback actions

**Use this for**: When something goes wrong in production

---

### 4. [MONITORING-SETUP.md](./MONITORING-SETUP.md)
**Monitoring and alerting configuration** covering:
- Monitoring stack (Encore, Cloudflare, EAS, PostHog)
- Metrics collection and visualization
- Log aggregation
- Alerting configuration
- Uptime monitoring setup
- Incident response workflow

**Use this for**: Setting up production monitoring, incident response

---

## Quick Links

### For First Deployment
1. Read **DEPLOYMENT-CHECKLIST.md** → Section 2 (Account Setup)
2. Set up accounts (Cloudflare, Apple Developer, Expo, Stripe, Encore, Sanity, PostHog)
3. Follow **SECRETS-REFERENCE.md** to set all secrets
4. Follow **DEPLOYMENT-CHECKLIST.md** → Section 4 (Backend Deployment)
5. Follow **DEPLOYMENT-CHECKLIST.md** → Section 5 (Frontend Deployment)
6. Follow **MONITORING-SETUP.md** to configure alerts

### For Emergency
1. Check **ROLLBACK-PROCEDURES.md** → Decision Matrix
2. Follow appropriate rollback procedure
3. Follow **MONITORING-SETUP.md** → Incident Response
4. Conduct post-mortem

### For Updates/Changes
1. Verify changes pass: `pnpm verify`
2. Deploy backend: `encore deploy --env production`
3. Deploy console: `npx wrangler deploy` (in `apps/console`)
4. Deploy landing: `npx wrangler deploy` (in `apps/web`)
5. Build mobile: `eas build --platform ios --profile production`
6. Submit to stores: `eas submit --platform ios --profile production`

---

## Related Documentation

- **Main README**: `/README.md` - Project overview and development setup
- **Blueprint**: `/Users/akouta/Projects/academorix-domain-blueprint.md` - Product specification
- **Tasks**: `/TASKS.md` - Build plan and progress
- **AGENTS.md** (root) - Project-level agent instructions
- **AGENTS.md** (per service) - Service-specific instructions

---

## Document Maintenance

**Owners**:
- **DEPLOYMENT-CHECKLIST.md**: ops@academorix.com
- **SECRETS-REFERENCE.md**: ops@academorix.com
- **ROLLBACK-PROCEDURES.md**: ops-oncall@academorix.com
- **MONITORING-SETUP.md**: ops-oncall@academorix.com

**Update Triggers**:
- New services deployed
- Architecture changes
- New secrets required
- Incidents (update ROLLBACK-PROCEDURES.md with learnings)
- New monitoring tools

**Review Schedule**: Quarterly (before each quarterly release)

---

**Last Updated**: 2026-09-30  
**Status**: Pre-production (complete all checklists before first deployment)
