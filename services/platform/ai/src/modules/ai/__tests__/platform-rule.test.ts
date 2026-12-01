import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { capabilitySwitchedOff, ID_PREFIX } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  ACADEMY_DATA_CAPABILITIES,
  ATHLETE_ID_KINDS,
  ATHLETE_RECORD_ID,
  PLATFORM_ATHLETE_DATA_REFUSED,
  PLATFORM_BUCKETS,
  PLATFORM_CAPABILITIES,
  PLATFORM_NO_ATHLETE_DATA,
  PLATFORM_PEOPLE_TEXT,
  platformAthleteDataRefusal,
  platformDataClass,
  platformProviderFor,
  platformRedacted,
  platformRefusal,
} from "../functions/platform-rule.function";

/*
 * Platform AI calls (phase 4): closed buckets and capabilities, bounded input, no tools; and
 * (ACA-2892 fix round) never the athlete-data class, since they run on the Claude API only.
 */

const ok = {
  bucket: "public",
  capability: "public.help",
  system: "Rules",
  prompt: "How much is Pro?",
};

describe("platformRefusal", () => {
  it("serves only a known bucket with one of its own capabilities", () => {
    expect(platformRefusal(ok)).toBeNull();
    expect(platformRefusal({ ...ok, bucket: "academy" })).toBe("unknown bucket");
    expect(platformRefusal({ ...ok, capability: "operator.ticket-triage" })).toMatch(/capability/);
    expect(platformRefusal({ ...ok, bucket: "operator", capability: "public.help" })).toMatch(
      /capability/,
    );
    expect(PLATFORM_CAPABILITIES.operator).toContain("operator.ticket-triage");
  });

  it("meters the Help Centre Assistant as its own public capability, off with the help chat's switch", () => {
    expect(PLATFORM_CAPABILITIES.public).toEqual(["public.help", "public.help.docs"]);
    expect(platformRefusal({ ...ok, capability: "public.help.docs" })).toBeNull();
    expect(platformRefusal({ ...ok, bucket: "operator", capability: "public.help.docs" })).toMatch(
      /capability/,
    );
    // An operator's `ai.capabilities.off` entry for the help chat switches the Assistant off too.
    expect(capabilitySwitchedOff(["public.help"], "public.help.docs")).toBe(true);
    expect(capabilitySwitchedOff(["public.help.docs"], "public.help")).toBe(false);
  });

  it("refuses an empty or oversized prompt", () => {
    expect(platformRefusal({ ...ok, prompt: " " })).toMatch(/prompt/);
    expect(platformRefusal({ ...ok, prompt: "x".repeat(8_001) })).toMatch(/prompt/);
  });

  // ACA-2747 D3: a call carrying one academy's data names it, so the engine can check its region.
  it("makes a call about one academy's data name that academy", () => {
    const triage = { ...ok, bucket: "operator", capability: "operator.ticket-triage" };
    const health = { ...ok, bucket: "operator", capability: "operator.academy-health" };
    expect(platformRefusal(triage)).toMatch(/names the academy/);
    expect(platformRefusal(health)).toMatch(/names the academy/);
    expect(platformRefusal({ ...triage, tenantId: null })).toMatch(/names the academy/);
    expect(platformRefusal({ ...triage, tenantId: "ten_a1" })).toBeNull();
    expect(platformRefusal({ ...health, tenantId: "ten_a1" })).toBeNull();
    expect([...ACADEMY_DATA_CAPABILITIES].sort()).toEqual([
      "operator.academy-health",
      "operator.ticket-triage",
    ]);
  });

  it("lets the operator's assistant name an academy or none", () => {
    const assistant = { ...ok, bucket: "operator", capability: "operator.assistant" };
    expect(platformRefusal(assistant)).toBeNull();
    expect(platformRefusal({ ...assistant, tenantId: "ten_a1" })).toBeNull();
  });

  it("refuses a malformed academy id and an academy on the public chat", () => {
    const triage = { ...ok, bucket: "operator", capability: "operator.ticket-triage" };
    expect(platformRefusal({ ...triage, tenantId: "" })).toMatch(/academy id/);
    expect(platformRefusal({ ...triage, tenantId: 7 })).toMatch(/academy id/);
    expect(platformRefusal({ ...triage, tenantId: "t".repeat(65) })).toMatch(/academy id/);
    expect(platformRefusal({ ...ok, tenantId: "ten_a1" })).toMatch(/no academy/);
  });
});

const SERVICES = fileURLToPath(new URL("../../../../../..", import.meta.url)).replace(/\/$/, "");

/** Every .ts source under services (no tests, no generated or dependency folders). */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "generated" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts"))
      out.push(p);
  }
  return out;
}

describe("a platform call never carries athlete data (ACA-2892 fix round)", () => {
  const id = (kind: keyof typeof ID_PREFIX) =>
    `${ID_PREFIX[kind]}_${"0".repeat(10)}abcdefghjkmnpqrs`;

  it("every platform capability is declared free of athlete data, with its reason", () => {
    const all = PLATFORM_BUCKETS.flatMap((b) => PLATFORM_CAPABILITIES[b]).sort();
    expect(Object.keys(PLATFORM_NO_ATHLETE_DATA).sort()).toEqual(all);
    for (const c of all) {
      expect(platformDataClass(c)).toBe("none");
      expect(PLATFORM_NO_ATHLETE_DATA[c]!.length).toBeGreaterThan(20);
    }
  });

  it("anything else is athlete data (fails closed)", () => {
    for (const c of [
      "coach.brief",
      "assistant.chat",
      "",
      null,
      undefined,
      7,
      "toString",
      "__proto__",
    ])
      expect(platformDataClass(c), String(c)).toBe("athlete");
    expect(platformAthleteDataRefusal({ ...ok, capability: "coach.brief" })).toBe(
      PLATFORM_ATHLETE_DATA_REFUSED,
    );
  });

  it("refuses a system or prompt holding an athlete or person record id", () => {
    expect(platformAthleteDataRefusal(ok)).toBeNull();
    // The kinds that must never be dropped from the list.
    expect(ATHLETE_ID_KINDS).toEqual(
      expect.arrayContaining(["athlete", "person", "injury", "incident", "safeguardingCase"]),
    );
    for (const kind of ATHLETE_ID_KINDS) {
      expect(ATHLETE_RECORD_ID.test(id(kind)), kind).toBe(true);
      expect(platformAthleteDataRefusal({ ...ok, prompt: `About ${id(kind)}?` }), kind).toBe(
        PLATFORM_ATHLETE_DATA_REFUSED,
      );
      expect(platformAthleteDataRefusal({ ...ok, system: `Rules ${id(kind).toUpperCase()}` })).toBe(
        PLATFORM_ATHLETE_DATA_REFUSED,
      );
    }
    // Other ids (a tenant, a ticket) and look-alikes are not athlete data.
    expect(platformAthleteDataRefusal({ ...ok, prompt: `Academy ${id("tenant")}` })).toBeNull();
    expect(
      platformAthleteDataRefusal({ ...ok, prompt: "path_to_something and bath_time" }),
    ).toBeNull();
  });

  it("ai.generatePlatform asserts it before any spend, rate limit or provider call", () => {
    const text = readFileSync(
      join(SERVICES, "platform/ai/src/modules/ai/actions/platform-generate.action.ts"),
      "utf8",
    );
    const at = text.indexOf("platformAthleteDataRefusal(req)");
    expect(at).toBeGreaterThan(0);
    expect(text.slice(at, at + 200)).toContain(
      'throw coded.failedPrecondition("ai_platform_athlete_data"',
    );
    for (const later of ["assertMonthlyBudget()", "await hit(", "engineFor("])
      expect(text.indexOf(later), later).toBeGreaterThan(at);
  });

  it("every ai.generatePlatform call site names a declared capability (a new one fails here)", () => {
    const calls: string[] = [];
    for (const file of sources(SERVICES)) {
      const text = readFileSync(file, "utf8");
      if (!text.includes("generatePlatform(")) continue;
      for (const m of text.matchAll(/generatePlatform\(\s*\{([\s\S]*?)\}/g)) {
        const cap = /capability:\s*([^,\n]+)/.exec(m[1]!)?.[1]?.trim() ?? "";
        calls.push(`${file.slice(SERVICES.length + 1)} ${cap}`);
      }
    }
    // Each call names its capability as a literal on the list, or the public help chat's or the
    // Help Centre Assistant's constant, whose value is read from its source.
    const rule = readFileSync(
      join(
        SERVICES,
        "academorix/assistant/src/modules/help/functions/public-help-rule.function.ts",
      ),
      "utf8",
    );
    const docsRule = readFileSync(
      join(SERVICES, "academorix/assistant/src/modules/ai_consent/functions/docs-help-rule.ts"),
      "utf8",
    );
    const constants: Record<string, string> = {
      PUBLIC_HELP_CAPABILITY: /PUBLIC_HELP_CAPABILITY = "([^"]+)"/.exec(rule)?.[1] ?? "",
      DOCS_HELP_CAPABILITY: /DOCS_HELP_CAPABILITY = "([^"]+)"/.exec(docsRule)?.[1] ?? "",
    };
    const undeclared = calls.filter((c) => {
      const cap = c.split(" ")[1]!;
      const value = /^"([^"]+)"$/.exec(cap)?.[1] ?? constants[cap] ?? "";
      return !Object.hasOwn(PLATFORM_NO_ATHLETE_DATA, value);
    });
    expect(calls.length).toBeGreaterThanOrEqual(4);
    expect(undeclared).toEqual([]);
  });
});

describe("support text goes to Bedrock, or to the Claude API only redacted (ACA-2896, HIGH)", () => {
  it("support text runs on Bedrock while Bedrock is allowed, redacted or not", () => {
    for (const capability of PLATFORM_PEOPLE_TEXT)
      for (const redacted of [true, false])
        expect(platformProviderFor({ capability, bedrockAllowed: true, redacted })).toBe("bedrock");
  });

  it("Bedrock off: the Claude API only when redacted, else refused (never a plain name)", () => {
    for (const capability of PLATFORM_PEOPLE_TEXT) {
      expect(platformProviderFor({ capability, bedrockAllowed: false, redacted: true })).toBe(
        "anthropic",
      );
      expect(
        platformProviderFor({ capability, bedrockAllowed: false, redacted: false }),
      ).toBeNull();
    }
  });

  it("the other platform capabilities keep the Claude API", () => {
    for (const capability of ["operator.academy-health", "public.help"])
      for (const bedrockAllowed of [true, false])
        expect(platformProviderFor({ capability, bedrockAllowed, redacted: false })).toBe(
          "anthropic",
        );
    expect(PLATFORM_PEOPLE_TEXT).toEqual(["operator.ticket-triage", "operator.assistant"]);
  });

  it("a call that says it was redacted but still holds an e-mail, phone or person id is not", () => {
    const claim = { redacted: true, system: "Rules", prompt: "[name 1] can't log in, [phone 1]" };
    expect(platformRedacted(claim)).toBe(true);
    expect(platformRedacted({ ...claim, redacted: undefined })).toBe(false);
    expect(platformRedacted({ ...claim, redacted: "true" })).toBe(false);
    for (const leak of ["mail a@b.co", "call +971 50 123 4567", "see usr_01jd3k9x7q"])
      expect(platformRedacted({ ...claim, prompt: leak }), leak).toBe(false);
    expect(platformRedacted({ ...claim, system: "Reply to ops@example.com" })).toBe(false);
  });

  it("ai.generatePlatform decides the route before any spend, rate limit or provider call", () => {
    const text = readFileSync(
      join(SERVICES, "platform/ai/src/modules/ai/actions/platform-generate.action.ts"),
      "utf8",
    );
    const at = text.indexOf('"ai_platform_people_text_needs_bedrock"');
    expect(at).toBeGreaterThan(text.indexOf("platformProviderFor("));
    expect(text.indexOf("platformRedacted(req)")).toBeGreaterThan(0);
    for (const later of ["assertMonthlyBudget()", "await hit(", "engineFor("])
      expect(text.indexOf(later), later).toBeGreaterThan(at);
  });
});
