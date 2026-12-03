// Academorix file contract:
// Purpose: the self-host marker the CDK app sets on the app container (`SELFHOST_MARKER`) has ONE definition (ACA-3982 wave r3, CTO 3 Dec): the region model's import-free packages/academorix/domain selfhost-marker.ts, the same constants the backend's readers and boot check decide with; config.ts writes neither the name nor the value itself, and academorix-up passes exactly that pair.
// Boundary: reads committed files and the two modules; synth-free, no AWS call.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: Linear ACA-3982; infra/selfhost/src/config.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  isSelfhostMarker,
  SELFHOST_MARKER_NAME,
  SELFHOST_MARKER_VALUE,
} from "../../../../packages/academorix/domain/src/core/platform/selfhost-marker.ts";
import { SELFHOST_MARKER } from "../config.ts";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("the self-host marker: one definition (ACA-3982 r3)", () => {
  it("is the region model's name and value", () => {
    assert.deepEqual(SELFHOST_MARKER, { name: SELFHOST_MARKER_NAME, value: SELFHOST_MARKER_VALUE });
    assert.deepEqual(SELFHOST_MARKER, { name: "ACADEMORIX_SELFHOST", value: "1" });
    assert.equal(isSelfhostMarker(SELFHOST_MARKER.value), true);
  });

  it("config.ts writes neither the name nor the value itself", () => {
    const config = read("src/config.ts");
    assert.doesNotMatch(config, /["'`]ACADEMORIX_SELFHOST["'`]/);
    assert.doesNotMatch(config, /SELFHOST_MARKER\s*=\s*\{\s*name:\s*["'`]/);
    assert.match(
      config,
      /from "\.\.\/\.\.\/\.\.\/packages\/academorix\/domain\/src\/core\/platform\/selfhost-marker\.ts"/,
    );
  });

  it("academorix-up runs the app with exactly that pair", () => {
    assert.match(
      read("src/app-stack.ts"),
      /-e \$\{SELFHOST_MARKER\.name\}=\$\{SELFHOST_MARKER\.value\}/,
    );
  });
});
