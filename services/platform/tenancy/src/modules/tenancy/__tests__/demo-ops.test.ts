import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { resetConfirmed, type SeedEnvironment } from "#lib/seed/policy";
import {
  opsAdmitted,
  opsAllowed,
  resumable,
  seedKeyMatches,
  seedModeOf,
} from "../../../database/seeders/demo-ops.seeder";
import { reviewStepNames } from "../actions/review-run.action";

/*
 * The demo-world trigger's guards. Tests run with no secret set, so `SeedKey` is
 * unset here: every call must answer not_found whatever key it presents (a missing secret
 * matches nothing). The full run itself is exercised by services/platform/service-kit/seed/__tests__/coverage.test.ts.
 */

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("seed key comparison", () => {
  it("matches only the exact configured key", () => {
    const key = "k".repeat(40);
    expect(seedKeyMatches(key, key)).toBe(true);
    expect(seedKeyMatches(`${key}x`, key)).toBe(false);
    expect(seedKeyMatches(key.slice(1), key)).toBe(false);
    expect(seedKeyMatches("", key)).toBe(false);
  });

  it("a missing secret or a missing header matches nothing", () => {
    expect(seedKeyMatches("anything-at-all-long-enough", undefined)).toBe(false);
    expect(seedKeyMatches(undefined, "k".repeat(40))).toBe(false);
    expect(seedKeyMatches(undefined, undefined)).toBe(false);
  });
});

describe("production refuses the trigger, always", () => {
  const key = "v".repeat(40);
  const production: SeedEnvironment[] = [
    { name: "production", type: "production", cloud: "aws" },
    { name: "prod", type: "production", cloud: "encore" },
    { name: "prod", type: "development", cloud: "encore" },
    // ACA-2016: the regional production names, whatever type they declare.
    { name: "production-aws", type: "production", cloud: "aws" },
    { name: "production-aws", type: "development", cloud: "aws" },
    { name: "production-gcp", type: "production", cloud: "gcp" },
    { name: "production-gcp", type: "development", cloud: "gcp" },
  ];
  it("seed and reset are refused in production even with the valid key", () => {
    for (const env of production) {
      expect(opsAdmitted(env, "seed", key, key)).toBe(false);
      expect(opsAdmitted(env, "reset", key, key)).toBe(false);
    }
  });
  it("production admits the review academy (and its run status) only, and only with the valid key", () => {
    for (const env of production) {
      expect(opsAdmitted(env, "review", key, key)).toBe(true);
      expect(opsAdmitted(env, "status", key, key)).toBe(true);
      expect(opsAdmitted(env, "review", `${key}x`, key)).toBe(false);
      expect(opsAdmitted(env, "review", undefined, key)).toBe(false);
      expect(opsAdmitted(env, "review", key, undefined)).toBe(false);
      expect(opsAllowed(env, "seed")).toBe(false);
      expect(opsAllowed(env, "reset")).toBe(false);
    }
  });
  it("plain staging (awaiting deletion) and look-alike staging names refuse seed and reset (ACA-2016)", () => {
    for (const env of [
      { name: "staging", type: "development", cloud: "encore" },
      { name: "staging", type: "production", cloud: "aws" },
      { name: "staging-gcp", type: "production", cloud: "gcp" }, // retired (ACA-3083)
      { name: "staging-aws-2", type: "production", cloud: "aws" },
      { name: "staging-eu", type: "production", cloud: "gcp" },
    ]) {
      expect(opsAdmitted(env, "seed", key, key)).toBe(false);
      expect(opsAdmitted(env, "reset", key, key)).toBe(false);
    }
  });
  it("the testers mode runs only where the demo world may be seeded, and only with the valid key (ACA-2016)", () => {
    const allowed = [
      { name: "staging-aws", type: "production", cloud: "aws" },
      { name: "dev", type: "development", cloud: "encore" },
      { name: "pr-12", type: "ephemeral", cloud: "encore" },
    ];
    for (const env of allowed) {
      expect(opsAdmitted(env, "testers", key, key)).toBe(true);
      expect(opsAdmitted(env, "testers", `${key}x`, key)).toBe(false);
      expect(opsAdmitted(env, "testers", undefined, key)).toBe(false);
      expect(opsAdmitted(env, "testers", key, undefined)).toBe(false);
    }
    const refused = [
      ...production, // production, prod, production-aws, production-gcp by every type
      { name: "staging", type: "development", cloud: "encore" },
      { name: "staging", type: "production", cloud: "aws" },
      { name: "staging-eu", type: "production", cloud: "gcp" },
      { name: "staging-gcp", type: "production", cloud: "gcp" }, // retired (ACA-3083)
      { name: "ci", type: "test", cloud: "aws" },
    ];
    for (const env of refused) {
      expect(opsAllowed(env, "testers")).toBe(false);
      expect(opsAdmitted(env, "testers", key, key)).toBe(false);
    }
  });
  it("an unknown environment refuses every mode, review included", () => {
    const unknown = { name: "ci", type: "test", cloud: "aws" };
    for (const m of ["seed", "reset", "review", "status"] as const)
      expect(opsAdmitted(unknown, m, key, key)).toBe(false);
  });
  it("a seed request's mode: seed by default, review on request, nothing else", () => {
    expect(seedModeOf(undefined)).toBe("seed");
    expect(seedModeOf("seed")).toBe("seed");
    expect(seedModeOf("review")).toBe("review");
    expect(seedModeOf("reset")).toBeNull();
    expect(seedModeOf("REVIEW")).toBeNull();
  });
  it("staging-aws, dev and previews admit only the valid key", () => {
    for (const env of [
      { name: "staging-aws", type: "production", cloud: "aws" },
      { name: "staging-aws", type: "development", cloud: "aws" },
      { name: "dev", type: "development", cloud: "encore" },
      { name: "pr-12", type: "ephemeral", cloud: "encore" },
    ]) {
      expect(opsAdmitted(env, "seed", key, key)).toBe(true);
      expect(opsAdmitted(env, "reset", key, key)).toBe(true);
      expect(opsAdmitted(env, "reset", `${key}x`, key)).toBe(false);
      expect(opsAdmitted(env, "reset", key, undefined)).toBe(false);
    }
  });
  it("a reset must be confirmed with the environment's own name", () => {
    const staging = { name: "staging-aws", type: "production", cloud: "aws" };
    expect(resetConfirmed(staging, "staging-aws")).toBe(true);
    expect(resetConfirmed(staging, " Staging-AWS ")).toBe(true);
    expect(resetConfirmed(staging, "staging-gcp")).toBe(false);
    expect(resetConfirmed(staging, "staging")).toBe(false);
    expect(resetConfirmed(staging, "production")).toBe(false);
    expect(resetConfirmed(staging, "")).toBe(false);
    expect(resetConfirmed(staging, undefined)).toBe(false);
  });
});

describe("POST /ops/seed-demo, /ops/reset-demo, GET /ops/seed-demo/runs/:runId", () => {
  it("answer not_found without a key, with a wrong key, and while the secret is unset", async () => {
    const idem = `test-ops-${Date.now()}`;
    expect(await code(tenancy.seedDemo({ idempotencyKey: idem }))).toBe("not_found");
    expect(
      await code(
        tenancy.seedDemo({ seedKey: "w".repeat(40), idempotencyKey: idem, mode: "review" }),
      ),
    ).toBe("not_found");
    expect(await code(tenancy.seedDemo({ seedKey: "w".repeat(40), idempotencyKey: idem }))).toBe(
      "not_found",
    );
    expect(
      await code(
        tenancy.resetDemo({ seedKey: "w".repeat(40), idempotencyKey: idem, confirm: "local" }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        tenancy.seedDemoRun({
          runId: "00000000-0000-4000-8000-000000000000",
          seedKey: "w".repeat(40),
        }),
      ),
    ).toBe("not_found");
  });
});

describe("review run resume (a rerun continues an interrupted run at its checkpoint)", () => {
  const names = reviewStepNames();
  it("the review steps: purge, world, history, finish, then the passwords one by one, last", () => {
    expect(names.slice(0, 7)).toEqual([
      "review.purge",
      "review.tenancy",
      "review.people",
      "review.sessions",
      "review.today",
      "review.history",
      "review.finish",
    ]);
    expect(names.slice(7)).toEqual(["review.password.1", "review.password.2"]);
  });
  it("resumes a run interrupted before the world was built", () => {
    expect(resumable(["review.purge"], undefined, undefined)).toBe(true);
  });
  it("resumes after the world build only while its academy is still the live one", () => {
    const done = names.slice(0, 7);
    expect(resumable(done, "ten_a", "ten_a")).toBe(true);
    expect(resumable(done, "ten_a", "ten_b")).toBe(false);
    expect(resumable(done, "ten_a", undefined)).toBe(false);
    expect(resumable(done, undefined, undefined)).toBe(false);
  });
  it("starts fresh after nothing, everything, or an older deploy's steps", () => {
    expect(resumable([], undefined, undefined)).toBe(false);
    expect(resumable(names, "ten_a", "ten_a")).toBe(false);
    expect(resumable(["review"], undefined, undefined)).toBe(false);
    expect(resumable(["review.tenancy"], "ten_a", "ten_a")).toBe(false);
  });
});
