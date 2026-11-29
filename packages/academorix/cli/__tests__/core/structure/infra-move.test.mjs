import assert from "node:assert/strict";
import { test } from "node:test";
import { mapTextPath } from "../../../src/core/structure/infra-apply.function.mjs";
import {
  addressesOf,
  groupOf,
  mapDir,
  mapFile,
} from "../../../src/core/structure/infra-plan.function.mjs";
import { tempRepo } from "../../../src/testing/index.mjs";

test("files and folders map to the confirmed tree", () => {
  assert.equal(
    mapFile("infra/gcp-modules/cloud-run-service/main.tf"),
    "infra/modules/gcp/cloud-run-service/main.tf",
  );
  assert.equal(mapFile("infra/figentra-ops/twenty/main.tf"), "infra/modules/gcp/twenty/main.tf");
  assert.equal(mapFile("infra/figentra-ops/main.tf"), "infra/stacks/figentra/ops/main.tf");
  assert.equal(
    mapFile("infra/gcp-app/scan/image/Dockerfile"),
    "infra/modules/gcp/upload-scan/image/Dockerfile",
  );
  assert.equal(
    mapFile("infra/gcp-app/envs/production.gcs.tfbackend"),
    "infra/stacks/academorix/app/envs/production.tfbackend",
  );
  assert.equal(mapFile("infra/gcp-vision/gpu.tf"), "infra/stacks/academorix/vision/gpu.tf");
  assert.equal(
    mapFile("infra/platform/bootstrap/permissions-boundary.json"),
    "infra/bootstrap/aws/permissions-boundary.json",
  );
  assert.equal(mapFile("infra/platform/src/app.ts"), "infra/stacks/academorix/platform/src/app.ts");
  assert.equal(mapFile("infra/gcp-bootstrap.sh"), "infra/bootstrap/gcp/bootstrap.sh");
  assert.equal(mapFile("infra/stacks/academorix/app/main.tf"), null);
  assert.equal(mapDir("infra/gcp-app"), "infra/stacks/academorix/app");
  assert.equal(mapDir("infra/gcp-app/scan"), "infra/modules/gcp/upload-scan");
  assert.equal(groupOf("infra/platform/bootstrap/x.json"), "bootstrap");
});

test("a path named in text keeps its tail: prefixes, globs and folders", () => {
  assert.equal(mapTextPath("infra/gcp-vision/**"), "infra/stacks/academorix/vision/**");
  assert.equal(mapTextPath("infra/figentra-ops/app-base"), "infra/modules/gcp/app-base");
  assert.equal(mapTextPath("infra/platform"), "infra/stacks/academorix/platform");
  assert.equal(mapTextPath("infra/gcp-bootstrap.sh"), "infra/bootstrap/gcp/bootstrap.sh");
  assert.equal(mapTextPath("infra/unknown/x"), "infra/unknown/x");
});

test("the inventory lists every resource and module address, following local module sources", () => {
  const root = tempRepo({
    "infra/stack/main.tf": 'resource "google_a" "one" {\n}\nmodule "m" {\n  source = "../mod"\n}\n',
    "infra/mod/main.tf": 'resource "google_b" "two" {\n}\ndata "google_c" "three" {\n}\n',
  });
  const tracked = ["infra/stack/main.tf", "infra/mod/main.tf"];
  assert.deepEqual(addressesOf(root, "infra/stack", tracked).sort(), [
    "google_a.one",
    "module.m",
    "module.m.data.google_c.three",
    "module.m.google_b.two",
  ]);
});
