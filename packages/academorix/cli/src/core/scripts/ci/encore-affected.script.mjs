#!/usr/bin/env node
/*
 * Which Encore test files a change needs: one selection, two users.
 *
 *   - the local pre-push run (`academorix ci encore-affected`): the NEAREST tests, under a cap
 *     (planEncoreTests: changed tests, x.test.ts next to a changed x.ts, the test files importing a
 *     changed file, then the changed services' tests while they fit);
 *   - CI (backend.yml, the `changes` job of a pull request into development, staging, integrate/** or
 *     launch/**): the tests the change reaches (selectEncoreTests), run as one parallel job per
 *     service (servicePlan, ACA-2356 step 3), or packed onto as few duration shards as they need
 *     (shardPlan) when the change reaches more than MAX_SERVICE_JOBS jobs' worth of services (testMatrix).
 *     It is the pull request's early answer; the gates stay full: every push to integrate/** and
 *     every pull request into main runs the whole suite.
 *
 * CI's selection, over-selecting rather than missing:
 *   1. any change to a foundation every test stands on runs the FULL suite: services/platform/service-kit/**,
 *      services/scripts/** (the test runner, the shard packing and its weights), the auth handler
 *      (services/id/identity/src/modules/identity/services/auth.service.ts: the one Gateway in front of every service), the app's top-level
 *      files (encore.app, package.json, tsconfig.json, vite.config.ts …), a workspace package the
 *      backend depends on (directly or through another package), the lockfile and root manifests,
 *      backend.yml, the CI actions, and this file;
 *   2. otherwise, starting from the changed files:
 *        - a changed test file runs, and every test file of a changed service (the nearest
 *          encore.service.ts above the file);
 *        - ALWAYS: the tests that read the code base itself run on every backend change; READS: a
 *          change to data a test reads at run time outside services/ (locales, apps/academorix/docs/src/internal/domain-connect,
 *          apps/ and packages/ sources) runs that test;
 *        - a changed migration runs the files reaching its database by name (SQLDatabase.named);
 *        - a path git would quote (non-ASCII, control characters) or with spaces runs everything;
 *        - imports, transitively and at any depth within services/: a file that imports (relative
 *          import, re-export, side-effect or dynamic import) an affected file is affected;
 *        - service calls, up to MAX_CALL_HOPS deep: an affected file affects the endpoints it
 *          declares (`export const x = api(…)`), and every file calling one of them through
 *          `~encore/clients` is affected (a client imported without a visible member call counts as
 *          calling all of that service; a namespace or dynamic import of the clients, every service).
 *          An affected encore.service.ts (its middleware), or a changed migration / JSON / asset,
 *          affects every endpoint of its service;
 *        - Pub/Sub: an affected subscriber runs every test file that imports its topic's module
 *          (delivery is asynchronous, so a subscriber never fails its publisher's request).
 *      Every affected test file runs. Notes (*.md) change nothing; a deleted file still reaches its
 *      importers through their import text. When backend code changed but no test is reached (a
 *      service without tests), one small test file still runs: `encore test` builds the whole app
 *      first, so the app is proven to build.
 *
 *   Why a depth for service calls: the services call each other so densely (most tests provision a
 *   tenant through tenancy, whose endpoint files import half the platform) that following calls
 *   without a limit reaches 65-85 % of the suite from any service; at file granularity that is noise
 *   (an endpoint file that imports something for one endpoint marks all of them). Two calls deep
 *   covers a test → endpoint → endpoint-that-reaches-the-change chain; anything deeper is caught by
 *   the full suite on the push to integrate/** that follows the merge (never cancelled).
 *
 * `node packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs [--repo <dir>] [--base <rev>] [--head <rev>]
 *  [--changed-from <file|->] [--full <reason>] [--full-unless-notes <reason>] [--github-output]` prints the plan as JSON (and writes the step outputs `mode`,
 *  `files`, `matrix`, `shards`, `reason` with --github-output). Without --base it compares HEAD^1
 *  with HEAD: on a pull request's merge commit, exactly what the tested tree changes on its base.
 *  --full runs the whole suite whatever changed; --full-unless-notes runs it unless every changed
 *  path is a note (*.md).
 */
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { changedFiles, isNote, isOddPath, writeGithubOutputs } from "./changed-files.script.mjs";

/**
 * The full suite's shard count (backend.yml's matrix when the whole suite runs): the SELF_HOSTED_SHARDS our
 * online runners take in one wave, plus HOSTED_SHARDS on GitHub-hosted ubuntu-latest (ACA-2112).
 */
export const SELF_HOSTED_SHARDS = 7;
/** Shards past SELF_HOSTED_SHARDS run on this GitHub-hosted label. */
export const HOSTED_RUNNER = "ubuntu-latest";
/**
 * Train 20i (ACA-2112): 7 runners online (box 2: 3, the runner box: 4) took 24 shards in about four waves, and two
 * shards ran past 15 minutes on a busy machine (2/24: 24.6 min, 22/24: 18.7 min). Those two go to hosted VMs.
 */
export const HOSTED_SHARDS = 2;
export const FULL_SHARDS = SELF_HOSTED_SHARDS + HOSTED_SHARDS;
/** Minutes of measured test time per shard for a selection (a full shard is ~115 min / FULL_SHARDS). */
export const SHARD_TARGET_MS = 5 * 60_000;

/**
 * backend.yml's `test` matrix for `shards` shards: shard n (1-based) runs on `selfRunner` (vars.CI_TEST_RUNNER) while
 * n <= SELF_HOSTED_SHARDS, else on HOSTED_RUNNER. Read as `strategy.matrix`, so `include` keeps the order.
 * With `selfHostedOnly` (CI trim t5, FIG-88: no test on a GitHub-hosted runner; backend.yml sets
 * ENCORE_SELF_HOSTED_ONLY=true) EVERY shard runs on `selfRunner`, and an empty `selfRunner` stays empty (the job
 * then fails at start) instead of falling back to HOSTED_RUNNER.
 * @param {number} shards
 * @param {string} selfRunner
 * @param {{ selfHostedOnly?: boolean }} [options]
 */
export function shardMatrix(shards, selfRunner, { selfHostedOnly = false } = {}) {
  const named = String(selfRunner ?? "").trim();
  const self = named || (selfHostedOnly ? "" : HOSTED_RUNNER);
  return {
    include: Array.from({ length: shards }, (_, i) => ({
      shard: i + 1,
      runner: selfHostedOnly || i < SELF_HOSTED_SHARDS ? self : HOSTED_RUNNER,
    })),
  };
}
/**
 * How many service calls deep a change is followed: a test that calls (through ~encore/clients) an
 * endpoint whose code reaches the change is 1; a test calling an endpoint that calls such an endpoint
 * is 2. Imports cost nothing at any depth.
 */
export const MAX_CALL_HOPS = 2;
/** Run when backend code changed but no test reached it: `encore test` still builds the whole app. */
export const SMOKE_TEST = "platform/service-kit/__tests__/errors.test.ts";
/**
 * The app's single authHandler and Gateway: every authenticated endpoint of every service runs behind
 * it, without importing it or calling it through ~encore/clients, so no graph reaches its tests.
 */
export const AUTH_HANDLER = "services/id/identity/src/modules/identity/services/auth.service.ts";
/**
 * The services' shared code (development's services/platform/service-kit): it has no encore.service.ts and sits under
 * platform/, so its tests group as one unit of their own, never under "platform"; services import it
 * as `#lib/<file>` (services/tsconfig.json paths), which the import scan reads as that folder
 * (Window B, ACA-2958).
 */
export const SHARED_CODE = "platform/service-kit";
/** Never selected: it runs on its own (seed-coverage.yml "encore test (seed)", SEED_COVERAGE=1). */
export const SEPARATE = new Set(["platform/service-kit/seed/__tests__/coverage.test.ts"]);

/**
 * Tests that read the code base itself (catalog coverage, secret and error-code scans, sensitive
 * endpoint and financial-tag checks, review-run subscriber scans, locale and docs data): they can
 * fail on any backend change, whatever imports it, so they run on every one.
 */
export const ALWAYS = [
  "care/safety/src/__tests__/consent-text.test.ts",
  "care/safety/src/__tests__/video-consent-text.test.ts",
  // Scans every service's sources for who calls safety's memberErasureLinks (ACA-2020).
  "care/safety/src/__tests__/member-erasure-callers.test.ts",
  // Reads the endpoint files of video-analysis and platform/files: a link to a child's video must stay sensitive.
  "vision/video-analysis/src/__tests__/sensitive-links.test.ts",
  // Scans every service's sources for a Subscription to each wearables topic (ACA-930).
  "academorix/wearables/src/__tests__/events-subscribers.test.ts",
  "academorix/assistant/src/__tests__/help-corpus.test.ts",
  // Scans every service's sources for account-erased subscriptions (and reads Better Stack's config: READS).
  "platform/service-kit/__tests__/account-erased-retry.test.ts",
  // Pins services/encore.app (CORS). Both it and services/platform/service-kit are foundations (full suite), so this
  // entry only keeps the test with every other selection.
  "platform/service-kit/__tests__/env-config.test.ts",
  "platform/service-kit/__tests__/error-codes-coverage.test.ts",
  "platform/service-kit/__tests__/error-codes-platform.test.ts",
  // Scans every service's sources for /dev/ endpoints and their local-only guard (ACA-2189).
  "platform/service-kit/__tests__/dev-endpoints-local-only.test.ts",
  // Scans services, apps and workers for a hard-coded Academorix sender (ACA-2163).
  "platform/service-kit/__tests__/mail-sender-guard.test.ts",
  // Scans every service's sources and services/oversight against the oversight-api routes (READS).
  "platform/service-kit/__tests__/oversight-sso-tripwire.test.ts",
  // Scan every service's sources (the principal guard on each encore.service.ts; read-only tags).
  "platform/service-kit/__tests__/principal-guard.test.ts",
  "platform/service-kit/__tests__/provider-mode.test.ts",
  "platform/service-kit/__tests__/read-only.test.ts",
  "platform/service-kit/__tests__/secrets.test.ts",
  "pay/commerce/src/__tests__/financial-tags.test.ts",
  // Reads apps/academorix/docs/src/internal/policies/legal/v1.0* (the Bedrock route clauses): a legal text is a note, which selects nothing
  // on its own, so the test runs on every backend change.
  "platform/ai/src/modules/ai/__tests__/bedrock-route-gate.test.ts",
  // Scans every service's sources: no platform call carries athlete data (ACA-2892).
  "platform/ai/src/modules/ai/__tests__/platform-rule.test.ts",
  // Scans every service's sources for the AI routing calls.
  "platform/ai/src/modules/ai/__tests__/routing.test.ts",
  "platform/ai/src/__tests__/sensitive-endpoints.test.ts",
  "platform/audit/src/__tests__/catalog-coverage.test.ts",
  "platform/config/src/__tests__/catalog-coverage.test.ts",
  // Holds the deploy guard's database list to every `new SQLDatabase` and its token to one reader (ACA-2851).
  "platform/config/src/__tests__/deploy-migrations.test.ts",
  // Holds the roll ledger to two routes under /internal/deploy/, one setter of app.deploy_ledger and append-only SQL (ACA-2851 r3).
  "platform/config/src/__tests__/deploy-ledger.test.ts",
  // Holds the ledger's retire list to one route under /internal/deploy/ across every service's sources (ACA-2851 r4).
  "platform/config/src/__tests__/deploy-retire.test.ts",
  "platform/config/src/modules/bootstrap/__tests__/sentinel.test.ts",
  // Reads every app's wrangler.jsonc (READS) and the hosts apps/academorix/docs/src/internal/runbooks/*.md names: a runbook is a
  // note, which selects nothing on its own, so the test runs on every backend change.
  "id/identity/src/__tests__/trusted-origins.test.ts",
  "platform/iam/src/__tests__/catalog-coverage.test.ts",
  // Pins the sender class at every send call site, including the family invite in academorix/people.
  "platform/notifications/src/__tests__/sender-class.test.ts",
  // Scans every service's sources for module-prefixed setting keys.
  "platform/settings/src/modules/settings/__tests__/module-prefix-scan.test.ts",
  "platform/support/src/modules/ops_monitoring/__tests__/ops-jobs.test.ts",
  "platform/tenancy/src/modules/domain/__tests__/domain-connect.test.ts",
  // Scans every service's sources for tenant-erasure receipts.
  "platform/tenancy/src/modules/erasure/__tests__/erasure-services.test.ts",
  // Hashes apps/academorix/docs/src/internal/policies/legal/v1.0/*.md against LEGAL_DOCUMENTS (@academorix/domain, a backend package: full
  // suite). A legal text is a note, which selects nothing on its own, so the test runs on every
  // backend change.
  "platform/tenancy/src/__tests__/requirements-documents.test.ts",
  "platform/tenancy/src/modules/tenancy/__tests__/review-run-memory.test.ts",
  // Reads apps/academorix/docs/src/content/docs (mdx notes select nothing): the help corpus must match them (ACA-3015).
  "academorix/assistant/src/__tests__/docs-help-corpus.test.ts",
  // Reads the DPIA addendum and checks every file it cites exists (a note, so it runs on every backend change).
  "academorix/assistant/src/__tests__/security/dpia-surface.test.ts",
  // Reads the legal drafts and consent texts (notes) and checks every file they cite exists.
  "academorix/assistant/src/__tests__/security/legal-wording.test.ts",
  // Reads the AI-surface threat model (a note) and the files it names.
  "academorix/assistant/src/__tests__/security/threats.test.ts",
  // Scans every service folder for databases and their migrations.
  "platform/config/src/__tests__/deploy-migrations-coverage.test.ts",
  // Scans every service for the subscribers of the grant-changed topic.
  "platform/iam/src/modules/grants/__tests__/grant-changed-subscribers.test.ts",
  // Scans every service for account-merge moves.
  "platform/service-kit/__tests__/account-merge-coverage.test.ts",
  "platform/tenancy/src/modules/tenancy/__tests__/review-run.test.ts",
];

/**
 * Tests that read files outside services/ at run time (or import a tree outside it whose own imports
 * the scan does not follow), and the repository paths they read: a change under one of these prefixes
 * runs the test even when nothing under services/ changed.
 */
export const READS = {
  // Reads the workforce settings labels from every locale.
  "workforce/workforce/src/modules/workforce/__tests__/settings.test.ts": [
    "packages/figentra/i18n/assets/lang/",
  ],
  "care/safety/src/__tests__/consent-text.test.ts": ["packages/figentra/i18n/assets/lang/"],
  // Reads the emergency strings from every locale.
  "care/safety/src/__tests__/emergency-first-chunk.test.ts": [
    "packages/figentra/i18n/assets/lang/",
  ],
  "care/safety/src/__tests__/video-consent-text.test.ts": ["packages/figentra/i18n/assets/lang/"],
  // Read gpu_region from the tfvars of infra/gcp-vision (ACA-2506).
  "vision/video-analysis/src/modules/match_analysis/__tests__/batch-client.test.ts": [
    "infra/gcp-vision/",
  ],
  "vision/video-analysis/src/modules/cloudrun/__tests__/gpu-region.test.ts": ["infra/gcp-vision/"],
  // Holds the rules to the worker's football match-data spec.
  "vision/video-analysis/src/__tests__/match-data-rules.test.ts": [
    "workers/vision/video-analysis/src/worker/__tests__/match-data-spec-football.json",
  ],
  // Reads the competition test world's source (another service), so a change to that file runs it.
  "vision/video-analysis/src/__tests__/test-world-teams.test.ts": [
    "services/competitions/competition/src/__tests__/test-world.ts",
  ],
  "academorix/assistant/src/__tests__/help-corpus.test.ts": ["packages/figentra/i18n/assets/lang/"],
  // Pins the request tool cap below the engine guard: it reads MAX_TOOLS from the source of the
  // platform/ai step call (another service), so a change to that one file runs it.
  "academorix/assistant/src/modules/agent/__tests__/tool-cap.test.ts": [
    "services/platform/ai/src/modules/ai/functions/step-call.function.ts",
  ],
  // It imports the marketing pages, whose own imports (facts, copy …) the scan of services/ never
  // follows: any change under their two folders (development's apps/web/lib/marketing) runs it.
  "academorix/assistant/src/__tests__/public-help-corpus.test.ts": [
    "apps/academorix/landing/src/constants/marketing/",
    "apps/academorix/landing/src/functions/marketing/",
  ],
  // Reads the Better Stack retention config beside its scan of the services (ALWAYS).
  "platform/service-kit/__tests__/account-erased-retry.test.ts": [
    "infra/platform/config/betterstack.json",
  ],
  "platform/service-kit/__tests__/error-codes-platform.test.ts": [
    "packages/figentra/i18n/assets/lang/",
  ],
  "platform/service-kit/__tests__/mail-sender-guard.test.ts": [
    "apps/",
    "workers/",
    "packages/academorix/emails/",
  ],
  // Reads the gate files of the four services with their own module gate.
  "platform/service-kit/__tests__/own-module-gates.test.ts": [
    "services/workforce/workforce/src/modules/workforce/functions/authz.function.ts",
    "services/showcase/mediaday/src/modules/mediaday/functions/authz.function.ts",
    "services/community/community/src/modules/access/services/gate.service.ts",
    "services/academorix/messaging/src/modules/messaging/functions/gate.function.ts",
  ],
  // Holds services/oversight to the routes of the oversight-api package.
  "platform/service-kit/__tests__/oversight-sso-tripwire.test.ts": [
    "packages/oversight/api/src/__tests__/",
  ],
  "platform/service-kit/__tests__/provider-mode.test.ts": [
    "apps/e2e/src/__tests__/preview/support/",
  ],
  // Reads the video-analysis migrations (another service's folder).
  "platform/service-kit/seed/__tests__/video-coverage-exempt.test.ts": [
    "services/vision/video-analysis/src/database/migrations/",
  ],
  "platform/config/src/__tests__/catalog-coverage.test.ts": ["apps/", "packages/"],
  "platform/iam/src/__tests__/catalog-coverage.test.ts": [
    "apps/academorix/console/src/",
    "apps/academorix/mobile/",
    "packages/",
  ],
  // Reads the Better Stack retention config.
  "id/identity/src/modules/identity/__tests__/account-erase-log.test.ts": [
    "infra/platform/config/betterstack.json",
  ],
  // Reads apps/<app>/wrangler.jsonc for the hosts our Workers route (its runbook half is under ALWAYS).
  "id/identity/src/__tests__/trusted-origins.test.ts": ["apps/"],
  // Reads the product units map (which folder each product binding comes from).
  "platform/settings/src/modules/settings/__tests__/product-registration.test.ts": [
    "packages/academorix/cli/src/config/structure/product-units.json",
  ],
  "platform/tenancy/src/modules/domain/__tests__/domain-connect.test.ts": [
    "apps/academorix/docs/src/internal/domain-connect/",
  ],
  "sites/website/src/modules/site_control/__tests__/locales.test.ts": [
    "packages/academorix/api/src/core/comms/website.ts",
    "apps/academorix/landing/src/functions/i18n/locale.function.ts",
  ],
  // Reads the flag registry and its all-on list in packages/academorix/api, and the action catalogue.
  "academorix/assistant/src/__tests__/consent-channels-rule.test.ts": [
    "packages/academorix/api/src/core/flags.ts",
    "packages/academorix/api/src/core/flags.meta.ts",
    "packages/academorix/api/src/core/__tests__/flags.test.ts",
    "apps/academorix/docs/src/internal/api/actions.json",
  ],
  // Reads the action catalogue, the MCP manifest, the field classes and every platform/config migration.
  "academorix/assistant/src/__tests__/security/generated-tools.test.ts": [
    "apps/academorix/docs/src/internal/api/actions.json",
    "apps/academorix/docs/src/internal/api/mcp-manifest.json",
    "apps/academorix/docs/src/internal/privacy/field-classes.json",
    "services/platform/config/src/database/migrations/",
  ],
  // Reads the action catalogue and the field classes.
  "academorix/assistant/src/__tests__/security/safety-lines.test.ts": [
    "apps/academorix/docs/src/internal/api/actions.json",
    "apps/academorix/docs/src/internal/privacy/field-classes.json",
  ],
  // Reads the operator trail wording of platform/support (another service).
  "id/identity/src/modules/identity/__tests__/account-events.test.ts": [
    "services/platform/support/src/modules/support_access/actions/internal.action.ts",
  ],
  // Reads the demo world money seeder of platform/tenancy (another service).
  "pay/commerce/src/modules/commerce/__tests__/dev-seed-plan.test.ts": [
    "services/platform/tenancy/src/database/seeders/demo-world-money.seeder.ts",
  ],
  // Reads the mobile app config (the passkey relying party id).
  "platform/service-kit/__tests__/passkey-rp-id.test.ts": ["apps/academorix/mobile/app.config.ts"],
  // Imports the oversight-api reason codes (outside services/).
  "platform/service-kit/__tests__/sso-reauth-code.test.ts": [
    "packages/oversight/api/src/core/reason-codes",
  ],
  // Reads identity's token-revocation-switch-api.ts (another service).
  "platform/support/src/__tests__/revocation-check-rule.test.ts": [
    "services/id/identity/src/modules/identity/actions/token-revocation-switch-api.ts",
  ],
};

/** Tests that read files of their own service only (covered as tests of a changed service). */
export const OWN_SERVICE_READERS = [
  // Reads its own service's migration (academorix/people/src/database/migrations).
  "academorix/people/src/modules/crm/__tests__/registration-kit-rules.test.ts",
  "academorix/assistant/src/modules/agent/__tests__/studio.test.ts",
  "academorix/assistant/src/modules/agent/__tests__/tools.test.ts",
  "platform/config/src/modules/config/__tests__/api.test.ts",
  "platform/config/src/modules/config/__tests__/migrations.test.ts",
  // Reads its own service's migration (platform/config/src/database/migrations).
  "platform/config/src/modules/flags/__tests__/owner-all-on-store.test.ts",
  // Reads dev-seed.test.ts beside it; the "../../care/safety/…" strings are import names it looks for.
  "platform/tenancy/src/modules/tenancy/__tests__/dev-seed-consents.test.ts",
  // Read their own service folder (a migration, a source file, a fixture) along a path that climbs out of the test folder (ACA-3015).
  "academorix/assistant/src/__tests__/channels/link-scan.test.ts",
  "academorix/assistant/src/__tests__/channels/metering-wiring.test.ts",
  "academorix/assistant/src/__tests__/migrations.test.ts",
  "academorix/assistant/src/modules/agent/__tests__/role-set.test.ts",
  "academorix/assistant/src/modules/assistant/evals/__tests__/generated-tools.test.ts",
  "academorix/assistant/src/modules/assistant/evals/__tests__/live.test.ts",
  "academorix/assistant/src/modules/assistant/evals/__tests__/role-tools.test.ts",
  "academorix/marketing/src/__tests__/widget-events-list.test.ts",
  "academorix/marketing/src/modules/site/__tests__/meta-ads-audience.test.ts",
  "academorix/marketing/src/modules/site/__tests__/widget-counts-cap-pins.test.ts",
  "academorix/messaging/src/modules/messaging/__tests__/gate.test.ts",
  "academorix/people/src/__tests__/migrations.test.ts",
  "academorix/people/src/modules/athletes/__tests__/consent-mirror-backfill.test.ts",
  "care/safety/src/__tests__/dsl-rota-delivery-model.test.ts",
  "care/safety/src/__tests__/migrations-backfill.test.ts",
  "community/community/src/modules/access/__tests__/gate.test.ts",
  "id/identity/src/modules/account/__tests__/account-erase-job.test.ts",
  "id/identity/src/modules/identity/__tests__/jsonb-strings-migration.test.ts",
  "id/identity/src/modules/identity/__tests__/legacy-session-cookie.test.ts",
  "id/identity/src/modules/identity/__tests__/password-turnstile-rule.test.ts",
  "id/identity/src/modules/identity/__tests__/token-revocation-paths.test.ts",
  "oversight/oversight/src/modules/oversight/__tests__/route-guards.test.ts",
  "pay/commerce/src/modules/commerce/__tests__/connect-balance.test.ts",
  "pay/commerce/src/modules/commerce/__tests__/money-gate.test.ts",
  "pay/commerce/src/modules/commerce/__tests__/raise-while-paused.test.ts",
  "pay/commerce/src/modules/commerce/__tests__/terminal.test.ts",
  "pay/commerce/src/modules/entitlements/__tests__/academy-cancel-tripwire.test.ts",
  "pay/commerce/src/modules/entitlements/__tests__/charge-safety.test.ts",
  "platform/ai/src/modules/ai/__tests__/bedrock-adapter.test.ts",
  "platform/config/src/__tests__/attestation-read.test.ts",
  "platform/config/src/__tests__/deploy-ledger-rls.test.ts",
  "platform/config/src/__tests__/owner-all-on.test.ts",
  "platform/files/src/__tests__/no-storage-in-transaction.test.ts",
  "platform/files/src/modules/files/__tests__/staff-photo-hash.test.ts",
  "platform/files/src/modules/files/__tests__/visit-answer-purpose.test.ts",
  "platform/settings/src/modules/settings/__tests__/retire-chatwoot.test.ts",
  "platform/settings/src/modules/settings/__tests__/retire-intercom.test.ts",
  "platform/settings/src/modules/settings/__tests__/secrets.test.ts",
  "platform/support/src/__tests__/ops-auth.test.ts",
  "platform/tenancy/src/__tests__/dpa-acceptance.test.ts",
  "platform/tenancy/src/modules/site/__tests__/site-host.test.ts",
  "platform/tenancy/src/modules/tenancy/__tests__/data-region.test.ts",
  "scripts/__tests__/test-subscriptions.test.ts",
  "sites/website/src/__tests__/migrations.test.ts",
  "sites/website/src/modules/providers/__tests__/provider-locations.test.ts",
  "venue/facilities/src/__tests__/space-money-gates.test.ts",
  "vision/video-analysis/src/__tests__/access-as-caller.test.ts",
  "vision/video-analysis/src/__tests__/no-faces.test.ts",
  "vision/video-analysis/src/modules/video_analysis/__tests__/trial-day-gate.test.ts",
];

const SOURCE = /\.(m|c)?[jt]sx?$/;
export const moduleKey = (p) => p.replace(SOURCE, "").replace(/\/index$/, "");

// ---------------------------------------------------------------------------------------------
// Primitives shared with the pre-push hook.

/** The nearest directory (relative to services/) holding an encore.service.ts, or null. */
export function serviceOfFactory(servicesDir) {
  const cache = new Map();
  return (rel) => {
    let dir = posix.dirname(rel);
    while (dir && dir !== ".") {
      if (!cache.has(dir)) cache.set(dir, existsSync(join(servicesDir, dir, "encore.service.ts")));
      if (cache.get(dir)) return dir;
      dir = posix.dirname(dir);
    }
    return null;
  };
}

/** Files under services/<dir> (relative to services/), node_modules / encore.gen / dot-dirs left out. */
function walk(servicesDir, dir, keep) {
  const abs = dir ? join(servicesDir, dir) : servicesDir;
  if (!existsSync(abs)) return [];
  return readdirSync(abs, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "node_modules" || e.name === "encore.gen" || e.name.startsWith(".")) return [];
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) return walk(servicesDir, rel, keep);
    return keep(e.name) ? [rel] : [];
  });
}

export function testsInFactory(servicesDir) {
  return (dir) => walk(servicesDir, dir, (name) => name.endsWith(".test.ts"));
}

const RELATIVE = /(?:from\s+|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g;
/** `#lib/<file>`: the services' alias of SHARED_CODE (services/tsconfig.json paths). */
const SHARED_ALIAS = /(?:from\s+|import\s*\(\s*|import\s+)["']#lib\/([^"']+)["']/g;

/**
 * A file's relative imports (static, re-exports, side-effect, dynamic) as module keys: the path
 * relative to the same root as `fileRel`, without extension or /index. A `#lib/<file>` import is
 * the shared code's file (SHARED_CODE/<file>), as development's relative `../../lib/<file>` was:
 * without it a test reaching a service only through a shared helper (lib/testing) is never selected.
 */
export function relativeImports(fileRel, source) {
  const keys = new Set();
  for (const m of source.matchAll(RELATIVE))
    keys.add(moduleKey(posix.normalize(posix.join(posix.dirname(fileRel), m[1]))));
  for (const m of source.matchAll(SHARED_ALIAS))
    keys.add(moduleKey(posix.normalize(posix.join(SHARED_CODE, m[1]))));
  return keys;
}

/**
 * The endpoints a file calls through `~encore/clients`, as "service.endpoint" ("service.*" when the
 * client is imported but no member access is found; "*" for a namespace or dynamic import of the
 * clients: every endpoint of every service).
 */
export function clientCalls(source) {
  const calls = new Set();
  for (const m of source.matchAll(
    /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']~encore\/clients["']/g,
  ))
    for (const part of (m[1] ?? "").split(",")) {
      const [service, alias] = part
        .trim()
        .replace(/^type\s+/, "")
        .split(/\s+as\s+/)
        .map((s) => s.trim());
      if (!service) continue;
      const local = alias || service;
      const members = [
        ...source.matchAll(new RegExp(`(?<![\\w.$])${local}\\s*\\??\\.\\s*(\\w+)`, "g")),
      ].map((x) => x[1]);
      if (members.length === 0) calls.add(`${service}.*`);
      for (const member of members) calls.add(`${service}.${member}`);
    }
  if (
    /import\s+\*\s+as\s+\w+\s+from\s*["']~encore\/clients["']/.test(source) ||
    /import\s*\(\s*["']~encore\/clients["']\s*\)/.test(source)
  )
    calls.add("*");
  return calls;
}

/**
 * The topics a file subscribes to (`new Subscription(topic, …)`), as the module keys that declare
 * them: the module the topic is imported from, or the file itself.
 */
export function subscriptionTopics(fileRel, source) {
  const keys = new Set();
  const from = new Map();
  for (const m of source.matchAll(
    /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["'](\.{1,2}\/[^"']+)["']/g,
  ))
    for (const part of (m[1] ?? "").split(",")) {
      const local = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
        ?.trim();
      if (local) from.set(local, m[2]);
    }
  for (const m of source.matchAll(/import\s+\*\s+as\s+(\w+)\s+from\s*["'](\.{1,2}\/[^"']+)["']/g))
    from.set(m[1], m[2]);
  for (const m of source.matchAll(/new\s+Subscription\s*(?:<[^>]*>)?\s*\(\s*([\w$]+)/g)) {
    const spec = from.get(m[1]);
    keys.add(moduleKey(spec ? posix.normalize(posix.join(posix.dirname(fileRel), spec)) : fileRel));
  }
  return keys;
}

/**
 * True when a test reads the file system along a path that climbs out of its directory (or through
 * the `servicesDir()` helper): such a test belongs in ALWAYS, READS or OWN_SERVICE_READERS. Import
 * specifiers don't count.
 */
export function readsRepo(source) {
  if (
    !/\b(readdirSync|readFileSync|statSync|existsSync|readdir|readFile|opendir|globSync|glob)\s*\(/.test(
      source,
    )
  )
    return false;
  const code = source
    .replace(/^\s*(?:import|export)\b[^;]*?\bfrom\s*["'][^"']+["'];?/gms, "")
    .replace(/^\s*import\s*["'][^"']+["'];?/gm, "")
    .replace(/\bimport\s*\(\s*["'][^"']+["']\s*\)/g, "")
    .replace(/\bvi\.(?:mock|importActual|doMock)\s*\(\s*["'][^"']+["']/g, "");
  return /["'`]\.\.(?:\/|["'`])|\bservicesDir\s*\(/.test(code);
}

/** Databases a file declares (`new SQLDatabase("x", …)`) and reaches by name (`SQLDatabase.named("x")`). */
export function databases(source) {
  const names = (re) => [...source.matchAll(re)].map((m) => m[1]);
  return {
    declared: names(/new\s+SQLDatabase\s*\(\s*["'`]([^"'`]+)["'`]/g),
    named: names(/SQLDatabase\.named\s*\(\s*["'`]([^"'`]+)["'`]/g),
  };
}

/** The Encore endpoints a file declares (`export const x = api(…)`, `api.raw(…)` …). */
export function endpointsDeclared(source) {
  return [...source.matchAll(/export\s+const\s+(\w+)\s*(?::[^=]+)?=\s*api(?:\.\w+)?\s*[(<]/g)].map(
    (m) => m[1],
  );
}

/** testsFor(rel): x.test.ts next to x.ts, and every test file that imports rel directly. */
export function testsForFactory(servicesDir, allTests) {
  let importers;
  const index = () => {
    if (importers) return importers;
    importers = new Map();
    for (const t of allTests()) {
      let src;
      try {
        src = readFileSync(join(servicesDir, t), "utf8");
      } catch {
        continue;
      }
      for (const k of relativeImports(t, src)) {
        if (!importers.has(k)) importers.set(k, new Set());
        importers.get(k).add(t);
      }
    }
    return importers;
  };
  return (rel) => {
    const out = new Set();
    const sibling = rel.replace(SOURCE, ".test.ts");
    if (sibling !== rel && existsSync(join(servicesDir, sibling))) out.add(sibling);
    if (SOURCE.test(rel)) for (const t of index().get(moduleKey(rel)) ?? []) out.add(t);
    return [...out];
  };
}

/**
 * The pre-push hook's plan: the nearest Encore test files, at most `io.max`.
 * @param {string[]} changed repo-relative paths (forward slashes)
 * @param {{ serviceOf: (servicesPath: string) => string | null,
 *           testsIn: (serviceDir: string) => string[],
 *           testsFor: (servicesPath: string) => string[],
 *           exists: (servicesPath: string) => boolean,
 *           max: number }} io paths relative to services/; testsFor = x.test.ts next to x.ts
 *           plus the test files importing it
 * @returns {{ files: string[], services: string[], shared: string[], deferred: number, reason: string | null }}
 */
export function planEncoreTests(changed, io) {
  const services = new Set();
  const targeted = new Set();
  const shared = new Set();
  for (const file of changed) {
    if (!file.startsWith("services/")) continue;
    const rel = file.slice("services/".length);
    if (isNote(rel)) continue; // notes and AGENTS.md change no test outcome
    if (rel.endsWith(".test.ts")) {
      if (io.exists(rel)) targeted.add(rel);
    } else for (const t of io.testsFor(rel)) targeted.add(t);
    const service = io.serviceOf(rel);
    if (service) services.add(service);
    else if (!rel.endsWith(".test.ts")) shared.add(rel.split("/").slice(0, 2).join("/"));
  }
  const all = new Set(targeted);
  for (const s of services) for (const t of io.testsIn(s)) all.add(t);
  const sorted = (set) => [...set].sort();
  const base = { services: sorted(services), shared: sorted(shared) };
  if (all.size <= io.max) return { ...base, files: sorted(all), deferred: 0, reason: null };
  if (targeted.size > 0 && targeted.size <= io.max)
    return {
      ...base,
      files: sorted(targeted),
      deferred: all.size - targeted.size,
      reason: `the changed services have ${all.size} test files (over ${io.max}), so only the ${targeted.size} for the changed files run here`,
    };
  return {
    ...base,
    files: [],
    deferred: all.size,
    reason: `${all.size} Encore test files touched, ${targeted.size} of them for the changed files (over ${io.max})`,
  };
}

// ---------------------------------------------------------------------------------------------
// CI: the whole reach of a change.

/**
 * Everything selectEncoreTests needs to know about the repository at the tested commit.
 * @param {string} repo repository root
 */
export function scanRepo(repo) {
  const servicesDir = join(repo, "services");
  const serviceOf = serviceOfFactory(servicesDir);
  const sources = walk(servicesDir, "", (name) => SOURCE.test(name) && !name.endsWith(".d.ts"));
  /** module key (relative to services/) → files importing it */
  const importers = new Map();
  /** "service.endpoint" / "service.*" / "*" → files calling it through ~encore/clients */
  const callers = new Map();
  /** file → the endpoints it declares */
  const endpoints = new Map();
  /** subscriber file → the module keys of the topics it subscribes to */
  const subscribers = new Map();
  /** service dir → the databases it declares; database → files reaching it by name */
  const databasesIn = new Map();
  const namedUsers = new Map();
  const add = (map, key, value) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(value);
  };
  for (const rel of sources) {
    const src = readFileSync(join(servicesDir, rel), "utf8");
    const keys = relativeImports(rel, src);
    for (const k of keys) add(importers, k, rel);
    for (const call of clientCalls(src)) add(callers, call, rel);
    const declared = endpointsDeclared(src);
    if (declared.length) endpoints.set(rel, declared);
    const topics = subscriptionTopics(rel, src);
    if (topics.size) subscribers.set(rel, topics);
    const db = databases(src);
    const dir = serviceOf(rel);
    if (dir) for (const name of db.declared) add(databasesIn, dir, name);
    for (const name of db.named) add(namedUsers, name, rel);
  }
  /** service dir → its Encore name, and back */
  const nameOfService = new Map();
  for (const rel of sources.filter((f) => f.endsWith("/encore.service.ts"))) {
    const m = /new\s+Service\s*\(\s*["'`]([^"'`]+)["'`]/.exec(
      readFileSync(join(servicesDir, rel), "utf8"),
    );
    if (m) nameOfService.set(posix.dirname(rel), m[1]);
  }
  const tests = sources.filter((f) => f.endsWith(".test.ts")).sort();
  return {
    tests,
    serviceOf,
    nameOfService,
    importers,
    callers,
    endpoints,
    subscribers,
    databasesIn,
    namedUsers,
    backendPackages: backendPackageDirs(repo),
  };
}

/** Workspace package directories the backend depends on, directly or through another package. */
export function backendPackageDirs(repo) {
  const read = (dir) => {
    try {
      return JSON.parse(readFileSync(join(repo, dir, "package.json"), "utf8"));
    } catch {
      return null;
    }
  };
  const byName = new Map();
  for (const parent of ["packages/figentra", "packages/academorix", "apps", "tests"]) {
    if (!existsSync(join(repo, parent))) continue;
    for (const e of readdirSync(join(repo, parent), { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const pkg = read(`${parent}/${e.name}`);
      if (pkg?.name) byName.set(pkg.name, { dir: `${parent}/${e.name}`, pkg });
    }
  }
  const workspaceDeps = (pkg, withDev) =>
    Object.entries({
      ...pkg.dependencies,
      ...pkg.peerDependencies,
      ...pkg.optionalDependencies,
      ...(withDev ? pkg.devDependencies : {}),
    })
      .filter(([name, range]) => byName.has(name) || String(range).startsWith("workspace:"))
      .map(([name]) => name);
  const out = new Set();
  const backend = read("services");
  const queue = backend ? workspaceDeps(backend, true) : [];
  while (queue.length) {
    const entry = byName.get(queue.pop());
    if (!entry || out.has(entry.dir)) continue;
    out.add(entry.dir);
    queue.push(...workspaceDeps(entry.pkg, false));
  }
  return [...out].sort();
}

/** Repository paths that change what every Encore test runs on: the reason, or null. */
export function foundationReason(path, backendPackages) {
  if (isNote(path)) return null;
  if (
    path === "pnpm-lock.yaml" ||
    path === "package.json" ||
    path === "pnpm-workspace.yaml" ||
    path === ".npmrc" ||
    path === "packages/academorix/typescript-config/base.json"
  )
    return `${path} (dependencies or workspace config)`;
  if (path === ".github/workflows/backend.yml" || path.startsWith(".github/actions/"))
    return `${path} (the backend CI itself)`;
  if (
    path === "packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs" ||
    path === "packages/academorix/cli/src/core/scripts/ci/changed-files.script.mjs"
  )
    return `${path} (the test selection itself)`;
  if (path.startsWith(`services/${SHARED_CODE}/`)) return `${path} (shared backend code)`;
  if (path.startsWith("services/scripts/")) return `${path} (test runner / shard packing)`;
  if (path === AUTH_HANDLER) return `${path} (the auth handler every authenticated request passes)`;
  if (path.startsWith("services/") && !path.slice("services/".length).includes("/")) {
    // Generated or descriptive files at the app root never change a test outcome.
    if (["services/endpoints.json", "services/figentra.yaml"].includes(path)) return null;
    return `${path} (the Encore app's own config)`;
  }
  const pkg = backendPackages.find((dir) => path.startsWith(`${dir}/`));
  if (pkg && !/\.(test|spec|stories)\.[jt]sx?$/.test(path) && !path.includes("/__tests__/"))
    return `${path} (workspace package the backend imports)`;
  return null;
}

/**
 * The Encore test files a change set needs in CI.
 * @param {string[]} changed repository-relative paths (forward slashes; renames as old + new)
 * @param {ReturnType<typeof scanRepo>} repo
 * @returns {{ mode: "full" | "affected" | "none", reason: string, files: string[], services: string[] }}
 *   files relative to services/ (empty when mode is "full": the whole suite)
 */
export function selectEncoreTests(changed, repo, opts = {}) {
  // A path git would have quoted (non-ASCII, control characters, quotes) or with spaces: don't guess.
  const odd = changed.filter(isOddPath);
  if (odd.length)
    return {
      mode: "full",
      reason: `full suite: ${odd.length} changed path(s) with unusual characters`,
      files: [],
      services: [],
    };
  const full = changed
    .map((p) => foundationReason(p, repo.backendPackages))
    .filter((r) => r !== null);
  if (full.length)
    return {
      mode: "full",
      reason: `full suite: ${full.slice(0, 3).join("; ")}${full.length > 3 ? ` (+${full.length - 3} more)` : ""}`,
      files: [],
      services: [],
    };

  const testSet = new Set(repo.tests);
  const maxHops = opts.maxHops ?? MAX_CALL_HOPS;
  const selected = new Set();
  const changedServices = new Set();
  /** node ("kind:id") → the fewest service calls it took to reach it */
  const hops = new Map();
  // Breadth-first by depth: buckets[h] holds the nodes h service calls from the change, and a
  // bucket is drained before the next, so every node is expanded at its smallest depth.
  const buckets = [];
  const reach = (node, h) => {
    if (h > maxHops || (hops.get(node) ?? Infinity) <= h) return;
    hops.set(node, h);
    (buckets[h] ??= []).push(node);
  };
  const nameOf = (rel) => {
    const dir = repo.serviceOf(rel);
    return dir ? (repo.nameOfService.get(dir) ?? null) : null;
  };
  /** What an affected (non-test) file affects, `h` service calls away from the change. */
  const fromFile = (rel, h) => {
    reach(`key:${moduleKey(rel)}`, h);
    const name = nameOf(rel);
    // encore.service.ts holds the service's middleware: every endpoint of the service.
    if (name && rel.endsWith("/encore.service.ts")) reach(`service:${name}`, h);
    if (name) for (const ep of repo.endpoints.get(rel) ?? []) reach(`endpoint:${name}.${ep}`, h);
    for (const k of repo.subscribers.get(rel) ?? []) reach(`topic:${k}`, h);
  };

  let backendCode = false;
  for (const path of changed) {
    if (isNote(path)) continue;
    // Files the tests read at run time, outside services/.
    for (const [t, prefixes] of Object.entries(READS))
      if (testSet.has(t) && prefixes.some((pre) => path.startsWith(pre))) selected.add(t);
    if (!path.startsWith("services/")) {
      // A relative import from services/ into the rest of the repository.
      reach(`key:${moduleKey(posix.relative("services", path))}`, 0);
      continue;
    }
    const rel = path.slice("services/".length);
    if (rel === "endpoints.json" || rel === "figentra.yaml") continue;
    backendCode = true;
    const dir = repo.serviceOf(rel);
    if (dir) changedServices.add(dir);
    if (rel.endsWith(".test.ts")) {
      if (testSet.has(rel)) selected.add(rel);
      continue;
    }
    hops.set(`file:${rel}`, 0);
    fromFile(rel, 0);
    // A migration, JSON or asset can change any endpoint of its service (a deleted file still
    // reaches its importers through their import text, above).
    const name = nameOf(rel);
    if (name && !SOURCE.test(rel)) reach(`service:${name}`, 0);
    // A migration changes its database for every file reaching it by name from another service.
    if (dir && rel.includes("/migrations/"))
      for (const db of repo.databasesIn.get(dir) ?? [])
        for (const f of repo.namedUsers.get(db) ?? []) {
          if (testSet.has(f)) selected.add(f);
          else if ((hops.get(`file:${f}`) ?? Infinity) > 0) {
            hops.set(`file:${f}`, 0);
            fromFile(f, 0);
          }
        }
  }
  for (const s of changedServices)
    for (const t of repo.tests) if (t.startsWith(`${s}/`)) selected.add(t);
  if (backendCode) for (const t of ALWAYS) if (testSet.has(t)) selected.add(t);

  const callersOf = (prefix) => {
    const out = [...(repo.callers.get("*") ?? [])];
    for (const [call, files] of repo.callers) if (call.startsWith(prefix)) out.push(...files);
    return out;
  };
  for (let h = 0; h < buckets.length; h++)
    for (let i = 0; i < (buckets[h]?.length ?? 0); i++) {
      const node = buckets[h][i];
      if (hops.get(node) !== h) continue; // reached again at a smaller depth
      expand(node, h);
    }

  function expand(node, h) {
    const at = node.indexOf(":");
    const [kind, id] = [node.slice(0, at), node.slice(at + 1)];
    let files = [];
    let next = h;
    if (kind === "key") files = [...(repo.importers.get(id) ?? [])];
    else if (kind === "topic")
      // Delivery is asynchronous: a subscriber never fails the publisher's request. Only the test
      // files that import the topic itself (the event-flow tests) observe what it does.
      files = [...(repo.importers.get(id) ?? [])].filter((f) => testSet.has(f));
    else if (kind === "service") {
      files = callersOf(`${id}.`);
      next = h + 1;
    } else if (kind === "endpoint") {
      const service = id.slice(0, id.indexOf("."));
      files = [
        ...(repo.callers.get(id) ?? []),
        ...(repo.callers.get(`${service}.*`) ?? []),
        ...(repo.callers.get("*") ?? []),
      ];
      next = h + 1;
    }
    if (next > maxHops) return;
    for (const f of files) {
      if (testSet.has(f)) selected.add(f);
      else if ((hops.get(`file:${f}`) ?? Infinity) > next) {
        hops.set(`file:${f}`, next);
        fromFile(f, next);
      }
    }
  }

  for (const t of SEPARATE) selected.delete(t);
  const services = [...changedServices].sort();
  if (selected.size === 0) {
    if (!backendCode) return { mode: "none", reason: "no backend change", files: [], services };
    return {
      mode: "affected",
      reason: `backend code changed but no test reaches it; ${SMOKE_TEST} proves the app builds`,
      files: [SMOKE_TEST],
      services,
    };
  }
  const runnable = repo.tests.filter((t) => !SEPARATE.has(t));
  if (selected.size >= runnable.length)
    return {
      mode: "full",
      reason: "full suite: the change reaches every test file",
      files: [],
      services,
    };
  return {
    mode: "affected",
    reason: `${selected.size} of ${runnable.length} test files reached from ${services.length ? services.join(", ") : "the changed files"}`,
    files: [...selected].sort(),
    services,
  };
}

/**
 * How many shards a selection takes: one per SHARD_TARGET_MS of measured duration (a file without a
 * weight counts as the median), at least 1, at most FULL_SHARDS and the number of files.
 * @param {{ mode: string, files: string[] }} selection
 * @param {Record<string, number>} weights
 */
export function shardPlan(selection, weights) {
  if (selection.mode === "none") return { shards: 0, minutes: 0 };
  const known = Object.values(weights).sort((a, b) => a - b);
  const median = known[Math.floor(known.length / 2)] ?? 1;
  if (selection.mode === "full") {
    const total = known.reduce((s, w) => s + w, 0);
    return { shards: FULL_SHARDS, minutes: Math.round(total / 6000) / 10 };
  }
  const total = selection.files.reduce((s, f) => s + (weights[f] ?? median), 0);
  const shards = Math.max(
    1,
    Math.min(FULL_SHARDS, selection.files.length, Math.ceil(total / SHARD_TARGET_MS)),
  );
  return { shards, minutes: Math.round(total / 6000) / 10 };
}

/**
 * ACA-2356 step 3 (CI speed): at most this many per-service jobs for an affected selection, the most the duration
 * planner ever makes (FULL_SHARDS). Every job pays one Encore start (setup, install, the app's build, its own Postgres
 * container: about 5 minutes, apps/academorix/docs/src/internal/runbooks/ci.md §6), so a change reaching more rows than that runs on the duration
 * shards (shardPlan) instead.
 */
export const MAX_SERVICE_JOBS = FULL_SHARDS;
/**
 * A service whose selected tests measure less than this shares one job with the other small ones ("small services"):
 * the code-base scans (ALWAYS) reach about ten services with a few seconds each on every backend change, and a job of
 * their own each would cost ten Encore starts for about a minute of tests.
 */
export const MIN_SERVICE_MS = 60_000;
export const SMALL_SERVICES = "small services";

/**
 * The service a test file (relative to services/) belongs to: the nearest folder holding an encore.service.ts
 * (academorix/people), else SHARED_CODE for the shared code, else its top folder (scripts). Read from the services tree, so a new service gets a job of its
 * own with no list to edit.
 * @param {string} file
 * @param {(rel: string) => string | null} serviceOf serviceOfFactory(<repo>/services)
 */
export function serviceGroupOf(file, serviceOf) {
  const service = serviceOf(file);
  if (service) return service;
  if (file.startsWith(`${SHARED_CODE}/`)) return SHARED_CODE;
  return file.split("/")[0];
}

/**
 * ACA-2356 step 3: an affected selection as one job per service. A service whose measured tests run past
 * SHARD_TARGET_MS is split into parts (Vitest `--shard=k/m` over that service's own files, packed by duration by
 * services/vitest.config.ts), at most FULL_SHARDS parts and one per file. Services under MIN_SERVICE_MS share the
 * SMALL_SERVICES job(s) (one service alone keeps its own name). Heaviest first: a runner takes queued jobs in order, so
 * the longest one starts first. Ties by name, so every run plans the same rows.
 * @param {string[]} files test files relative to services/
 * @param {Record<string, number>} weights measured milliseconds per file (unknown = the median)
 * @param {(rel: string) => string | null} serviceOf
 * @returns {{ service: string, files: string[], part: string, minutes: number }[]}
 */
export function servicePlan(files, weights, serviceOf) {
  const known = Object.values(weights).sort((a, b) => a - b);
  const median = known[Math.floor(known.length / 2)] ?? 1;
  const weightOf = (f) => weights[f] ?? median;
  /** @type {Map<string, string[]>} */
  const groups = new Map();
  for (const f of files) {
    const s = serviceGroupOf(f, serviceOf);
    groups.set(s, [...(groups.get(s) ?? []), f]);
  }
  const all = [...groups].map(([service, list]) => ({
    service,
    files: [...list].sort(),
    ms: list.reduce((sum, f) => sum + weightOf(f), 0),
  }));
  const small = all.filter((g) => g.ms < MIN_SERVICE_MS);
  const ordered = [
    ...all.filter((g) => g.ms >= MIN_SERVICE_MS),
    ...(small.length > 1
      ? [
          {
            service: SMALL_SERVICES,
            files: small.flatMap((g) => g.files).sort(),
            ms: small.reduce((sum, g) => sum + g.ms, 0),
          },
        ]
      : small),
  ].sort((a, b) => b.ms - a.ms || (a.service < b.service ? -1 : a.service > b.service ? 1 : 0));
  return ordered.flatMap(({ service, files: list, ms }) => {
    const parts = Math.max(1, Math.min(FULL_SHARDS, list.length, Math.ceil(ms / SHARD_TARGET_MS)));
    return Array.from({ length: parts }, (_, i) => ({
      service,
      files: list,
      part: `${i + 1}/${parts}`,
      minutes: Math.round(ms / parts / 6000) / 10,
    }));
  });
}

/**
 * backend.yml's `test` matrix for per-service rows: every row on `selfRunner` (vars.CI_TEST_RUNNER, our machines; no
 * row goes to a GitHub-hosted runner unless no runner variable is set at all, as backend.yml's own fallback). Each row
 * carries its own file list (`files`, read as ENCORE_TEST_FILES), its Vitest shard within the service (`part`, read as
 * VITEST_SHARD) and the `label` shown in the job name.
 * With `selfHostedOnly` (CI trim t5) an empty `selfRunner` stays empty instead of falling back to HOSTED_RUNNER.
 * @param {{ service: string, files: string[], part: string }[]} rows
 * @param {string} selfRunner
 * @param {{ selfHostedOnly?: boolean }} [options]
 */
export function serviceMatrix(rows, selfRunner, { selfHostedOnly = false } = {}) {
  const self = String(selfRunner ?? "").trim() || (selfHostedOnly ? "" : HOSTED_RUNNER);
  return {
    include: rows.map((r, i) => ({
      shard: i + 1,
      runner: self,
      service: r.service,
      label: r.part === "1/1" ? r.service : `${r.service} ${r.part}`,
      part: r.part,
      files: r.files.join(" "),
    })),
  };
}

/**
 * The plan backend.yml's `test` job runs: an affected selection one job per service (servicePlan) while that is at
 * most MAX_SERVICE_JOBS jobs, else (and for the full suite) the duration shards (shardPlan, shardMatrix).
 * @param {{ mode: string, files: string[] }} selection
 * @param {Record<string, number>} weights
 * @param {(rel: string) => string | null} serviceOf
 * @param {string} selfRunner
 * @param {{ selfHostedOnly?: boolean }} [options] CI trim t5: every row on `selfRunner`, never HOSTED_RUNNER
 */
export function testMatrix(selection, weights, serviceOf, selfRunner, options = {}) {
  const plan = shardPlan(selection, weights);
  if (selection.mode === "affected") {
    const rows = servicePlan(selection.files, weights, serviceOf);
    if (rows.length > 0 && rows.length <= MAX_SERVICE_JOBS)
      return {
        ...plan,
        split: "service",
        shards: rows.length,
        matrix: serviceMatrix(rows, selfRunner, options),
      };
  }
  return { ...plan, split: "duration", matrix: shardMatrix(plan.shards, selfRunner, options) };
}

// ---------------------------------------------------------------------------------------------
// CLI

async function main() {
  // Loaded here, not at the top: the pre-push hook imports this module for planEncoreTests only, and
  // importing a .ts file needs Node 22.18+ (type stripping without a flag). CI runs Node 24.
  const { loadWeights } = await import("../../../../../../../services/scripts/test-shards.ts");
  const argv = process.argv.slice(2);
  const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const repo =
    opt("--repo") ?? join(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const forced = opt("--full");
  let changed = [];
  const from = opt("--changed-from");
  if (from !== undefined)
    // One path per line (a list a person wrote, the simulation), or NUL-separated (`git diff -z`).
    changed = readFileSync(from === "-" ? 0 : from, "utf8")
      .split(/\0|\n/)
      .filter(Boolean);
  else if (!forced) {
    const head = opt("--head") ?? "HEAD";
    changed = changedFiles(repo, opt("--base") ?? `${head}^1`, head);
  }
  // A gate (a pull request into main): the full suite for anything but notes. Tests read data far
  // beyond what the selection can see (catalogs, locales, docs), so a gate never narrows.
  const gate = opt("--full-unless-notes");
  const notesOnly = changed.every((p) => isNote(p) && !isOddPath(p));
  const selection = forced
    ? { mode: "full", reason: `full suite: ${forced}`, files: [], services: [] }
    : gate && notesOnly
      ? { mode: "none", reason: "notes only", files: [], services: [] }
      : gate
        ? { mode: "full", reason: `full suite: ${gate}`, files: [], services: [] }
        : selectEncoreTests(changed, scanRepo(repo));
  // ENCORE_SELF_RUNNER: backend.yml passes vars.CI_TEST_RUNNER || vars.CI_RUNNER; ENCORE_SELF_HOSTED_ONLY=true
  // (CI trim t5) keeps every shard on it.
  const { matrix, ...plan } = testMatrix(
    selection,
    loadWeights(join(repo, "services/scripts/test-weights.json")),
    serviceOfFactory(join(repo, "services")),
    process.env.ENCORE_SELF_RUNNER,
    { selfHostedOnly: process.env.ENCORE_SELF_HOSTED_ONLY === "true" },
  );
  const result = { ...selection, changed: changed.length, ...plan, jobs: matrix.include };
  console.log(JSON.stringify(result, null, 2));
  if (argv.includes("--github-output"))
    writeGithubOutputs({
      mode: selection.mode,
      reason: selection.reason,
      files: selection.files.join(" "),
      shards: plan.shards,
      matrix: JSON.stringify(matrix),
    });
  if (argv.includes("--github-output") && process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      `### Encore tests: ${selection.mode === "affected" ? `${selection.files.length} affected files` : selection.mode}`,
      "",
      `${selection.reason}. ${plan.split === "service" ? `${plan.shards} job(s), one per service` : `${plan.shards} shard(s)`}, about ${plan.minutes} min of tests; ${changed.length} changed files.`,
    ];
    if (plan.split === "service")
      lines.push(
        "",
        ...matrix.include.map((r) => `- ${r.label}: ${r.files.split(" ").length} file(s)`),
      );
    if (selection.files.length)
      lines.push(
        "",
        "<details><summary>Test files</summary>",
        "",
        ...selection.files.map((f) => `- services/${f}`),
        "",
        "</details>",
      );
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
