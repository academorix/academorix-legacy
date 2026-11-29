import { describe, expect, it } from "vitest";

import { REQUIRED_OPTIONS, checkFamiliesSdks } from "../families-sdks.mjs";

const goodSources = Object.fromEntries(
  Object.entries(REQUIRED_OPTIONS).map(([f, opts]) => [f, opts.join(",\n")]),
);

describe("checkFamiliesSdks", () => {
  it("passes the shipped SDK set with the child-safe options", () => {
    const deps = ["@sentry/react-native", "posthog-react-native", "@stripe/stripe-react-native"];
    expect(checkFamiliesSdks({ deps, sources: goodSources })).toEqual([]);
  });

  it("rejects ads, attribution and device-id SDKs", () => {
    const deps = [
      "react-native-google-mobile-ads",
      "react-native-appsflyer",
      "react-native-device-info",
    ];
    expect(checkFamiliesSdks({ deps, sources: goodSources })).toHaveLength(3);
  });

  it("rejects a dropped option and a missing file", () => {
    const sources = {
      ...goodSources,
      "lib/error-reporting.ts": "sendDefaultPii: true",
      "lib/analytics.tsx": undefined,
    };
    const errors = checkFamiliesSdks({ deps: [], sources });
    expect(errors).toContain("lib/error-reporting.ts must keep `sendDefaultPii: false`");
    expect(errors).toContain("lib/analytics.tsx not found");
  });
});
