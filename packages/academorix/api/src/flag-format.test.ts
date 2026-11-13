import { describe, expect, it } from "vitest";

import {
  FLAG_CATALOGUE,
  flagValueProblem,
  isPlainPublicHostname,
  type FlagDefinition,
} from "./flags";

/* Text flags that are really values: every one declares its shape, and the shape is enforced. */

const def = (key: keyof typeof FLAG_CATALOGUE): FlagDefinition => FLAG_CATALOGUE[key];

describe("flagValueProblem", () => {
  it("every text flag declares a format that its own defaults fit", () => {
    const text = Object.entries(FLAG_CATALOGUE as Record<string, FlagDefinition>).filter(
      ([, d]) => d.type === "string",
    );
    expect(text.length).toBeGreaterThan(0);
    for (const [key, d] of text) {
      expect(d.format, key).toBeDefined();
      for (const v of Object.values(d.default)) expect(flagValueProblem(d, v), key).toBeNull();
    }
  });

  it("ignores flags without a format, removals and non-text values", () => {
    expect(flagValueProblem(def("earlyAccess"), true)).toBeNull();
    expect(flagValueProblem(def("ai.anthropic.model"), null)).toBeNull();
    expect(flagValueProblem(def("ai.anthropic.model"), 5)).toBeNull();
  });

  it("model ids: the provider's own shape only", () => {
    const a = def("ai.anthropic.model");
    expect(flagValueProblem(a, "claude-opus-5-5")).toBeNull();
    for (const bad of [
      "gpt-4o",
      "claude",
      "Claude-Sonnet-5",
      "claude-sonnet 5",
      "",
      "claude-" + "a".repeat(200),
    ])
      expect(flagValueProblem(a, bad), bad).not.toBeNull();
    const b = def("ai.bedrock.model");
    expect(flagValueProblem(b, "eu.anthropic.claude-sonnet-5-5")).toBeNull();
    expect(flagValueProblem(b, "anthropic.claude-3-haiku-20240307-v1:0")).toBeNull();
    expect(flagValueProblem(b, "claude-sonnet-5-5")).not.toBeNull();
    // A small model may be unset.
    expect(flagValueProblem(def("ai.bedrock.smallModel"), "")).toBeNull();
    expect(flagValueProblem(def("ai.anthropic.smallModel"), "")).toBeNull();
  });

  it("the token cap is a whole number inside its bounds", () => {
    const d = def("ai.agent.turnTokenCap");
    for (const ok of ["1000", "60000", "1000000"]) expect(flagValueProblem(d, ok), ok).toBeNull();
    for (const bad of ["999", "1000001", "60k", "6e4", "-1", "1.5", "", " 60000"])
      expect(flagValueProblem(d, bad), bad).not.toBeNull();
  });

  it("the inference location is one of two words", () => {
    const d = def("ai.anthropic.inferenceGeo");
    expect(flagValueProblem(d, "us")).toBeNull();
    expect(flagValueProblem(d, "global")).toBeNull();
    expect(flagValueProblem(d, "eu")).toMatch(/us, global/);
  });

  it("a domain list is plain public hostnames, unique, at most twenty", () => {
    const d = def("ai.webSearch.allowedDomains");
    for (const ok of ["", "fifa.com", "fifa.com, theifab.com", "a.b.example.org,uefa.com"])
      expect(flagValueProblem(d, ok), ok).toBeNull();
    for (const bad of [
      "https://fifa.com",
      "fifa.com/laws",
      "fifa.com:443",
      "localhost",
      "127.0.0.1",
      "fifa",
      "FIFA.com",
      "fifa.com,",
      "fifa.com, fifa.com",
      "printer.local",
    ])
      expect(flagValueProblem(d, bad), bad).not.toBeNull();
    const many = Array.from({ length: 21 }, (_, i) => `site${i}.example.com`).join(",");
    expect(flagValueProblem(d, many)).toMatch(/at most 20/);
  });

  it("isPlainPublicHostname", () => {
    expect(isPlainPublicHostname("www.theifab.com")).toBe(true);
    for (const bad of ["", "x", "a..b", "-a.com", "a.com-", "a_b.com", "1.2.3.4", "a.test"])
      expect(isPlainPublicHostname(bad), bad).toBe(false);
  });
});
