# Regional cells — Phase 1 plan

Status: plan only. Nothing here is built. Phase 0 (ADR 0033 "Status notes") is implemented: the
region registry, `currentRegion()`, `tenants.data_region` as registry ids, the read-only region in
the console, ops console, app and exports, and the sign-up choice behind
`tenancy.signup.regionPicker`.

Phase 1 makes a second region possible without a code change beyond one registry entry. Until a
second region is live, every item must pass the **single-region invariant**: with today's registry,
cookie names, SecureStore keys, API origins, Worker routing and the CI matrix are byte-for-byte
today's.

## The target model (owner decisions, 2026-11-13)

**A region is a property of an academy.** It is never a switcher level, and there is no AWS-style
region dropdown anywhere.

Switchers:

- **One workspace switcher:** Organization → Academy, each academy with its region chip, with
  search. Picking an academy in another region signs into that region on first use, then switches
  silently.
- **The scope switcher** (branches, teams) stays a view filter inside one academy. Unchanged.
- **The organization home** is a cross-region roll-up of figures only (counts and integer minor
  units), never personal records. A region filter appears only when the organization has academies
  in two or more regions.

Hosts:

- Academies keep `<slug>.academorix.com` and their custom domains. The directory resolves the
  region at the edge.
- Regional API hosts are `api.<region>.academorix.com`. Today's `api.academorix.com` is the UAE.
- `auth.academorix.com` resolves the region from the return host, the invite or the workspace slug.
  Failing those, it asks "Find your academy".
- No user-facing `uae.` or `ksa.` app hosts.

Accounts and organizations:

- Accounts are per region (ADR 0033 §5). A multi-country group is one academy per region under one
  Organization.
- Every sign-up already creates an organization (account) plus its first academy (ADR 0030, the way
  Stripe creates an account with its first business). A future **"Solo coach" profile** is the same
  structure — one organization, one academy — with trimmed modules and wording. It is not a
  separate account type. Not built now.

## Checklist

### 1. The directory (`apps/directory`, Cloudflare Worker + D1)

- [ ] Worker `academorix-directory` with D1 tables `regions`, `slugs`, `domains`, `claims`. Rows
      hold a public tenant id at most: no name, no email, no person.
- [ ] `GET /v1/regions`, `GET /v1/resolve?slug=|host=` (public, cached 60 s, rate-limited; an
      unknown slug answers the default region, so nothing leaks).
- [ ] Signed writes from the owning region only: `POST /v1/claims`, `PUT|DELETE /v1/entries`.
- [ ] Tenancy `directory.ts`: subscribe to academy created / slug changed / domain live or removed
      / tenant erased, plus the 6-hourly `tenancy-directory-sync` backfill.
- [ ] With one region: claims are skipped and writes never block sign-up. With two: a slug or
      domain needs a claim first.
- [ ] The founding-offer cap (10 academies) becomes a directory claim once there are two regions.
- [ ] Tests: two regions claim one slug and the second loses; a region can't write another's row;
      a bad signature is refused; resolve falls back to the default.

### 2. Edge routing

- [ ] Console Worker: resolve the region for `<slug>.` and custom hosts; add
      `<meta name="academorix-region">`; proxy `/api` on custom domains to that region's origin.
- [ ] `go.` short links and the slug-move lookup go to the region's API; a miss or 1.5 s timeout
      falls back to the default region.
- [ ] Region-tagged public tokens (`ksa~…`) for short links, share links, pay links, invites and
      calendar feeds. Untagged = the default region, so today's tokens stay valid.
- [ ] Provider webhooks: per-region URLs where the provider allows several; the directory's
      `/hooks/<provider>` fan-out where it allows one.
- [ ] `env-config.ts`: `apiBaseUrl` from the registry (`api.<region>.academorix.com`); remove
      `PUBLIC_API_ORIGIN` and `OWN_API_ORIGIN_ENVS`. The Phase 0 test that pins them equal goes with
      them.
- [ ] The sites Worker, the landing and the operator Worker call the region's API.

### 3. Per-region cookies and sign-in

- [ ] Better Auth `advanced.cookiePrefix: "amx-<id>"` for non-default regions; the default keeps
      today's cookie name. All cookies stay `Domain=academorix.com`.
- [ ] `auth.` picks the region from the return host, invite tag or workspace slug; else the last
      region used on the device; else "Find your academy".
- [ ] A stable "this passkey belongs to another region" answer.
- [ ] Console: one HTTP client per region, created lazily; query keys include the region; the
      workspace switcher merges memberships from every region with a session and offers "Sign in
      to <region>" for the rest.
- [ ] Desktop: a keychain entry per region (the default keeps `session-token`); CSP `connect-src`
      lists every region's API origin.

### 4. Mobile multi-session

- [ ] `backendFor(region)`; the registry from the directory with the bundled copy as fallback.
- [ ] Session store keyed by region: the default keeps `academorix.session`; others use
      `academorix.session.<id>`.
- [ ] Region from the academy link, invite tag or "Find my academy" slug.
- [ ] The academy switcher and the family's children list are the union across signed-in regions,
      each academy's region in words.
- [ ] Sign out of one region or all. The offline queue records each item's region. Push devices
      register in every signed-in region.

### 5. Ops across regions

- [ ] Operator Worker proxies `/api/<region>/…`; cookies `__Host-ops.<region>.` (the default keeps
      `__Host-ops.`).
- [ ] The ops console lists academies from every region the operator is signed into; the region
      filter added in Phase 0 becomes a server-side one.
- [ ] One operator account and roster entry per region. Grants, impersonation sessions and tickets
      stay in the academy's cell.
- [ ] The peer API (`services/lib/region-peer.ts`, Ed25519, counts only) and the organization
      roll-up across regions (`GET /region-peer/organizations/:id/rollups`).

### 6. CI matrix, deploy and secrets

- [ ] `tools/scripts/regions-matrix.mjs <staging|prod>` reads the registry; `backend.yml` rolls the
      same SHA to every region of the stage, default first. With one region the matrix is exactly
      today's job.
- [ ] `tools/scripts/regions-check.mjs`: every `cloudRegion` is in `policy.yaml`
      `residency.allowed_regions`.
- [ ] `deploy-backend.sh` / `rollback-backend.sh --region`.
- [ ] Infisical `/services/backend/regions/<id>` for region-only secrets (scan keys,
      `RegionSigningKey`, `BetterAuthSecret`, the encryption keyrings); `sync-to-encore.sh
      --region` layers it over the shared folder; `check-secrets.sh` per region.
- [ ] `docs/runbooks/open-a-region.md`: cloud account → Encore environment → API domain → scan
      bucket → secrets → registry entry → deploy → smoke test.

### 7. Processors (ADR 0033 §8)

- [ ] Enforce the registry's processor policy in code: `files/scan.ts`, `ocr/providers.ts`,
      `ai/config.ts`, `ai/inference-geo.ts` read the region's entry; a processor that is `off`
      reports "not configured".
- [ ] Move the scan-staging bucket into `me-central-1` (today `SCAN_REGION` is `eu-west-1`).
- [ ] `metadata.region` on new Stripe objects; each region's webhook ignores other regions'
      tenants.

## Before opening KSA

- Confirm AWS's Saudi region code and that Encore supports it (announced for December 2026).
- Flip `ksa` to `live` in the registry with its environments and origins, and add `ksa` nothing
  else: the tenancy CHECK already lists it.
- Turn on `tenancy.signup.regionPicker` only when a founder can actually reach a second cell.
- Publish the help article the console and app link to (`DATA_REGION_HELP_URL`).
