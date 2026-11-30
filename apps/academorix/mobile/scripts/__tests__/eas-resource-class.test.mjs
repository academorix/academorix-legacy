import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { resourceClassErrors } from "../eas-resource-class.mjs";

const easJson = JSON.parse(readFileSync(new URL("../../eas.json", import.meta.url), "utf8"));

describe("resourceClassErrors (ACA-2868)", () => {
  it("accepts profiles with no resourceClass, default or medium", () => {
    expect(
      resourceClassErrors({
        build: {
          base: { env: {} },
          preview: { resourceClass: "default", android: { resourceClass: "medium" } },
          production: { ios: { resourceClass: "medium" }, android: {} },
        },
      }),
    ).toEqual([]);
  });

  it("flags a paid-only class on a profile", () => {
    expect(resourceClassErrors({ build: { production: { resourceClass: "large" } } })).toEqual([
      expect.stringContaining("build.production.resourceClass"),
    ]);
  });

  it("flags a paid-only class on the android and ios sections", () => {
    const errors = resourceClassErrors({
      build: {
        production: { android: { resourceClass: "large" } },
        staging: { ios: { resourceClass: "m-large" } },
      },
    });
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain("build.production.android.resourceClass");
    expect(errors[1]).toContain("build.staging.ios.resourceClass");
  });

  it("flags any value other than default or medium, including a non-string", () => {
    expect(resourceClassErrors({ build: { a: { resourceClass: "xlarge" } } })).toHaveLength(1);
    expect(resourceClassErrors({ build: { a: { resourceClass: "" } } })).toHaveLength(1);
    expect(resourceClassErrors({ build: { a: { resourceClass: null } } })).toHaveLength(1);
  });

  it("tolerates a file with no build profiles", () => {
    expect(resourceClassErrors({})).toEqual([]);
    expect(resourceClassErrors({ build: {} })).toEqual([]);
  });
});

describe("apps/academorix/mobile/eas.json (ACA-2868)", () => {
  it("has a build profile to check", () => {
    expect(Object.keys(easJson.build ?? {}).length).toBeGreaterThan(0);
  });

  it("asks for no paid-only resource class on any profile or platform", () => {
    expect(resourceClassErrors(easJson)).toEqual([]);
  });
});
