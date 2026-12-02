/*
 * The fast-tier eval's run logic (ACA-2642) with fake callers only: the dry run scores every
 * model 100% on the references; latency percentiles, token totals and cost come from what the
 * caller reports; a failing model is recorded by error class, never by message; the credential
 * gate refuses CI, test runners, API keys, exported AWS keys, other Regions and a missing
 * AWS_PROFILE without ever echoing a value. No network.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { credentialGate, EVAL_PROFILE, EXPORTED_KEY_VARIABLES } from "../bedrock-call";
import type { GoldenSet } from "../cases";
import {
  dryRunCaller,
  errorKind,
  estimateCost,
  jobTable,
  resultsTable,
  runEval,
  summarize,
  type CallResult,
  type EvalCaller,
} from "../harness";
import { EVAL_MODELS, microUsd, pickModels } from "../models";

const here = dirname(fileURLToPath(import.meta.url));
const golden = JSON.parse(readFileSync(resolve(here, "../golden.json"), "utf8")) as GoldenSet;
const glm = EVAL_MODELS.find((m) => m.id === "zai.glm-4.7-flash")!;
const haiku = EVAL_MODELS.find((m) => m.id === "eu.anthropic.claude-haiku-5-5")!;

/** A clock that moves `step` ms on every read. */
const ticking = (step: number) => {
  let t = 0;
  return () => (t += step);
};

describe("runEval", () => {
  it("dry run: every default model scores 100% on the references, EN and AR", async () => {
    const { models } = pickModels(null);
    const run = await runEval({
      golden,
      models,
      call: dryRunCaller(golden),
      region: "eu-north-1",
      dryRun: true,
      now: ticking(5),
      startedAt: "2026-11-30T00:00:00.000Z",
    });
    expect(run.results).toHaveLength(golden.cases.length * models.length);
    for (const s of run.summaries) {
      expect(s.errors).toBe(0);
      expect(s.quality.all.mean).toBe(1);
      expect(s.quality.en.cases).toBe(s.quality.ar.cases);
      expect(s.quality.ar.mean).toBe(1);
      expect(s.p50Ms).toBe(5);
      expect(s.inputTokens).toBeGreaterThan(0);
    }
    expect(resultsTable(run, models)).toContain("DRY RUN");
    expect(jobTable(run)).toContain("classify");
  });

  it("records latency, tokens, cost and failures per model", async () => {
    let n = 0;
    const call: EvalCaller = async (r) => {
      if (r.model.id === haiku.id)
        throw Object.assign(new Error("secret provider text"), {
          name: "AI_APICallError",
          statusCode: 403,
          responseHeaders: { "x-amzn-errortype": "AccessDeniedException:http://internal" },
        });
      n++;
      return { text: "help", inputTokens: 100, outputTokens: 10 };
    };
    const small: GoldenSet = { ...golden, cases: golden.cases.slice(0, 4) };
    const run = await runEval({
      golden: small,
      models: [glm, haiku],
      call,
      region: "eu-north-1",
      dryRun: false,
      repeat: 2,
      now: ticking(10),
      startedAt: "2026-11-30T00:00:00.000Z",
    });
    expect(n).toBe(8);
    const [g, h] = run.summaries;
    expect(g?.calls).toBe(8);
    expect(g?.inputTokens).toBe(800);
    expect(g?.outputTokens).toBe(80);
    expect(g?.costMicroUsd).toBe(microUsd(800, glm.priceIn) + microUsd(80, glm.priceOut));
    expect(g?.p95Ms).toBe(10);
    expect(h?.errors).toBe(8);
    expect(h?.errorKinds).toEqual(["AccessDeniedException"]);
    expect(h?.p50Ms).toBeNull();
    expect(JSON.stringify(run)).not.toContain("secret provider text");
  });
});

describe("summaries and helpers", () => {
  it("splits quality by input language and by Arabic output", () => {
    const r = (lang: "en" | "ar", outLang: "en" | "ar", score: number): CallResult => ({
      caseId: "x",
      model: glm.id,
      lang,
      outLang,
      job: "translate",
      ok: true,
      error: null,
      latencyMs: 1,
      inputTokens: 0,
      outputTokens: 0,
      score,
      checks: [],
      text: "",
    });
    const s = summarize(glm, [r("en", "ar", 0.5), r("ar", "en", 1), r("ar", "ar", 0)]);
    expect(s.quality.en.mean).toBe(0.5);
    expect(s.quality.ar.mean).toBe(0.5);
    expect(s.quality.arOutput.mean).toBe(0.25);
    expect(s.quality.all.fullMarks).toBe(1);
  });

  it("names errors by class only", () => {
    expect(errorKind(Object.assign(new Error("x"), { name: "TimeoutError" }))).toBe("TimeoutError");
    expect(errorKind("boom")).toBe("Error");
  });

  it("bounds one full run's cost", () => {
    const e = estimateCost(golden, [glm], { maxOutputTokens: 1000 });
    expect(e[0]?.outputTokens).toBe(golden.cases.length * 1000);
    expect(e[0]?.microUsd).toBe(
      microUsd(e[0]!.inputTokens, glm.priceIn) + microUsd(e[0]!.outputTokens, glm.priceOut),
    );
  });
});

describe("credentialGate", () => {
  const profile = { AWS_PROFILE: EVAL_PROFILE };
  const exportedValues: Record<(typeof EXPORTED_KEY_VARIABLES)[number], string> = {
    AWS_ACCESS_KEY_ID: "AKIDEXAMPLE",
    AWS_SECRET_ACCESS_KEY: "example-only-secret",
    AWS_SESSION_TOKEN: "example-only-session",
  };
  const reasonOf = (g: ReturnType<typeof credentialGate>) => (g.ok ? "" : g.reason);

  it("passes with only the profile named, in eu-north-1", () => {
    expect(credentialGate(profile, "eu-north-1")).toEqual({ ok: true });
  });

  it("refuses other Regions, CI, test runners, API keys and a missing AWS_PROFILE", () => {
    const refusals = [
      credentialGate(profile, "us-east-1"),
      credentialGate({ ...profile, CI: "true" }, "eu-north-1"),
      credentialGate({ ...profile, VITEST: "true" }, "eu-north-1"),
      credentialGate({ ...profile, AWS_BEARER_TOKEN_BEDROCK: "bedrock-key-value" }, "eu-north-1"),
      credentialGate({}, "eu-north-1"),
      credentialGate({ AWS_PROFILE: "  " }, "eu-north-1"),
    ];
    expect(refusals.every((g) => !g.ok)).toBe(true);
    expect(reasonOf(refusals.at(-1)!)).toContain("AWS_PROFILE is not set");
    expect(refusals.map(reasonOf).join(" ")).not.toContain("bedrock-key-value");
  });

  it.each(EXPORTED_KEY_VARIABLES)(
    "refuses %s in the environment even with the profile named, naming it but never its value",
    (name) => {
      const g = credentialGate({ ...profile, [name]: exportedValues[name] }, "eu-north-1");
      expect(g.ok).toBe(false);
      expect(reasonOf(g)).toContain(name);
      expect(reasonOf(g)).toContain(`AWS_PROFILE=${EVAL_PROFILE}`);
      expect(reasonOf(g)).not.toContain(exportedValues[name]);
    },
  );

  it("refuses a full exported key set (what `aws configure export-credentials` would set)", () => {
    const g = credentialGate({ ...profile, ...exportedValues }, "eu-north-1");
    expect(g.ok).toBe(false);
    for (const name of EXPORTED_KEY_VARIABLES) expect(reasonOf(g)).toContain(name);
    for (const value of Object.values(exportedValues)) expect(reasonOf(g)).not.toContain(value);
  });

  it("treats blank exported variables as unset", () => {
    expect(
      credentialGate(
        { ...profile, AWS_ACCESS_KEY_ID: "", AWS_SECRET_ACCESS_KEY: " ", AWS_SESSION_TOKEN: "" },
        "eu-north-1",
      ),
    ).toEqual({ ok: true });
  });
});
