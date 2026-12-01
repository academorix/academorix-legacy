# Legal v2.2 T15: technical controls, the evidence map

For ACA-2562 (Legal v2.2 T15: encryption, privileged MFA, tenant isolation, roles, support time limits, logs, scans).
Written 30 Nov 2026 on `development` at `b5aeaeed33` plus the legal-v22-tech-gaps lane. Each row names the control the
legal texts rely on, where the code enforces it, and how it is checked. The last section lists what is still open and
who owns it.

This page is a map, not a policy. The rules themselves stay where they are: the PII table in `AGENTS.md`, each
service's `AGENTS.md`, `docs/security/threat-model-pilot.md` and `docs/security/pen-test-pack-pilot.md`.

## 1. Encryption

| Control | Where | Checked by |
| --- | --- | --- |
| An academy's own secrets (BYO SMS credentials and other `secret` settings) are AES-256-GCM ciphertext under the academy's data key; the data key is sealed by the platform keyring `SettingsEnvelopeKey` (an Encore `secret()`, set by a human) | `services/platform/settings/secrets.ts` | the settings service tests; outside local / test an unset key refuses to seal or open |
| Provider tokens (Footbar OAuth access + refresh) encrypted at rest, never sent to a client | `services/coaching/wearables` through `@academorix/backend-kit/token-crypto` | the wearables tests; PII table row "Footbar OAuth tokens" |
| Data at rest in the production database and buckets | Cloud SQL and Cloud Storage in `academorix-prod` (Google-managed encryption at rest) | provider default; `docs/runbooks/backups-and-restore.md` names the instance |
| Data in transit | HTTPS only on every public host (Cloudflare in front of the apps, Encore Cloud for the API) | `docs/runbooks/domains.md`, `docs/runbooks/edge.md` |
| IP addresses and user agents in the audit log stored only as salted hashes | `services/platform/audit`, `@academorix/audit` | the audit tests; PII table row "Audit log" |

## 2. Privileged access needs a second factor

| Control | Where | Checked by |
| --- | --- | --- |
| Passkeys, authenticator codes (TOTP) and backup codes | `services/platform/identity/second-factor.ts`, `better-auth.ts` | identity tests |
| An academy can require a second factor for chosen roles; after the grace period a member without one loses the academy's grants until they enrol | `services/platform/identity/factor-enforcement.ts` (settings `security.factor.requireFor`, `security.factor.graceDays`) | `factor-enforcement.test.ts` |
| Step-up: a sensitive change needs a second factor proved in the last 10 minutes | `services/lib/step-up.ts` (`STEP_UP_MAX_AGE_MS`) | its callers' tests |
| Ops operators: sign-in needs a second factor (`OPERATOR_FACTORS`), and every operator write calls `requireOperatorStepUp` after the capability check and before any read or write | `services/platform/identity/operator-sign-in.ts`, `services/lib/operator-authority.ts` | `services/platform/support/ops-auth.test.ts`, `operator-writes.test.ts` |

## 3. Tenant isolation

| Control | Where | Checked by |
| --- | --- | --- |
| Tenant and scope come from the session, never from the request | `AGENTS.md` rule 10; the auth handler (`services/platform/identity/auth.ts`) | the isolation tests below |
| Row-level security ENABLE + FORCE on every tenant table, with an `app.tenant_id` policy | each service's migrations; global-by-design tables listed in `tools/scripts/rls-audit/global-tables.json` | `tools/scripts/rls-audit/run.mjs` (local); `docs/audits/rls-staging-2026-10-13.md`, `docs/audits/rls-prod-2026-10-17.md` |
| Tenant B cannot list, read, change or delete tenant A's rows through any endpoint | one `isolation.test.ts` per service with tenant-owned tables (43 on 30 Nov) | the Encore suite (`backend.yml`) |
| Medical data in its own database | `services/care/medical` | PII table row "Care services on Postgres" |

## 4. Roles and least privilege

| Control | Where | Checked by |
| --- | --- | --- |
| Every exposed write declares the permission it needs (or a written reason: public, own, operator, by design) | `tools/scripts/data/write-permissions.json` | `node tools/scripts/write-permissions.mjs --check` in `ci.yml` verify |
| No write is gated by a role name alone | `tools/scripts/role-gate-guard.mjs` | `ci.yml` verify |
| Owner / admin never read safeguarding cases or clinical notes; medical reads need the restricted `medical.profile.read` | `services/care/safety`, `services/care/medical` | those services' tests |

## 5. Support access is time-limited

| Control | Where | Checked by |
| --- | --- | --- |
| Only the academy's owner grants support access; special-category records need a special reader as well | `services/platform/support/endpoints.ts` (`createGrant`) | `services/platform/support/grants.test.ts` |
| A grant lasts 1, 4, 24, 72 or 168 hours, nothing else (`GRANT_HOURS_RULE`, `SUPPORT_GRANT_MAX_HOURS`) and expires by itself | `services/platform/support/policy.ts` | `policy.test.ts`, `grants.test.ts` |
| Every request served in a support session is recorded (method, path, outcome) and shown to the academy | `services/platform/support` | PII table row "Support access" |

## 6. Logs

| Control | Where | Checked by |
| --- | --- | --- |
| Audit log: actor, before / after, reason; each event sealed into a hash chain that can be verified | `services/platform/audit/chain.ts` (`sealEvent`, `verifyChain`) | `services/platform/audit/audit.test.ts`; the restore proof in `.github/workflows/e2e.yml` |
| Personal and special-category values masked unless `audit.reveal_pii` / `audit.reveal_special`; a reveal needs a reason and is itself logged | `@academorix/audit` | audit tests |
| Family access log ("who viewed my child's data"); every medical read is `record.viewed` | `services/care/safety`, `services/care/medical` | those services' tests |
| Crash reports and analytics carry no personal data | `docs/adr/0008-sentry-mobile-errors.md`, `@academorix/analytics` | PII table rows "Crash / error reports", "Product analytics events" |

## 7. Scans

| Scan | What it covers | Runs | Fails on |
| --- | --- | --- | --- |
| gitleaks (`.gitleaks.toml`) | secrets in staged files, a train's own history, every ref | `lefthook.yml` (pre-commit, fails closed without gitleaks), `full-checks.yml` (trains), `secrets-all-refs.yml` (nightly) | any finding |
| OSV-Scanner (`osv-scanner.toml`) | known vulnerabilities in every tracked lockfile: `pnpm-lock.yaml`, `apps/console/src-tauri/Cargo.lock`, `tools/box/eas-cli/package-lock.json`, `workers/video-analysis/requirements-*.txt` | `security-scans.yml` job "Dependency scan": lockfile pull requests, merges to main / development, nightly, by hand; locally `pnpm deps:scan` | any finding not ignored in `osv-scanner.toml`, a scanner error, or a broken ignore rule. Pinned versions only (`--no-resolve`): the Python requirement files are not resolved through deps.dev |
| actionlint | GitHub Actions workflow errors | `security-scans.yml` job "Workflow scan" | any finding (clean on 30 Nov 2026) |
| zizmor (offline) | GitHub Actions security (unpinned actions, template injection, credential persistence ...) | `security-scans.yml` job "Workflow scan" | REPORT ONLY: 96 high findings on 30 Nov 2026: 87 actions pinned to a tag instead of a commit (unpinned-uses), 6 github-env, 2 cache-poisoning, 1 dangerous-triggers; none in `security-scans.yml` |
| External penetration test | the whole pilot surface on staging | not run: `docs/security/pen-test-pack-pilot.md` is ready for a vendor | the vendor's report |

**A dependency finding.** Fix it with a version bump (`pnpm up`, or an override in `pnpm-workspace.yaml`). When no fixed
release exists, ignore that one advisory for a while in `osv-scanner.toml`:

```toml
[[IgnoredVulns]]
id = "GHSA-xxxx-xxxx-xxxx"
ignoreUntil = 2027-01-31 # at most 90 days ahead
reason = "pulled in by <parent package>; no fixed release yet (checked 30 Nov 2026)"
```

`ci/scripts/dependency-scan.mjs` refuses anything else in that file: a package-wide `[[PackageOverrides]]`, an entry with
no reason or a short one, a lapsed expiry or one more than 90 days ahead. Renew an entry only after rechecking the parent.

**The first run (30 Nov 2026, `development` at `b5aeaeed33`).** 22 advisories, none in code that ships to a family or an
academy's browser:

| Lockfile | Advisories | What pulls them in | The fix |
| --- | --- | --- | --- |
| `apps/console/src-tauri/Cargo.lock` (Tauri desktop shell; desktop moves to Electron) | 16: rustls 0.22 and rustls-webpki 0.102 (8), cookie, url, glib, chrono, proc-macro-error, zbus_names, zvariant, zvariant_derive | sentry 0.34 (rustls 0.22), tauri / wry (cookie), gtk-rs 0.18 and zbus (Linux), serde_with (chrono); url is direct | `cargo update` plus a sentry upgrade and a desktop build, or retire the shell with the Electron move |
| `pnpm-lock.yaml` | 2: glob (GHSA-3g3m-2fjr-6pw4), minimatch (GHSA-g3hv-75wg-m249) | build and dev tooling | a `pnpm-workspace.yaml` override once the parents accept the major versions |
| `tools/box/eas-cli/package-lock.json` (box build tool) | 5: the same glob and minimatch, diff, ts-deepmerge, uuid | eas-cli | an eas-cli lock refresh or release |
| `workers/video-analysis/requirements-ml.txt` (local venv only) | 1: pytest (PYSEC-2026-1845) | the worker's tests | pytest 9.0.3, tested with the pipeline |

Each is ignored by its id in `osv-scanner.toml` until 2027-02-27 with the reason above, so the job starts green and fails
on the first new advisory. The build box could not fix them: every bump needs a network install and a full verify.

## 8. Open items

| Item | Owner | Where |
| --- | --- | --- |
| Run the external penetration test (pick the vendor, pay, set the window inside the pilot's first month) | owner (vendor), Nour (security) | `docs/security/pen-test-pack-pilot.md` section 9 |
| Run the first full production restore test and record the measured recovery time | owner (production commands are owner-only) | `docs/runbooks/backups-and-restore.md` section 6; ACA-2194 |
| Fix zizmor's high findings (pin actions to commits, as the Stackra template does), then make the zizmor step blocking | security, next CI round | `.github/workflows/security-scans.yml` |
| Fix the 22 baseline advisories by bumps before their ignores lapse on 2027-02-27 (section 7) | security, the desktop and tooling owners | `osv-scanner.toml` |
| Make "Dependency scan" and "Workflow scan" required checks once both are green | owner (repository settings) | GitHub branch rules |
