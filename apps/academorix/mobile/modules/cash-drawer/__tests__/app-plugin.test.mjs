// Academorix file contract:
// Purpose: tests of the `DeskCashDrawer` config plugin: the families it links, the Gradle properties it sets, the
//          https-only Maven repositories, the Sunmi service query added once, and the mods it registers.
// Boundary: test only; plain objects stand in for Expo's parsed files.
// Runtime: node (vitest)
// Governing contract: ACA-2792 wave h4; ADR 0052 (the cases of Stackra's plugin tests, see NOTICE).
import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const plugin = require("../app.plugin.js");

const { linkedVendors, setGradleProperties, addMavenRepositories, addPackageQuery, PROPERTY } =
  plugin;

describe("the DeskCashDrawer config plugin", () => {
  it("links the asked families once, in order, and refuses an unknown one", () => {
    expect(linkedVendors({ vendors: ["pax", "sunmi", "pax"] })).toEqual(["sunmi", "pax"]);
    expect(linkedVendors({})).toEqual([]);
    expect(() => linkedVendors({ vendors: ["epson"] })).toThrow('unknown vendor "epson"');
  });

  it("sets the vendors and a PAX coordinate as Gradle properties", () => {
    expect(
      setGradleProperties([], {
        [PROPERTY.vendors]: "pax",
        [PROPERTY.artifact("pax")]: "com.pax:neptune:1",
      }),
    ).toEqual([
      { type: "property", key: "academorix.cashDrawer.vendors", value: "pax" },
      { type: "property", key: "academorix.cashDrawer.paxArtifact", value: "com.pax:neptune:1" },
    ]);
  });

  it("adds https repositories once and refuses another scheme", () => {
    const gradle = "allprojects { repositories { google() } }";
    const once = addMavenRepositories(gradle, ["https://maven.pax.example"]);
    expect(addMavenRepositories(once, ["https://maven.pax.example"])).toBe(once);
    expect(() => addMavenRepositories(gradle, ["ftp://maven.pax.example"])).toThrow("is not https");
  });

  it("adds the Sunmi service query once and registers only the mods it needs", () => {
    const manifest = { manifest: { queries: [] } };
    addPackageQuery(manifest, "woyou.aidlservice.jiuiv5");
    addPackageQuery(manifest, "woyou.aidlservice.jiuiv5");
    expect(manifest.manifest.queries).toHaveLength(1);
    const sunmi = plugin({ name: "a", slug: "a" }, { vendors: ["sunmi"] });
    expect(Object.keys(sunmi.mods.android).sort()).toEqual(["gradleProperties", "manifest"]);
    const pax = plugin(
      { name: "a", slug: "a" },
      {
        vendors: ["pax"],
        android: {
          pax: { repository: "https://maven.pax.example", coordinate: "com.pax:neptune:1" },
        },
      },
    );
    expect(Object.keys(pax.mods.android).sort()).toEqual([
      "gradleProperties",
      "projectBuildGradle",
    ]);
  });
});
