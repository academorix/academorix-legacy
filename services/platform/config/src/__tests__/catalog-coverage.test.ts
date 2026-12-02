import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { CAPABILITY_FLAGS, FLAG_CATALOGUE } from "@academorix/api";
import { describe, expect, it } from "vitest";

/*
 * Flag catalogue coverage (spec 042, requirement 8.4).
 *
 * This test fails when:
 * 1. Code reads a feature flag that the catalogue does not declare.
 * 2. A catalogue flag lacks a default for development, staging or production.
 * 3. A capability flag is declared but never read (unless reserved).
 *
 * Reads (client-side): `useFlag("<key>")` in apps/academorix/console/src, apps/academorix/mobile,
 *   packages/academorix/api/src/core/react.
 * Reads (server-side): `flags.values["<key>"]` in services/, consumed by
 *   `enabledModules(allowed, flags.values)` in compose.ts; an owning service's
 *   `config.capabilityFlag({ key: "<key>" })`, the assistant's `flagOn(caller, "<key>")`, and a
 *   named key constant (`const …_FLAG = "<key>"`) passed to one of those. A computed key is
 *   listed in RESERVED with where it is read.
 * Module flags (`MODULE_KEYS`) are consumed generically by the module gate
 *   (`enabledModules`) and are exempt from the unused check.
 */

const ROOT = join(__dirname, "../../../../..");
const SERVICES = join(ROOT, "services");
const APPS = join(ROOT, "apps", "academorix");
const PACKAGES = join(ROOT, "packages");

const USE_FLAG_LITERAL = /useFlag\("([a-zA-Z0-9_.]+)"/g;
const VALUES_LITERAL = /\.values\["([a-zA-Z0-9_.]+)"\]/g;
/**
 * An owning service's server-side check: `config.capabilityFlag({ key: "<key>" })`, or a platform-wide flag's
 * `config.platformCapabilityFlag({ key: "<key>" })` (no member behind it: a public route, a cron, a guard).
 */
const CAPABILITY_CALL = /[cC]apabilityFlag\(\{ key: "([a-zA-Z0-9_.]+)"/g;
/** A string capability read: `config.capabilityText({ key: "<key>" })` (e.g. an AI model id). */
const CAPABILITY_TEXT_CALL = /capabilityText\(\{ key: "([a-zA-Z0-9_.]+)"/g;
/** A number capability read: `config.capabilityNumber({ key: "<key>" })`. */
const CAPABILITY_NUMBER_CALL = /capabilityNumber\(\{ key: "([a-zA-Z0-9_.]+)"/g;
/** A batch read: `config.capabilityFlags({ keys: ["<key>", …] })` (literal keys only). */
const CAPABILITY_BATCH_CALL = /capabilityFlags\(\s*\{\s*keys:\s*\[([^\]]*)\]/g;
const QUOTED = /"([a-zA-Z0-9_.]+)"/g;
/** The assistant's server-side helper over `capabilityFlag`: `flagOn(caller, "<key>")`. */
const FLAG_ON_CALL = /flagOn\(\w+, "([a-zA-Z0-9_.]+)"\)/g;
/** A named key an owning service reads through a call: `const BRAND_IMPORT_FLAG = "<key>"`. */
const FLAG_CONSTANT = /const [A-Z0-9_]+_FLAG = "([a-zA-Z0-9_.]+)"/g;

/** Every key a source reads through one of the server-side calls above. */
function serverReads(src: string): string[] {
  const keys: string[] = [];
  for (const m of src.matchAll(CAPABILITY_CALL)) keys.push(m[1]!);
  for (const m of src.matchAll(CAPABILITY_TEXT_CALL)) keys.push(m[1]!);
  for (const m of src.matchAll(CAPABILITY_NUMBER_CALL)) keys.push(m[1]!);
  for (const m of src.matchAll(CAPABILITY_BATCH_CALL))
    for (const q of m[1]!.matchAll(QUOTED)) keys.push(q[1]!);
  for (const m of src.matchAll(FLAG_ON_CALL)) keys.push(m[1]!);
  for (const m of src.matchAll(FLAG_CONSTANT)) keys.push(m[1]!);
  return keys;
}

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "encore.gen" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if ((name.endsWith(".ts") || name.endsWith(".tsx")) && !name.endsWith(".test.ts"))
      out.push(p);
  }
  return out;
}

function flagReads(src: string): string[] {
  const keys = new Set<string>();
  for (const m of src.matchAll(USE_FLAG_LITERAL)) keys.add(m[1]!);
  for (const m of src.matchAll(VALUES_LITERAL)) keys.add(m[1]!);
  for (const k of serverReads(src)) keys.add(k);
  return [...keys];
}

/**
 * `*_FLAG` constants that name something other than a config flag, so the server-read scan skips
 * them: tenancy's per-academy marks in `tenants.flags` (platform/tenancy/src/database/seeders/dev-seed.seeder.ts).
 */
const NOT_CONFIG_FLAGS: Record<string, string> = {
  demoWorld: "tenancy dev-seed.ts DEMO_WORLD_FLAG: a mark in the academy's tenants.flags",
  demoSeeded: "tenancy dev-seed.ts DEMO_SEEDED_FLAG: a mark in the academy's tenants.flags",
};

function undeclared(src: string, known: Set<string>): string[] {
  const missing: string[] = [];
  for (const m of src.matchAll(USE_FLAG_LITERAL)) if (!known.has(m[1]!)) missing.push(m[1]!);
  for (const m of src.matchAll(VALUES_LITERAL)) if (!known.has(m[1]!)) missing.push(m[1]!);
  for (const k of serverReads(src)) if (!known.has(k) && !(k in NOT_CONFIG_FLAGS)) missing.push(k);
  return [...new Set(missing)];
}

/*
 * Capability flags that are not read anywhere in the scanned sources.
 * Module flags are exempt: enabledModules consumes them generically.
 * Reserve a flag when intentionally unread (e.g., a future capability).
 */
const RESERVED: Record<string, string> = {
  "apps.payments.live":
    "Apps store pilot switch (ACA-2603): read by apps/academorix/landing lib/apps-store/store-status.ts through the catalogue defaults (a computed key).",
  "apps.adsConnector.live":
    "Apps store pilot switch (ACA-2603): read by apps/academorix/landing lib/apps-store/store-status.ts through the catalogue defaults (a computed key).",
  "apps.liveStreaming.live":
    "Apps store pilot switch (ACA-2603): read by apps/academorix/landing lib/apps-store/store-status.ts through the catalogue defaults (a computed key).",
  "apps.payrollWps.live":
    "Apps store pilot switch (ACA-2603): read by apps/academorix/landing lib/apps-store/store-status.ts through the catalogue defaults (a computed key).",
  "apps.brandedStoreApp.live":
    "Apps store pilot switch (ACA-2603): read by apps/academorix/landing lib/apps-store/store-status.ts through the catalogue defaults (a computed key).",
  // services/platform/ai/src/modules/ai/actions/api.action.ts modelIdFor picks the key per provider (a computed key the scan can't see).
  "ai.anthropic.model":
    "Read per call by services/platform/ai/src/modules/ai/actions/api.action.ts modelIdFor (computed key).",
  "ai.anthropic.smallModel":
    "Read per call through services/platform/ai/src/modules/ai/functions/routing.function.ts smallModelFlag (computed key).",
  "ai.workflows.coachBrief":
    "Read by services/academorix/assistant/src/modules/workflows/actions/api.action.ts flagOn via WORKFLOW_FLAG (computed key).",
  "ai.workflows.familyWeekly":
    "Read by services/academorix/assistant/src/modules/workflows/actions/api.action.ts flagOn via WORKFLOW_FLAG (computed key).",
  earlyAccess:
    "Platform switch (spec 042): support turns it on without a code change for pilot academies; no screen reads it directly at 2026-10-13.",
  "ai.personas.coach":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by the coach persona additions when it lands.",
  "ai.personas.family":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by the family persona additions when it lands.",
  "ai.personas.athlete":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by the adult athlete persona additions when it lands.",
  "ai.personas.owner":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by the owner persona additions when it lands.",
  "ai.personas.finance":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by the finance persona additions when it lands.",
  "ai.personas.frontdesk":
    "Read by services/academorix/assistant/src/modules/chat/services/chat-agent.service.ts personaFlags via PERSONA_FLAG (computed key; ACA-2722 role tool set).",
  "ai.workflows.termReports":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by the term reports workflow when it lands.",
  "ai.operator.assist":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by operator assist when it lands.",
  "ai.publicHelp":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by the public help chat when it lands.",
  "match.live":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by Match Day M1 (live scoreboard) when it lands.",
  "match.goalPush":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by Match Day M1 (goal push) when it lands.",
  "match.realtimeProfiles":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by Match Day M1 (profiles) when it lands.",
  "match.fairMinutes":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by Match Day M2 (fair minutes) when it lands.",
  "ai.match.halfTime":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by Match Day M2 (half-time points) when it lands.",
  "ai.match.reports":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by Match Day M2 (reports) when it lands.",
  "ai.stories.captions":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by the auto stories captions slice when it lands.",
  "video.analysis.runner":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by the video analysis slice (fake runner) when it lands.",
  // Read through a helper or a constant, so the literal-key scan can't see the read:
  "ai.agent.writeTools":
    'Read by academorix/assistant/src/modules/chat/services/chat-agent.service.ts through its flagOn(a, "ai.agent.writeTools") helper.',
  "ai.helpDocs":
    "Read by academorix/assistant/src/modules/chat/services/chat-agent.service.ts as flagOn(a, HELP_FLAG); HELP_FLAG is in academorix/assistant/src/modules/help/functions/help.function.ts.",
  "ai.video.summaries":
    "Registered 2026-11-12 (AI slice s1-foundations, plan ai-full-scope); read by the video summaries slice when it lands.",
  "facilities.hireIncome":
    "Registered 2026-11-17 (venue income, wave 6, flag off everywhere); read by services/venue/facilities/src/modules/hire/functions/hire-shared.function.ts requireHireOn through config.capabilityFlag when the hire terms step (venue-build 10) lands.",
  // Desk hardware's Ops switches (ACA-2792): read by the desktop app's Electron main from GET /me/config
  // `flags.values` (apps/desktop/src/peripherals, PERIPHERAL_SWITCHES), a folder this scan does not read.
  "peripherals.barcodeScanner":
    "Read by apps/desktop/src/peripherals (academySwitchesOf, PERIPHERAL_SWITCHES) from GET /me/config flags.values.",
  "peripherals.receiptPrinter":
    "Read by apps/desktop/src/peripherals (academySwitchesOf, PERIPHERAL_SWITCHES) from GET /me/config flags.values.",
  "peripherals.cashDrawer":
    "Read by apps/desktop/src/peripherals (academySwitchesOf, PERIPHERAL_SWITCHES) from GET /me/config flags.values.",
  "peripherals.labelPrinter":
    "Read by apps/desktop/src/peripherals (academySwitchesOf, PERIPHERAL_SWITCHES) from GET /me/config flags.values.",
  // ADR 0084 (ACA-2961): each HIGH wave's switch is read as `contributions.<product>` by
  // services/platform/config/src/modules/bootstrap/services/contributions.service.ts (waveFlagOf, a computed key).
  "contributions.platform":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
  "contributions.id":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
  "contributions.academorix":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
  "contributions.pay":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
  "contributions.care":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
  "contributions.vision":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
  "contributions.studio":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
  "contributions.competitions":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
  "contributions.desk":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
  "contributions.showcase":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
  "contributions.community":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
  "contributions.workforce":
    "Read by config's visibleContributions through waveFlagOf(product) (ADR 0084 section 11, a computed key).",
};

describe("flag catalogue coverage", () => {
  const known = new Set(Object.keys(FLAG_CATALOGUE));

  it("every literal read key is a key of FLAG_CATALOGUE", () => {
    const missing = new Set<string>();
    const dirs = [
      join(APPS, "console/src"),
      join(APPS, "mobile"),
      join(PACKAGES, "academorix/api/src"),
      join(SERVICES),
    ];
    for (const dir of dirs) {
      for (const file of sources(dir)) {
        const src = readFileSync(file, "utf8");
        for (const key of undeclared(src, known)) missing.add(key);
      }
    }
    expect([...missing].sort()).toEqual([]);
  });

  it("every FLAG_CATALOGUE entry has a default for each environment and a type", () => {
    for (const key of Object.keys(FLAG_CATALOGUE)) {
      const def = FLAG_CATALOGUE[key as keyof typeof FLAG_CATALOGUE]!;
      expect(def.type).toBeDefined();
      expect(def.default).toHaveProperty("development");
      expect(def.default).toHaveProperty("staging");
      expect(def.default).toHaveProperty("production");
    }
  });

  it("every capability flag is read or reserved", () => {
    const capKeys = new Set(Object.keys(CAPABILITY_FLAGS));
    const readKeys = new Set<string>();

    const dirs = [
      join(APPS, "console/src"),
      join(APPS, "mobile"),
      join(PACKAGES, "academorix/api/src/core/react"),
      join(SERVICES),
    ];
    for (const dir of dirs) {
      for (const file of sources(dir)) {
        const src = readFileSync(file, "utf8");
        for (const key of flagReads(src)) readKeys.add(key);
      }
    }

    const unread: string[] = [];
    for (const key of capKeys) {
      if (!readKeys.has(key) && !(key in RESERVED)) unread.push(key);
    }

    // Module flags are consumed generically by enabledModules; exempt.
    expect([...unread].sort()).toEqual([]);
  });

  it("undeclared helper catches unknown keys", () => {
    const src = 'useFlag("nopeNotAFlag")';
    const result = undeclared(src, known);
    expect(result).toContain("nopeNotAFlag");
    expect(undeclared('useFlag("studio")', known)).toEqual([]);
  });
});
