import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { NOTICE_HOMES } from "./notice-homes";

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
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

  it("security and money notices stay visible: not in the one-at-a-time group", () => {
    const host = read("shell/strip-host.tsx");
    const quiet = host.slice(host.indexOf('data-slot="strip-quiet"'));
    for (const n of ["FactorBanner", "PlanBanner", "OpenInApp"])
      assert.ok(!mounts(quiet, n), `${n} sits in the one-at-a-time group`);
    assert.ok(host.indexOf("<FactorBanner") < host.indexOf('data-slot="strip-quiet"'));
    assert.ok(host.indexOf("<PlanBanner") < host.indexOf('data-slot="strip-quiet"'));
  });
});
