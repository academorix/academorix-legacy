import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { NOTICE_HOMES } from "../notice-homes";

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const mounts = (src: string, tag: string) => new RegExp(`<${tag}[\\s/>]`).test(src);

describe("each of the nine banners has exactly one new home", () => {
  const names = Object.keys(NOTICE_HOMES);

  it("covers the nine banners of the old shell", () => {
    assert.deepEqual([...names].sort(), [
      "AcademyNotice",
      "AppBanner",
      "FactorBanner",
      "OpenInApp",
      "PlanBanner",
      "SampleBanner",
      "SandboxBanner",
      "SetupBanner",
      "VatBanner",
    ]);
  });

  // Every file that may mount a notice in the new frame.
  const frame = [
    "shell/console-shell-v2.tsx",
    "shell/strip-host.tsx",
    "shell/top-bar.tsx",
    "page-info/setup-chip.tsx",
    "page-info/page-info-card.tsx",
    "page-title.tsx",
  ];

  for (const [name, entry] of Object.entries(NOTICE_HOMES)) {
    it(`${name} is mounted in ${entry.file} and nowhere else in the frame`, () => {
      const where = frame.filter((f) => mounts(read(f), entry.mount));
      assert.deepEqual(where, [entry.file]);
    });
  }

  it("the frame no longer stacks banners above the content", () => {
    const shell = read("shell/console-shell-v2.tsx");
    for (const n of names) assert.ok(!mounts(shell, n), `${n} is still in the content area`);
  });

  it("one slot for every app-strip banner: the host draws only the decided one", () => {
    const host = read("shell/strip-host.tsx");
    // No stack and no one-at-a-time group by CSS: the slot holds one banner, chosen by severity.
    assert.ok(!host.includes("strip-quiet"), "a stacked group is back in the strip");
    assert.ok(host.includes('data-slot="app-strip"'));
    const choice = host.slice(host.indexOf("function StripBanner("));
    const strip = Object.values(NOTICE_HOMES).filter((e) => e.home === "app-strip");
    for (const e of strip)
      assert.ok(mounts(choice, e.mount), `${e.mount} is drawn outside the slot's one choice`);
    const before = host.slice(0, host.indexOf("function StripBanner("));
    for (const e of strip)
      assert.ok(!mounts(before, e.mount), `${e.mount} is drawn beside the slot, not in it`);
  });
});
