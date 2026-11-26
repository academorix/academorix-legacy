import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("Needs action previews (F44, source contract)", () => {
  it("the row has a preview mode that reads its text from previewText, not the raw title and summary", () => {
    const src = read("components/staff/needs-action-list.tsx");
    expect(src).toMatch(/preview = false/);
    expect(src).toMatch(/previewText\(item, kind\)/);
    expect(src).toMatch(/\{shown\.title\}/);
    expect(src).toMatch(/\{shown\.subtitle\}/);
  });

  it("the full Needs action screen is a deliberate screen and shows everything", () => {
    expect(read("app/staff/(inbox)/needs-action.tsx")).not.toMatch(/preview/);
  });

  it("the inbox row passes the child's name through the safeguarding guard", () => {
    expect(read("components/notifications/notification-row.tsx")).toMatch(
      /previewChildName\(n\.category, childNameProp\)/,
    );
  });
});
