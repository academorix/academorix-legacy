import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { DATA_REGION_REGISTRY, ERROR_CODES, type DataRegion } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { LEGAL_AI_ROUTES } from "../functions/bedrock-route-gate.function";
import {
  AI_RESIDENCY_CODE,
  aiResidencyVerdict,
  engineResidency,
  RESIDENCY_CODE,
  RESIDENCY_MESSAGE,
  RESIDENCY_REFUSALS,
  type AiInferenceProvider,
  type ResidencyVerdict,
} from "../functions/residency-rule";

/*
 * ACA-2747 D3 (CTO ruling, 29 Nov): the engine asks the ONE residency rule on every model call it
 * makes for an academy. `engineResidency` is that question (own inference, the route picked, the
 * engine's codes); the wiring test pins where api.ts, step.ts and platform-generate.ts ask it, so
 * no product caller of `ai.generate` / `ai.stream` / `ai.step` / `ai.generatePlatform` gets past
 * without it. The rule itself is tested in full in insights/assistant/residency.test.ts.
 */

const here = dirname(fileURLToPath(import.meta.url));
const source = (file: string) => readFileSync(resolve(here, file), "utf8");

const uae = DATA_REGION_REGISTRY.find((r) => r.id === "uae");
const served = "uae";
type Route = { provider: AiInferenceProvider; location: string };
const claudeUs: Route = { provider: "anthropic", location: "us" };

/** A verdict without its code: what the engine and the rule must agree on. */
const shape = (v: ResidencyVerdict) =>
  v.allowed ? { allowed: true } : { allowed: false, reason: v.reason, message: v.message };

/** A copy of the live region with both AI processors off (no approved provider for it). */
function offRegion(base: DataRegion): DataRegion {
  return {
    ...base,
    processors: {
      ...base.processors,
      anthropic: { use: "off", location: null, note: "off" },
      bedrock: { use: "off", location: null, note: "off" },
    },
  };
}

describe("engineResidency: the engine's question to the one rule", () => {
  it("serves the live region on its approved routes", () => {
    const a = engineResidency({ academyRegion: "uae", servedRegion: served, route: claudeUs });
    expect(a.allowed).toBe(true);
    const b = engineResidency({
      academyRegion: "uae",
      servedRegion: served,
      route: { provider: "bedrock", location: "eu-north-1" },
    });
    expect(b.allowed).toBe(true);
  });

  it.each([null, undefined, "", "unknown", "UAE", "atlantis", " uae"])(
    "refuses an unknown region (%s) with the engine's code",
    (academyRegion) => {
      const v = engineResidency({ academyRegion, servedRegion: served, route: claudeUs });
      expect(v).toMatchObject({
        allowed: false,
        reason: "region_unknown",
        code: "ai_residency_region_unknown",
        message: RESIDENCY_MESSAGE.region_unknown,
      });
    },
  );

  it("refuses a region that is not open, and a cell serving another region", () => {
    const ksa = engineResidency({ academyRegion: "ksa", servedRegion: served, route: claudeUs });
    expect(ksa).toMatchObject({ allowed: false, code: "ai_residency_region_not_open" });
    const elsewhere = engineResidency({
      academyRegion: "uae",
      servedRegion: "ksa",
      route: claudeUs,
    });
    expect(elsewhere).toMatchObject({ allowed: false, code: "ai_residency_storage_elsewhere" });
  });

  it("refuses a route the legal text and the region don't approve", () => {
    const refused: Route[] = [
      { provider: "anthropic", location: "global" },
      { provider: "anthropic", location: "eu" },
      { provider: "bedrock", location: "us-east-1" },
      { provider: "bedrock", location: "me-central-1" },
    ];
    for (const route of refused) {
      const v = engineResidency({ academyRegion: "uae", servedRegion: served, route });
      expect(v, `${route.provider}:${route.location}`).toMatchObject({
        allowed: false,
        code: "ai_residency_provider_not_approved",
      });
    }
  });

  it("refuses when the legal version has no routes, or the region approves no provider", () => {
    const unknownLegal = engineResidency(
      { academyRegion: "uae", servedRegion: served, route: claudeUs },
      { legalVersion: "9.9.9" },
    );
    expect(unknownLegal).toMatchObject({ code: "ai_residency_legal_version_unknown" });
    expect(uae).toBeDefined();
    if (!uae) return;
    const none = engineResidency(
      { academyRegion: "uae", servedRegion: served, route: claudeUs },
      { registry: [offRegion(uae)] },
    );
    expect(none).toMatchObject({ code: "ai_residency_no_approved_provider" });
  });

  it("answers exactly as aiResidencyVerdict does, only with the engine's codes", () => {
    const regions = [null, "unknown", "uae", "ksa", "bhr"];
    const cells = ["uae", "ksa"];
    const extra: Route = { provider: "anthropic", location: "global" };
    const routes: Route[] = Object.values(LEGAL_AI_ROUTES)
      .flat()
      .map((r): Route => ({ provider: r.provider, location: r.location }))
      .concat([extra]);
    for (const academyRegion of regions)
      for (const servedRegion of cells)
        for (const route of routes) {
          const engine = engineResidency({ academyRegion, servedRegion, route });
          const rule = aiResidencyVerdict({
            surface: "capability",
            academyRegion,
            servedRegion,
            inference: route,
          });
          expect(shape(engine)).toEqual(shape(rule));
          expect(engine.allowed ? null : engine.code).toBe(
            rule.allowed ? null : AI_RESIDENCY_CODE[rule.reason],
          );
          expect(rule.allowed ? null : rule.code).toBe(
            rule.allowed ? null : RESIDENCY_CODE[rule.reason],
          );
        }
  });

  it("has one stable engine code per refusal, each in the catalogue", () => {
    expect(Object.keys(AI_RESIDENCY_CODE).sort()).toEqual([...RESIDENCY_REFUSALS].sort());
    for (const r of RESIDENCY_REFUSALS) {
      expect(AI_RESIDENCY_CODE[r]).toBe(`ai_residency_${r}`);
      expect(ERROR_CODES.some((c) => c === AI_RESIDENCY_CODE[r])).toBe(true);
    }
  });
});

/** The source of one function: from its signature to the first line that closes it. */
function body(src: string, signature: string): string {
  const start = src.indexOf(signature);
  expect(start, signature).toBeGreaterThanOrEqual(0);
  const end = src.indexOf("\n}\n", start);
  return src.slice(start, end);
}

describe("the generate path asks residency before anything is spent or sent", () => {
  const api = source("../actions/api.action.ts");

  it("admit and admitPriced check the route picked, before any credit, hold or limit", () => {
    for (const fn of ["export async function admit(", "async function admitPriced("]) {
      const b = body(api, fn);
      const check = b.indexOf(
        "assertAcademyResidency(a, aiRouteOf(pick.provider, pick.region, pick.inferenceGeo))",
      );
      expect(check, fn).toBeGreaterThan(b.indexOf("pickProvider("));
      for (const later of ["assertMonthlyBudget()", "hit(callCounter"])
        expect(b.indexOf(later), `${fn} ${later}`).toBeGreaterThan(check);
    }
  });

  it("generate and stream reach admit through prepare; every step through runStep", () => {
    expect(body(api, "async function prepare(")).toContain("await admit(a, {");
    const generate = api.slice(api.indexOf("export const generate = api("));
    expect(generate.slice(0, 600)).toContain("await prepare(req)");
    const stream = api.slice(api.indexOf("export const stream = api.streamInOut"));
    expect(stream.slice(0, 2400)).toContain("prepare(req)");
    expect(body(source("../actions/step.action.ts"), "async function runStep(")).toContain(
      "admit(a, {",
    );
  });

  it("a provider fallback must be allowed by the academy's region too", () => {
    const b = body(api, "export async function fallbackFor(");
    const check = b.indexOf("await academyResidency(");
    expect(check).toBeGreaterThan(b.indexOf("pickFor(target"));
    expect(b.indexOf("aiRouteOf(pick.provider, pick.region, pick.inferenceGeo)")).toBeGreaterThan(
      check,
    );
    expect(b.indexOf("if (!residency.allowed) return null;")).toBeGreaterThan(check);
    expect(b.indexOf('warn("ai provider fallback"')).toBeGreaterThan(check);
  });

  it("a platform call about an academy checks that academy before any spend", () => {
    const p = source("../actions/platform-generate.action.ts");
    // The route that will run: Bedrock's Region for support text on Bedrock (ACA-2896), else the
    // Claude API's inference location.
    const check = p.indexOf("await assertTenantResidency(req.tenantId, route)");
    expect(check).toBeGreaterThan(0);
    expect(p.indexOf('routeOf("bedrock", bedrock.region, geo)')).toBeLessThan(check);
    expect(p.indexOf("routeOf(DEFAULT_PROVIDER, null, geo)")).toBeLessThan(check);
    expect(p.indexOf("await assertMonthlyBudget()")).toBeGreaterThan(check);
    expect(p.indexOf("engine.generate(")).toBeGreaterThan(check);
  });
});
