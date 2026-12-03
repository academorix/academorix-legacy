// Academorix file contract:
// Purpose: every container of our own image carries the self-host marker, and every image is built under an exact self-hosted environment name (ACA-3982 waves r3 (i) and r4 (j), CTO 3 Dec). The backend's boot check reads its environment name from the image (`appMeta().environment.name`, the infra config's env_name that build-image.sh bakes through gen-infra-config.mjs --env-name), not from a variable, so: docker-compose.yml's app, migrate and scheduler set ACADEMORIX_SELFHOST=1 (app and migrate also the exact name ACADEMORIX_SELFHOST_ENV_NAME=staging-selfhost that their boot checks hold their image to, fix round 1), the production host's academorix-up runs app and scheduler with the marker in every region (the app also with ACADEMORIX_SELFHOST_ENV_NAME=production-selfhost, so a staging-selfhost image never boots there), the runbook's migrate one-off passes the marker and production-selfhost, and the generator refuses any other name.
// Boundary: parses committed files and synths the CDK app (dummy account 000000000000, no AWS call); never runs docker or a build.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: Linear ACA-3982; infra/selfhost/RUNBOOK.md "Deploy a new sha", RUNBOOK-PROD.md §4 and §12
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { App } from "aws-cdk-lib";

import { buildSelfhostApp } from "../app.ts";
import { SELFHOST_HOST_ENV_NAME, SELFHOST_MARKER, stackIds } from "../config.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");

interface InfraConfigGen {
  SELFHOST_ENV_NAMES: readonly string[];
  parseArgs: (argv: string[]) => { envName: string };
}
const gen = (await import(
  new URL("../../gen-infra-config.mjs", import.meta.url).href
)) as InfraConfigGen;

/** The marker pair as academorix-up and the runbook write it. */
const MARKER = `-e ${SELFHOST_MARKER.name}=${SELFHOST_MARKER.value}`;

/** The host's expected name as academorix-up and the runbook write it (fix round 1). */
const HOST_ENV_NAME = `-e ${SELFHOST_HOST_ENV_NAME.name}=${SELFHOST_HOST_ENV_NAME.value}`;

/** One compose service: its image, its build context and its `environment:` map (values unquoted). */
interface ComposeService {
  image?: string;
  build?: string;
  environment: Record<string, string>;
}

/**
 * The `services:` of docker-compose.yml, read line by line (the file's own two-space layout: a service
 * at indent 2, its keys at 4, the `environment:` map at 6; comments and blank lines skipped).
 */
function composeServices(text: string): Record<string, ComposeService> {
  const out: Record<string, ComposeService> = {};
  let inServices = false;
  let current: ComposeService | undefined;
  let inEnv = false;
  for (const line of text.split("\n")) {
    if (/^\s*(#|$)/.test(line)) continue;
    if (/^\S/.test(line)) {
      inServices = line === "services:";
      current = undefined;
      continue;
    }
    if (!inServices) continue;
    const svc = /^ {2}([a-z][a-z0-9-]*):\s*$/.exec(line);
    if (svc) {
      current = { environment: {} };
      out[svc[1]!] = current;
      inEnv = false;
      continue;
    }
    if (!current) continue;
    const key = /^ {4}([a-z_]+):\s*(.*)$/.exec(line);
    if (key) {
      inEnv = key[1] === "environment";
      if (key[1] === "image") current.image = key[2];
      if (key[1] === "build") current.build = key[2];
      continue;
    }
    const env = inEnv ? /^ {6}([A-Z0-9_]+):\s*(.*)$/.exec(line) : null;
    if (env) current.environment[env[1]!] = env[2]!.replace(/^"(.*)"$/, "$1");
  }
  return out;
}

/** Whether a compose service runs an image we build (our tags, or a local build). */
const isOurImage = (s: ComposeService) =>
  s.build !== undefined || (s.image ?? "").startsWith("academorix-");

/** A CloudFormation value flattened to text: strings kept, Fn::Join joined, any other token `<token>`. */
function flatten(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("Fn::Base64" in o) return flatten(o["Fn::Base64"]);
    if ("Fn::Join" in o) {
      const [sep, parts] = o["Fn::Join"] as [string, unknown[]];
      return parts.map(flatten).join(sep);
    }
  }
  return "<token>";
}

/** The production host's user data (with academorix-up inside), synthed for one region. */
function hostUserData(context: Record<string, unknown>): string {
  const cdkJson = JSON.parse(read("cdk.json")) as { context: Record<string, unknown> };
  const app = new App({
    context: { ...cdkJson.context, account: "000000000000", ...context },
    outdir: mkdtempSync(join(tmpdir(), "selfhost-marker-")),
  });
  buildSelfhostApp(app, (k) => app.node.tryGetContext(k) as unknown);
  const stack = app.synth().stacks.find((s) => s.stackName === stackIds.app);
  assert.ok(stack, "app stack");
  const resources = (
    stack.template as {
      Resources: Record<string, { Type: string; Properties?: { UserData?: unknown } }>;
    }
  ).Resources;
  const host = Object.values(resources).find((r) => r.Type === "AWS::EC2::Instance");
  assert.ok(host?.Properties?.UserData, "the host has user data");
  return flatten(host.Properties.UserData);
}

describe("the image is built under an exact self-hosted environment name (r4 j)", () => {
  it("the generator's names are exactly the region model's SELFHOST_ENV_NAMES", () => {
    const domain = read("../../packages/academorix/domain/src/core/platform/data-regions.ts");
    const m = /export const SELFHOST_ENV_NAMES = \[([^\]]*)\]/.exec(domain);
    assert.ok(m, "domain SELFHOST_ENV_NAMES not found");
    const theirs = [...m[1]!.matchAll(/"([a-z-]+)"/g)].map((x) => x[1]);
    assert.deepEqual([...gen.SELFHOST_ENV_NAMES], theirs);
    assert.deepEqual([...gen.SELFHOST_ENV_NAMES], ["production-selfhost", "staging-selfhost"]);
  });

  it("builds staging-selfhost by default and production-selfhost on --env-name", () => {
    assert.equal(gen.parseArgs([]).envName, "staging-selfhost");
    assert.equal(
      gen.parseArgs(["--env-name", "production-selfhost"]).envName,
      "production-selfhost",
    );
    assert.equal(gen.parseArgs(["--env-name", "staging-selfhost"]).envName, "staging-selfhost");
  });

  it("refuses any other name: a lookalike, an Encore Cloud name, an empty one", () => {
    for (const bad of [
      "",
      "production",
      "staging",
      "selfhost",
      "production-selfhost-eu",
      "Production-Selfhost",
      "staging-self-host",
      " staging-selfhost",
      "staging-selfhost ",
    ])
      assert.throws(() => gen.parseArgs(["--env-name", bad]), /--env-name must be exactly/, bad);
  });

  it("build-image.sh bakes that name into both images and refuses an inexact one", () => {
    const build = read("build-image.sh");
    assert.match(build, /node infra\/selfhost\/gen-infra-config\.mjs --out "\$OUT" "\$@"/);
    assert.match(build, /ENV_NAME="\$\(cat "\$OUT\/env-name"\)"/);
    assert.match(build, /\[ "\$ENV_NAME" = "\$WANT_ENV_NAME" \] \|\|/);
    assert.match(build, /cp "\$OUT\/migrations\.tsv" "\$OUT\/env-name" "\$CTX\/"/);
    assert.match(build, /encore build docker --config "\$OUT\/infra-config\.json"/);
    assert.match(read("Dockerfile.migrate"), /^COPY env-name \/migrations\/env-name$/m);
    assert.match(read("gen-infra-config.mjs"), /env_name: o\.envName,/);
  });

  it("academorix-up's expected name is exactly production-selfhost, in the variable the boot check reads", () => {
    assert.equal(SELFHOST_HOST_ENV_NAME.name, "ACADEMORIX_SELFHOST_ENV_NAME");
    assert.equal(SELFHOST_HOST_ENV_NAME.value, "production-selfhost");
    assert.ok(gen.SELFHOST_ENV_NAMES.includes(SELFHOST_HOST_ENV_NAME.value));
  });

  it("the production runbook builds with --stack production --env-name production-selfhost", () => {
    assert.match(
      read("RUNBOOK-PROD.md"),
      /build-image\.sh <sha> --stack production --env-name\s+production-selfhost/,
    );
  });

  it("the staging runbook builds with --stack staging", () => {
    assert.match(read("RUNBOOK.md"), /^infra\/selfhost\/build-image\.sh <sha> --stack staging /m);
  });
});

describe("docker-compose.yml: the marker on every service of our own image (r3 i)", () => {
  const services = composeServices(read("docker-compose.yml"));

  it("reads the stack (the parser sees every service)", () => {
    for (const name of ["postgres", "migrate", "redis", "minio", "minio-init", "app", "scheduler"])
      assert.ok(services[name], name);
  });

  it("our own images are exactly app, migrate and scheduler", () => {
    const ours = Object.entries(services)
      .filter(([, s]) => isOurImage(s))
      .map(([n]) => n)
      .sort();
    assert.deepEqual(ours, ["app", "migrate", "scheduler"]);
  });

  it("each of them sets ACADEMORIX_SELFHOST to exactly 1", () => {
    for (const [name, s] of Object.entries(services))
      if (isOurImage(s))
        assert.equal(s.environment[SELFHOST_MARKER.name], SELFHOST_MARKER.value, name);
  });

  it("no other service carries the marker (minio-init, postgres and the rest boot no code of ours)", () => {
    for (const [name, s] of Object.entries(services))
      if (!isOurImage(s)) assert.equal(s.environment[SELFHOST_MARKER.name], undefined, name);
  });

  it("the app runs the backend image and names the staging-selfhost it must be built as (fix round 1)", () => {
    assert.match(services.app?.image ?? "", /^academorix-backend:\$\{APP_SHA\}$/);
    // The boot check refuses when this differs from the image's baked env_name, so a
    // production-selfhost image never boots on the staging box.
    assert.equal(services.app?.environment.ACADEMORIX_SELFHOST_ENV_NAME, "staging-selfhost");
  });

  it("the scheduler runs no backend code, so it carries no environment name", () => {
    assert.equal(services.scheduler?.environment.ACADEMORIX_SELFHOST_ENV_NAME, undefined);
  });

  it("migrate runs the migration image of the same sha with the exact staging name", () => {
    assert.match(services.migrate?.image ?? "", /^academorix-migrate:\$\{APP_SHA/);
    assert.equal(services.migrate?.environment.ACADEMORIX_SELFHOST_ENV_NAME, "staging-selfhost");
  });
});

describe("production: academorix-up runs every container of our image with the marker (r3 i)", () => {
  for (const [label, context] of [
    ["me-central-1", { region: "me-central-1" }],
    ["me-south-1", { region: "me-south-1" }],
    ["eu-south-1 interim", { region: "eu-south-1", interimEu: true }],
    ["eu-west-3 interim", { region: "eu-west-3", interimEu: true }],
  ] as const)
    it(`${label}: app and scheduler from our repository carry ACADEMORIX_SELFHOST=1`, () => {
      const runs = hostUserData(context)
        .split("\n")
        .filter((l) => /\bdocker run\b/.test(l));
      const ours = runs.filter((l) => l.includes('"$REPO:'));
      assert.equal(ours.length, 2, "app and scheduler");
      assert.ok(ours.some((l) => l.includes("--name academorix-app ")));
      assert.ok(ours.some((l) => l.includes("--name academorix-scheduler ")));
      for (const l of ours) assert.ok(l.includes(` ${MARKER} `), l);
      // The app names the production-selfhost its image must be built as; the boot check refuses a
      // staging-selfhost image here (fix round 1). The scheduler runs no backend code.
      const app = ours.find((l) => l.includes("--name academorix-app "))!;
      assert.ok(app.includes(` ${HOST_ENV_NAME} `), app);
      const scheduler = ours.find((l) => l.includes("--name academorix-scheduler "))!;
      assert.ok(!scheduler.includes("ACADEMORIX_SELFHOST_ENV_NAME"), scheduler);
    });
});

describe("one-off containers of our image set the marker and the exact name (r3 g)", () => {
  it("RUNBOOK-PROD's migrate one-off passes the marker and production-selfhost", () => {
    const prod = read("RUNBOOK-PROD.md");
    const runs = [...prod.matchAll(/docker run --rm(?:[^\n]*\\\n)*[^\n]*/g)]
      .map((m) => m[0])
      .filter((r) => r.includes("$REPO:"));
    assert.ok(runs.length >= 1, "the migrate one-off is in the runbook");
    for (const r of runs) {
      assert.ok(r.includes(MARKER), r);
      assert.ok(r.includes(HOST_ENV_NAME), r);
    }
  });

  it("RUNBOOK.md's one-offs of our image go through the compose migrate service", () => {
    const staging = read("RUNBOOK.md");
    assert.doesNotMatch(staging, /docker run[^\n]*academorix-(backend|migrate)/);
    for (const m of staging.matchAll(/docker compose run --rm ([a-z-]+)/g))
      assert.ok(["migrate", "minio-init"].includes(m[1]!), m[0]);
  });
});
