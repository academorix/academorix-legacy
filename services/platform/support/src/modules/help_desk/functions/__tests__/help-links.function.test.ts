import { describe, expect, it } from "vitest";

import { helpLinks } from "../help-links.function";
import supportSettingDefs from "../../../support_chat/support_chat.settings";

const entries = [
  { id: "add-athletes", title: "Adding athletes", summary: null, href: null },
  { id: "own", title: "Own link", summary: "x", href: "https://academorix.com/legal/privacy" },
];

describe("in-app help links (ACA-2124)", () => {
  it("defaults the Help Centre address to empty", () => {
    expect(supportSettingDefs["support.helpCentre.url"].default).toBe("");
    expect(supportSettingDefs["support.helpCentre.url"].validate!("", { parent: null })).toBeNull();
  });

  it("sends no link and no article list while the address is empty", () => {
    const wire = helpLinks("", "en", "/people/athletes", entries);
    expect(wire).toEqual({
      route: "/people/athletes",
      articles: [],
      helpCentreUrl: "",
      searchUrl: "",
    });
    expect(JSON.stringify(wire)).not.toContain("help.academorix.com");
  });

  it("builds the links from the address once ops set it", () => {
    const wire = helpLinks("https://docs.example.test/", "ar", "/", entries);
    expect(wire.helpCentreUrl).toBe("https://docs.example.test/ar");
    expect(wire.searchUrl).toBe("https://docs.example.test/ar/search");
    expect(wire.articles.map((a) => a.url)).toEqual([
      "https://docs.example.test/ar/articles/add-athletes",
      "https://academorix.com/legal/privacy",
    ]);
  });
});
