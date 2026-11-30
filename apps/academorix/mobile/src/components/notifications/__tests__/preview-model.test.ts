import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { previewChildName } from "../preview-model";

describe("previewChildName (F44)", () => {
  it("never joins a child's name to a safeguarding row", () => {
    expect(previewChildName("safeguarding", "Sara")).toBeNull();
  });

  it("keeps the recipient's own child's first name on other rows", () => {
    expect(previewChildName("schedule", "Sara")).toBe("Sara");
    expect(previewChildName("payments", "Sara")).toBe("Sara");
  });

  it("has nothing to show without a name", () => {
    expect(previewChildName("schedule", null)).toBeNull();
    expect(previewChildName("schedule", undefined)).toBeNull();
    expect(previewChildName("schedule", "")).toBeNull();
  });
});

// MB-16 (the lead: yes, as written): the child's first-name pill shows on every non-safeguarding row,
// and the safeguarding rule is applied in ONE place that both the pill and the spoken line go through.
describe("the notification row's child pill (MB-16, F44)", () => {
  const row = readFileSync(new URL("../notification-row.tsx", import.meta.url), "utf8");

  it("reads the name only through previewChildName, for the pill and the spoken label alike", () => {
    expect(row).toContain("previewChildName(n.category, childNameProp)");
    // The pill and the "about ..." line use the filtered name, never the raw prop.
    expect(row).toContain("{childName ? <Pill label={childName} rowHeight /> : null}");
    expect(row).toContain('t("mobile.notifications.row.about", { name: childName })');
    expect(row).not.toMatch(/label=\{childNameProp\}/);
  });

  it("is only a first name from the recipient's own list of children (the inbox builds the map)", () => {
    const inbox = readFileSync(
      new URL("../../../../app/notifications/index.tsx", import.meta.url),
      "utf8",
    );
    expect(inbox).toContain("childNames.get(n.athleteId)");
  });

  it("covers every category the server sends except safeguarding", () => {
    for (const category of ["schedule", "payments", "documents", "messages", "announcements"]) {
      expect(previewChildName(category, "Sara")).toBe("Sara");
    }
    expect(previewChildName("safeguarding", "Sara")).toBeNull();
  });
});
