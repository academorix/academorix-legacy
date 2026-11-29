#!/usr/bin/env node
/* ACA-2506: the image job's pull request pins the staging worker images by digest
   (packages/academorix/cli/src/scripts/ci/vision-image-pin.script.mjs). It changes the two image lines of infra/stacks/academorix/vision/envs/staging.tfvars
   and nothing else; it refuses a tag, another project, region or repository, the production tfvars, and a
   tfvars whose image line is missing, commented out or doubled. Runs on the real tfvars and on a throwaway
   copy of the root (the CLI, then `ci.sh ready staging` on the result). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { pinImages } from "../../src/scripts/ci/vision-image-pin.script.mjs";

const repo = fileURLToPath(new URL("../../../../..", import.meta.url));
const root = join(repo, "infra", "stacks", "academorix", "vision");
const script = fileURLToPath(
  new URL("../../src/scripts/ci/vision-image-pin.script.mjs", import.meta.url),
);
const staging = readFileSync(join(root, "envs", "staging.tfvars"), "utf8");
const production = readFileSync(join(root, "envs", "production.tfvars"), "utf8");

const hex = (c) => c.repeat(64);
const W = `me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker@sha256:${hex("a")}`;
const G = `europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu@sha256:${hex("b")}`;
const IMAGES = { worker_image: W, gpu_worker_image: G };

/** The lines of `after` that differ from `before` (same line count asserted). */
const changedLines = (before, after) => {
  const a = before.split("\n");
  const b = after.split("\n");
  assert.equal(b.length, a.length, "the line count never changes");
  return b.filter((l, i) => l !== a[i]);
};

test("pins the two image lines of the real staging tfvars and changes nothing else", () => {
  const { text, changed } = pinImages(staging, IMAGES);
  assert.equal(changed, true);
  assert.deepEqual(changedLines(staging, text), [
    `worker_image     = "${W}"`,
    `gpu_worker_image = "${G}"`,
  ]);
  // the same digests again: nothing to change; a new digest replaces the old one in place
  assert.deepEqual(pinImages(text, IMAGES), { text, changed: false });
  const W2 = W.replace(hex("a"), hex("c"));
  const next = pinImages(text, { ...IMAGES, worker_image: W2 }).text;
  assert.deepEqual(changedLines(text, next), [`worker_image     = "${W2}"`]);
});

test("refuses a tag, a tag in front of a digest, another project, region or repository", () => {
  const refused = [
    [
      "worker_image",
      "me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker:latest",
    ],
    [
      "worker_image",
      `me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker:v1@sha256:${hex("a")}`,
    ],
    [
      "worker_image",
      `me-central1-docker.pkg.dev/academorix-prod/academorix-vision/worker@sha256:${hex("a")}`,
    ],
    [
      "worker_image",
      `europe-west4-docker.pkg.dev/academorix-staging/academorix-vision/worker@sha256:${hex("a")}`,
    ],
    ["worker_image", G],
    [
      "gpu_worker_image",
      `us-central1-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu@sha256:${hex("b")}`,
    ],
    [
      "gpu_worker_image",
      `europe-west4-docker.pkg.dev/academorix-staging/academorix-vision/worker@sha256:${hex("b")}`,
    ],
    [
      "gpu_worker_image",
      `europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu@sha256:${hex("B")}`,
    ],
    [
      "gpu_worker_image",
      `europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu@sha256:${"b".repeat(63)}`,
    ],
    ["gpu_worker_image", ""],
  ];
  for (const [name, ref] of refused)
    assert.throws(
      () => pinImages(staging, { ...IMAGES, [name]: ref }),
      new RegExp(`^Error: ${name}: not staging's repository pinned by digest`),
      `${name} = ${ref}`,
    );
});

test("refuses the production tfvars and a missing, commented-out or doubled image line", () => {
  assert.throws(
    () => pinImages(production, IMAGES),
    /project is "academorix-prod", not academorix-staging/,
  );
  assert.throws(
    () => pinImages(staging.replace(/^worker_image\s*=.*$/m, ""), IMAGES),
    /worker_image: expected exactly one uncommented line, found 0/,
  );
  assert.throws(
    () => pinImages(staging.replace(/^gpu_worker_image(\s*=.*)$/m, "# gpu_worker_image$1"), IMAGES),
    /gpu_worker_image: expected exactly one uncommented line, found 0/,
  );
  assert.throws(
    () => pinImages(`${staging}\nworker_image = ""\n`, IMAGES),
    /worker_image: expected exactly one uncommented line, found 2/,
  );
});

test("CLI: writes envs/staging.tfvars only; ci.sh ready staging passes after the pin and with stage 2 on", () => {
  const dir = mkdtempSync(join(tmpdir(), "vision-image-pin-"));
  try {
    cpSync(join(root, "envs"), join(dir, "envs"), { recursive: true });
    cpSync(join(root, "scripts"), join(dir, "scripts"), { recursive: true });
    const file = join(dir, "envs", "staging.tfvars");
    const pin = (target, worker, gpu) =>
      spawnSync(process.execPath, [script, target, "--worker", worker, "--gpu", gpu], {
        encoding: "utf8",
      });
    const ready = () =>
      spawnSync("bash", [join(dir, "scripts", "ci.sh"), "ready", "staging"], { encoding: "utf8" });

    // a refused reference leaves the file as it was
    let r = pin(file, W.replace("@sha256:", ":v1@sha256:"), G);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /worker_image: not staging's repository pinned by digest/);
    assert.equal(readFileSync(file, "utf8"), staging);
    // production is refused by name before it is read
    r = pin(join(dir, "envs", "production.tfvars"), W, G);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /usage: vision-image-pin\.mjs <path>\/envs\/staging\.tfvars/);
    assert.equal(readFileSync(join(dir, "envs", "production.tfvars"), "utf8"), production);

    r = pin(file, W, G);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { changed: true, worker_image: W, gpu_worker_image: G });
    assert.equal(changedLines(staging, readFileSync(file, "utf8")).length, 2);
    assert.equal(ready().status, 0, ready().stdout);
    // the commit that follows on the pull request's branch: the two jobs switched on
    const on = readFileSync(file, "utf8")
      .replace(/^enable_worker_job = false$/m, "enable_worker_job = true")
      .replace(/^enable_gpu_job\s+= false$/m, "enable_gpu_job         = true");
    assert.notEqual(on, readFileSync(file, "utf8"));
    writeFileSync(file, on);
    assert.equal(ready().status, 0, ready().stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
