import { describe, expect, it } from "vitest";

import { workspaceSlugOf } from "./academy-address";

describe("workspaceSlugOf", () => {
  it("reads a slug, a tenant host, a full address or a ?workspace= link", () => {
    expect(workspaceSlugOf(" Kouta ")).toBe("kouta");
    expect(workspaceSlugOf("kouta.academorix.com")).toBe("kouta");
    expect(workspaceSlugOf("https://kouta-sandbox.academorix.com/sign-in?x=1")).toBe(
      "kouta-sandbox",
    );
    expect(workspaceSlugOf("https://app.academorix.com/?workspace=kouta")).toBe("kouta");
  });
  it("refuses platform hosts, other domains and malformed slugs", () => {
    expect(workspaceSlugOf("")).toBeNull();
    expect(workspaceSlugOf("app.academorix.com")).toBeNull();
    expect(workspaceSlugOf("kouta.console.academorix.com")).toBeNull();
    expect(workspaceSlugOf("example.com")).toBeNull();
    expect(workspaceSlugOf("-kouta")).toBeNull();
    expect(workspaceSlugOf("kou ta")).toBeNull();
  });
});
