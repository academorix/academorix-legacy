#!/usr/bin/env node
// ACA-2506: the image job of .github/workflows/infra-gcp-vision.yml (workflow_dispatch with `images` on main)
// builds the CPU and GPU worker images, pushes them to staging's vision registries and hands their DIGEST
// references to this script, which pins them in infra/stacks/academorix/vision/envs/staging.tfvars for the pull request the
// job opens. It changes the values of the two lines `worker_image = "..."` and `gpu_worker_image = "..."` and
// nothing else, and refuses:
//   - any file but envs/staging.tfvars, or a tfvars whose project is not academorix-staging (production images
//     are never pinned by a bot: production waits for the owner's signed DPIA and its own pull request);
//   - a reference that is not the exact staging repository pinned by digest (a tag, a tag in front of a
//     digest, another project, region or repository; the same rules as variables.tf and `ci.sh ready`);
//   - a tfvars where either line is missing, commented out or set more than once.
//
//   node packages/academorix/cli/bin/academorix.mjs ci vision-image-pin <path>/envs/staging.tfvars --worker <ref> --gpu <ref>
//   (prints one JSON line: { changed, worker_image, gpu_worker_image }; the test is vision-image-pin.test.mjs)
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const STAGING_PROJECT = "academorix-staging";

/** The one reference each line may hold: staging's own repository, by digest, never a tag. */
export const IMAGE_RE = {
  worker_image: new RegExp(
    `^me-central1-docker\\.pkg\\.dev/${STAGING_PROJECT}/academorix-vision/worker@sha256:[0-9a-f]{64}$`,
  ),
  gpu_worker_image: new RegExp(
    `^europe-west4-docker\\.pkg\\.dev/${STAGING_PROJECT}/academorix-vision-gpu/worker-gpu@sha256:[0-9a-f]{64}$`,
  ),
};

const lineRe = (name) => new RegExp(`^(${name}\\s*=\\s*)"[^"]*"\\s*$`);

/**
 * The tfvars text with `worker_image` and `gpu_worker_image` set to the given references; every other line is
 * returned unchanged. Throws on anything this script refuses.
 */
export function pinImages(text, images) {
  const project = text.match(/^project\s*=\s*"([^"]*)"\s*$/m)?.[1];
  if (project !== STAGING_PROJECT)
    throw new Error(
      `the tfvars project is ${JSON.stringify(project ?? "")}, not ${STAGING_PROJECT}`,
    );
  const lines = text.split("\n");
  const out = [...lines];
  for (const name of Object.keys(IMAGE_RE)) {
    const ref = images[name] ?? "";
    if (!IMAGE_RE[name].test(ref))
      throw new Error(`${name}: not staging's repository pinned by digest: ${JSON.stringify(ref)}`);
    const at = lines.flatMap((l, i) => (lineRe(name).test(l) ? [i] : []));
    if (at.length !== 1)
      throw new Error(`${name}: expected exactly one uncommented line, found ${at.length}`);
    out[at[0]] = lines[at[0]].replace(lineRe(name), `$1"${ref}"`);
  }
  const next = out.join("\n");
  return { text: next, changed: next !== text };
}

function main(argv) {
  const [file, ...rest] = argv;
  const flag = (f) => {
    const i = rest.indexOf(f);
    return i >= 0 ? (rest[i + 1] ?? "") : "";
  };
  if (!file || basename(file) !== "staging.tfvars" || basename(dirname(file)) !== "envs")
    throw new Error(
      "usage: vision-image-pin.mjs <path>/envs/staging.tfvars --worker <ref> --gpu <ref>",
    );
  const images = { worker_image: flag("--worker"), gpu_worker_image: flag("--gpu") };
  const { text, changed } = pinImages(readFileSync(file, "utf8"), images);
  if (changed) writeFileSync(file, text);
  console.log(JSON.stringify({ changed, ...images }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`vision-image-pin: ${e.message}`);
    process.exit(1);
  }
}
