import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/*
 * Owner rule (2 Dec): every feature is on from day one, so the notification preferences screen
 * never tells a member a channel is "coming later" (ACA-3896). The screen lists the channels the
 * server marks available and says nothing about the rest. Checked from the file itself.
 */
const SCREEN = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "app",
  "notifications",
  "preferences.tsx",
);

describe("notification preferences screen", () => {
  const source = readFileSync(SCREEN, "utf8");

  it("shows no 'coming later' note for unavailable channels", () => {
    expect(source).not.toContain("prefs.comingLater");
    expect(source).not.toContain("prefs.listAnd");
  });

  it("still lists only the channels the server marks available", () => {
    expect(source).toContain("view.channels.filter((c) => c.available)");
  });
});
