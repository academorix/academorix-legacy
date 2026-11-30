import { describe, expect, it } from "vitest";

import { deviceQaAppGradle } from "../../app.config";

// The shape of the prebuilt android/app/build.gradle around defaultConfig (Expo template).
const TEMPLATE = `apply plugin: "com.android.application"

android {
    ndkVersion rootProject.ext.ndkVersion
    namespace 'app.academorix.mobile'
    defaultConfig {
        applicationId 'app.academorix.mobile'
        minSdkVersion rootProject.ext.minSdkVersion
    }
}

dependencies {
    implementation("com.facebook.react:react-android")
}
`;

describe("deviceQaAppGradle (ACA-75)", () => {
  it("adds the release test build type, the runner and the audit's test dependencies", () => {
    const out = deviceQaAppGradle(TEMPLATE);
    expect(out).toContain(
      `    testBuildType "release"\n    defaultConfig {\n        testInstrumentationRunner "androidx.test.runner.AndroidJUnitRunner"\n        applicationId 'app.academorix.mobile'`,
    );
    expect(out).toContain(
      `androidTestImplementation "com.google.android.apps.common.testing.accessibility.framework:accessibility-test-framework:4.1.1"`,
    );
    expect(out).toContain(
      `androidTestImplementation "androidx.test.uiautomator:uiautomator:2.3.0"`,
    );
    // The app's own dependencies are untouched.
    expect(out).toContain(`implementation("com.facebook.react:react-android")`);
  });

  it("is idempotent, so a second prebuild does not stack the changes", () => {
    const once = deviceQaAppGradle(TEMPLATE);
    expect(deviceQaAppGradle(once)).toBe(once);
    expect(once.match(/testBuildType/g)).toHaveLength(1);
  });

  it("refuses a build.gradle without a defaultConfig block", () => {
    expect(() => deviceQaAppGradle("android {\n}\n")).toThrow(/no defaultConfig/);
  });
});
