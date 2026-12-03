// Academorix file contract:
// Purpose: one release = three images in ONE ECR repository (ACA-3137, CTO/Lukas 2 Dec): `<sha>` (backend), `scheduler-<sha>`, `migrate-<sha>`; build-image.sh prints exactly those tags, and RUNBOOK-PROD.md §4 pushes all three and runs the migration image by its tag.
// Boundary: no docker, no AWS: build-image.sh runs only its `--ecr-tags` mode; the runbook is read as text.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §4
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { migrateTag, schedulerTag } from "../app-stack.ts";
import { ECR_REPOSITORY } from "../config.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const SHA = "0123456789abcdef0123456789abcdef01234567";
const REPO = `000000000000.dkr.ecr.me-central-1.amazonaws.com/${ECR_REPOSITORY}`;

describe("release images: <sha>, scheduler-<sha>, migrate-<sha> in one repository", () => {
  it("names the tags in code", () => {
    assert.equal(schedulerTag(SHA), `scheduler-${SHA}`);
    assert.equal(migrateTag(SHA), `migrate-${SHA}`);
  });

  it("build-image.sh prints the three ECR tags of the sha", () => {
    const r = spawnSync(
      "bash",
      [fileURLToPath(new URL("build-image.sh", ROOT)), "--ecr-tags", SHA],
      {
        encoding: "utf8",
        env: {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          ECR_REPO: REPO,
          SELFHOST_REGION: "me-central-1",
        },
      },
    );
    assert.equal(r.status, 0, r.stderr);
    assert.equal(
      r.stdout,
      [
        `ECR-TAG academorix-backend:${SHA} ${REPO}:${SHA}`,
        `ECR-TAG infra/selfhost/scheduler ${REPO}:${schedulerTag(SHA)}`,
        `ECR-TAG academorix-migrate:${SHA} ${REPO}:${migrateTag(SHA)}`,
        "",
      ].join("\n"),
    );
    const bad = spawnSync(
      "bash",
      [fileURLToPath(new URL("build-image.sh", ROOT)), "--ecr-tags", "main"],
      {
        encoding: "utf8",
      },
    );
    assert.equal(bad.status, 2);
  });

  it("build-image.sh's placeholder repository follows SELFHOST_REGION, GCC only", () => {
    const script = fileURLToPath(new URL("build-image.sh", ROOT));
    const PATH = process.env.PATH ?? "/usr/bin:/bin";
    const tags = (env: Record<string, string>) =>
      spawnSync("bash", [script, "--ecr-tags", SHA], { encoding: "utf8", env: { PATH, ...env } });
    // ACA-3982 wave r6: no default region; unset or empty is refused, with or without ECR_REPO
    for (const env of [{}, { SELFHOST_REGION: "" }, { ECR_REPO: REPO }] as Record<
      string,
      string
    >[]) {
      const none = tags(env);
      assert.equal(none.status, 2, JSON.stringify(env));
      assert.match(none.stderr, /SELFHOST_REGION is required/);
      assert.match(none.stderr, /no default/);
      assert.equal(none.stdout, "");
    }
    const central = tags({ SELFHOST_REGION: "me-central-1" });
    assert.equal(central.status, 0, central.stderr);
    assert.ok(
      central.stdout.includes(
        `<account>.dkr.ecr.me-central-1.amazonaws.com/${ECR_REPOSITORY}:${SHA}`,
      ),
    );
    const south = tags({ SELFHOST_REGION: "me-south-1" });
    assert.equal(south.status, 0, south.stderr);
    assert.ok(
      south.stdout.includes(`<account>.dkr.ecr.me-south-1.amazonaws.com/${ECR_REPOSITORY}:${SHA}`),
    );
    assert.ok(!south.stdout.includes("me-central-1"));
    const foreign = tags({ SELFHOST_REGION: "eu-west-1" });
    assert.equal(foreign.status, 2);
    assert.match(foreign.stderr, /not a GCC region/);
    assert.equal(foreign.stdout, "");
  });

  it("build-image.sh takes the interim EU region eu-south-1 only with INTERIM_EU=1; eu-west-3 never", () => {
    const script = fileURLToPath(new URL("build-image.sh", ROOT));
    const PATH = process.env.PATH ?? "/usr/bin:/bin";
    const tags = (env: Record<string, string>) =>
      spawnSync("bash", [script, "--ecr-tags", SHA], { encoding: "utf8", env: { PATH, ...env } });
    // ACA-3982 wave r6: eu-west-3 needs a new owner signature, refused with or without INTERIM_EU
    for (const env of [
      { SELFHOST_REGION: "eu-west-3" },
      { SELFHOST_REGION: "eu-west-3", INTERIM_EU: "1" },
    ] as Record<string, string>[]) {
      const r = tags(env);
      assert.equal(r.status, 2, JSON.stringify(env));
      assert.match(r.stderr, /'eu-west-3' needs a new owner signature before any use/);
      assert.equal(r.stdout, "");
    }
    for (const [region, other] of [["eu-south-1", "eu-west-3"]] as const) {
      const eu = tags({ SELFHOST_REGION: region, INTERIM_EU: "1" });
      assert.equal(eu.status, 0, eu.stderr);
      assert.ok(
        eu.stdout.includes(`<account>.dkr.ecr.${region}.amazonaws.com/${ECR_REPOSITORY}:${SHA}`),
      );
      assert.ok(!/me-(central|south)-1/.test(eu.stdout));
      assert.ok(!eu.stdout.includes(other), `${region} names ${other}`);
      for (const [env, why] of [
        [{ SELFHOST_REGION: region }, /needs INTERIM_EU=1/],
        [{ SELFHOST_REGION: region, INTERIM_EU: "yes" }, /needs INTERIM_EU=1/],
      ] as [Record<string, string>, RegExp][]) {
        const r = tags(env);
        assert.equal(r.status, 2, JSON.stringify(env));
        assert.match(r.stderr, why, JSON.stringify(env));
        assert.match(r.stderr, new RegExp(`'${region}'`), JSON.stringify(env));
        assert.equal(r.stdout, "");
      }
    }
    for (const [env, why] of [
      [{ SELFHOST_REGION: "me-south-1", INTERIM_EU: "1" }, /only for the interim EU region/],
      [{ INTERIM_EU: "1" }, /only for the interim EU region/],
      [{ SELFHOST_REGION: "eu-west-1", INTERIM_EU: "1" }, /not a GCC region/],
      [{ SELFHOST_REGION: "eu-central-1", INTERIM_EU: "1" }, /not a GCC region/],
    ] as [Record<string, string>, RegExp][]) {
      const r = tags(env);
      assert.equal(r.status, 2, JSON.stringify(env));
      assert.match(r.stderr, why, JSON.stringify(env));
      assert.equal(r.stdout, "");
    }
    assert.equal(
      tags({ SELFHOST_REGION: "me-central-1", INTERIM_EU: "0" }).status,
      0,
      "INTERIM_EU=0 is the same as unset",
    );
  });

  it("build-image.sh prints them after every build", () => {
    const script = read("build-image.sh");
    assert.match(script, /^ecr_tags "\$SHA"$/m);
    assert.match(script, /^MIG_IMG="academorix-migrate:\$SHA"$/m);
  });

  it("RUNBOOK-PROD §4 pushes all three to the one repository and migrates with migrate-<sha>", () => {
    const doc = read("RUNBOOK-PROD.md");
    const s4 = doc.slice(doc.indexOf("## 4. Deploy a new release"), doc.indexOf("## 5. Roll back"));
    assert.ok(s4.includes("REGION=me-south-1"), "production pushes to its region (me-south-1)");
    assert.ok(s4.includes(`REPO=<account>.dkr.ecr.$REGION.amazonaws.com/${ECR_REPOSITORY}`));
    assert.ok(
      s4.includes(
        'docker push "$REPO:<sha>" && docker push "$REPO:scheduler-<sha>" && docker push "$REPO:migrate-<sha>"',
      ),
    );
    assert.ok(s4.includes('docker tag academorix-migrate:<sha> "$REPO:migrate-<sha>"'));
    assert.match(s4, /docker run --rm [^\n]*\\\n(?:[^\n]*\\\n)*[^\n]*"\$REPO:migrate-<sha>"/);
    const s2 = doc.slice(doc.indexOf("## 2. Before the first apply"), doc.indexOf("## 3. Secrets"));
    assert.ok(s2.includes('docker pull "$REPO:migrate-<sha>"'), "first-apply check pulls it too");
  });
});
