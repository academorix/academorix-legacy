import assert from "node:assert/strict";
import { test } from "node:test";

import { desktopRowShown } from "../app-promo.function.ts";
import { desktopInstallerPublished } from "../landing.function.ts";

test("the desktop row shows only for a published installer, outside the desktop app", () => {
  assert.equal(desktopRowShown({ inDesktopApp: false, installerPublished: true }), true);
  assert.equal(desktopRowShown({ inDesktopApp: true, installerPublished: true }), false);
  assert.equal(desktopRowShown({ inDesktopApp: false, installerPublished: false }), false);
  assert.equal(desktopRowShown({ inDesktopApp: true, installerPublished: false }), false);
});

test("an unconfigured build has no published installer", () => {
  assert.equal(desktopInstallerPublished(), false);
});
