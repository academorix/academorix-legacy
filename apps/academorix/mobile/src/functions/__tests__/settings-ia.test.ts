import { SETTINGS_FORM, SETTINGS_PAGES } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { SETTINGS_GROUP_SECTION, groupsInSection } from "../settings-ia.function";

const userGroups = SETTINGS_PAGES.flatMap((p) => p.groups)
  .filter((g) =>
    g.keys.some((k) => {
      const m = SETTINGS_FORM[k];
      return (m.scopes as readonly string[]).includes("user") && !m.operatorOnly;
    }),
  )
  .map((g) => g.id);

describe("mobile Settings IA (spec 057 V.22)", () => {
  it("places every group with user-scope keys in a section", () => {
    // A new spec 049 group must be placed, or its keys would vanish from mobile Settings.
    expect(userGroups.filter((id) => !SETTINGS_GROUP_SECTION[id])).toEqual([]);
  });

  it("shows persona groups only to their personas", () => {
    expect(groupsInSection(userGroups, "persona", "family")).toEqual(["autopay", "receipts"]);
    expect(groupsInSection(userGroups, "persona", "staff")).toEqual(["desk"]);
    expect(groupsInSection(userGroups, "persona", "coach")).toEqual([
      "coaching",
      "attendance",
      "calendar",
    ]);
    // No support chat consent: the chat it agreed to was declined on 23 Nov 2026 (ACA-2884).
    expect(groupsInSection(userGroups, "privacy", "athlete")).toEqual(["analytics", "profile"]);
    expect(groupsInSection(userGroups, "privacy", "family")).toEqual(["analytics"]);
    expect(groupsInSection(userGroups, "privacy", "staff")).toEqual(["analytics", "websitePhoto"]);
    expect(groupsInSection(userGroups, "persona", null)).toEqual([]);
    // The staff photo notice's acknowledgement (ACA-683) is staff-only and never a privacy row.
    expect(groupsInSection(userGroups, "account", "staff")).toEqual(["website", "staffPhotos"]);
    expect(groupsInSection(userGroups, "account", "family")).toEqual([]);
  });

  it("keeps language and region together", () => {
    expect(groupsInSection(userGroups, "language", "coach")).toEqual(["language", "formats"]);
  });
});

describe("the keep-messages-longer switch (ui.md 5g.8, ACA-1962)", () => {
  it("its group sits in the appearance section for every persona", () => {
    expect(SETTINGS_GROUP_SECTION.accessibility).toEqual({ section: "appearance" });
    for (const persona of ["family", "athlete", "coach", "staff"] as const)
      expect(groupsInSection(["accessibility"], "appearance", persona)).toEqual(["accessibility"]);
  });
});
