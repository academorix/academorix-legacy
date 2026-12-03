import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PLATFORM_SUFFIXES as SOURCE } from "@academorix/domain";
import { PLATFORM_SUFFIXES as PAGES } from "@academorix/tenancy/host";

import { isCustomHost, PLATFORM_SUFFIXES as WORKER } from "../../worker/custom-host";

/*
 * The console Worker cannot import a workspace package into its bundle, so it keeps its own list of the hosts that
 * are ours; every page of every product app reads the one in `@academorix/tenancy/host` (ACA-2653 R2). The two
 * must be the same list, or a custom domain would be told apart differently by the Worker and by the page.
 */
describe("custom-domain host list", () => {
  it("is the same in the Worker and in the shared package", () => {
    assert.deepEqual([...WORKER], [...PAGES]);
  });

  it("the Worker's copy equals the one source of truth in @academorix/domain (ACA-3137 FLAG 9)", () => {
    assert.deepEqual([...WORKER], [...SOURCE]);
    for (const suffix of SOURCE)
      for (const host of [suffix, `falcons.${suffix}`])
        assert.equal(isCustomHost(host), false, host);
  });
});
