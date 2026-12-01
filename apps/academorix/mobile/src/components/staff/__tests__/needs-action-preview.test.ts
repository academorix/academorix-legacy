import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("Needs action previews (F44, source contract)", () => {
  it("the compact list (Today and Inbox previews) renders its rows as previews", () => {
    expect(read("src/components/staff/needs-action-list.tsx")).toMatch(/preview=\{compact\}/);
  });

  it("the preview row reads its text from previewText, not the raw title and summary", () => {
    const src = read("src/components/staff/needs-action-list.tsx");
    expect(src).toMatch(/previewText\(item, kind\)/);
    expect(src).toMatch(/title=\{shown\.title\}/);
    expect(src).toMatch(/subtitle=\{shown\.subtitle\}/);
  });

  it("Today and Inbox use the compact list; the full screen does not", () => {
    expect(read("src/app/staff/(today)/index.tsx")).toMatch(
      /<NeedsActionList data=\{needs\} limit=\{3\} compact/,
    );
    expect(read("src/app/staff/(inbox)/inbox.tsx")).toMatch(
      /<NeedsActionList data=\{needs\} limit=\{3\} compact/,
    );
    expect(read("src/app/staff/(inbox)/needs-action.tsx")).not.toMatch(/compact/);
  });

  it("the inbox row passes the child's name through the safeguarding guard", () => {
    expect(read("src/components/notifications/notification-row.tsx")).toMatch(
      /previewChildName\(n\.category, childNameProp\)/,
    );
  });
});
