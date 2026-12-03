// Academorix file contract:
// Purpose: proves the console lists the Vision home (ACA-2830) only while the server says venue cameras are on for the
// academy, and that no other page depends on an academy switch.
// Runtime: node --test (pure)

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { switchedOn } from "../switched-pages";

describe("pages an academy switch decides", () => {
  it("lists the Vision home only while cameras are on", () => {
    // `/vision/cameras` is the venue cameras page (Vision's, since Venue took the `/venue` prefix, ACA-2653 R3).
    for (const path of [
      "/vision",
      "/vision/",
      "/vision?tab=cameras",
      "/vision/anything",
      "/vision/cameras",
    ]) {
      assert.equal(switchedOn(path, { cameras: true }), true, path);
      assert.equal(switchedOn(path, { cameras: false }), false, path);
    }
  });

  it("leaves every other page to roles and module flags", () => {
    for (const path of [
      "/",
      "/venue",
      "/venue/wall",
      "/visions",
      "/competition/video/highlights",
    ]) {
      assert.equal(switchedOn(path, { cameras: false }), true, path);
      assert.equal(switchedOn(path, { cameras: true }), true, path);
    }
  });
});
