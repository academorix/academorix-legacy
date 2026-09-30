#!/usr/bin/env node
// UserPromptSubmit: one-line reminders keyed on what the prompt is about. Cheap, never blocks.
import { readStdin, context } from "./_io.mjs";

const input = await readStdin();
const p = String(input.user_input ?? input.prompt ?? "").toLowerCase();
const hints = [];
const has = (...ws) => ws.some((w) => p.includes(w));

if (has("endpoint", "route", " api", "handler"))
  hints.push(
    "HTTP: `api()` with typed request/response interfaces; `auth: true` by default; cursor pagination on lists; APIError for failures; Idempotency-Key on writes (.claude/rules/http-conventions.md).",
  );
if (has("table", "migration", "schema", "column", "drizzle"))
  hints.push(
    "Data: one SQLDatabase per service in db.ts; Drizzle schema + `drizzle-kit generate`; tenant-owned tables via scopedTable() → tenant_id, scope_id, scope_path, RLS with FORCE; UUIDv7 ids, prefixed public ids from packages/os/contracts.",
  );
if (has("tenant", "multi-tenant", "academy", "scope", "branch", "organization"))
  hints.push(
    "Tenancy: withTenant()/withScope() on every query; tenant from AuthData only, never from input; scopes are a dynamic tree (scope_path ltree) — a Branch/Team row's PK IS its scope_id (.claude/rules/tenancy.md).",
  );
if (
  has(
    "service",
    "microservice",
    "worker",
    "gateway",
    "graphql",
    "nestjs",
    "nest.js",
    "lambda",
    "cloudflare worker",
  )
)
  hints.push(
    "Topology: 18 platform + 2 product services, one Encore app; no Nest, no Worker gateway, no GraphQL, no second app (.claude/rules/not-built-yet.md). Route to architecture-guardian.",
  );
if (has("secret", "api key", "token", "credential", ".env"))
  hints.push(
    'Secrets: app secrets = `secret("NAME")` + a human runs `encore secret set`; .env is for developer MCP tokens only and is never read or written by an agent (.claude/rules/secrets.md).',
  );
if (has("payment", "stripe", "wallet", "invoice", "ledger", "refund"))
  hints.push(
    "Money: platform/payments owns the rail and a double-entry ledger (integer minor units, immutable entries, idempotency key per entry); academorix/revenue owns invoices. Never UPDATE a balance.",
  );
if (has("react", "screen", "page", "component", "mobile", "expo", "heroui"))
  hints.push(
    "Frontend: consume the generated Encore client (packages/os/api-client); HeroUI v3 (web) / HeroUI Native + Uniwind (mobile); share types/state/i18n, never components; check MCP heroui-pro / heroui-native-pro before guessing component APIs.",
  );
if (has("event", "pubsub", "pub/sub", "topic", "queue", "job", "cron"))
  hints.push(
    "Async: encore.dev/pubsub Topic/Subscription with typed, versioned payloads; subscribers idempotent; scheduled work = CronJob; audit = compliance subscriber.",
  );
if (has("where should", "which service", "placement", "platform or product", "boundary"))
  hints.push(
    "Placement test: would a second Figentra product with no athletes/matches/coaches still need it? Yes → platform/. Needs renaming to make sense elsewhere → academorix/. platform never imports academorix.",
  );
if (has("adr", "decision", "architecture"))
  hints.push(
    "Decisions are recorded as ADRs in docs/adr (skill documentation-and-adrs); the current authority is the v3 architecture plan.",
  );
if (has("release", "version", "changelog", "tag"))
  hints.push(
    "Release: `pnpm changeset` in the MR; CI opens the version MR and tags `<package>@x.y.z`; never hand-edit CHANGELOG.md or create release tags locally.",
  );

if (hints.length) context("UserPromptSubmit", "[FIGENTRA HINTS]\n- " + hints.join("\n- "));
process.exit(0);
