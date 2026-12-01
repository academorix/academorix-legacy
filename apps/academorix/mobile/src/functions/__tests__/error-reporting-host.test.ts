import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
 * Error reporting goes to whichever Sentry-compatible server the DSN names (GlitchTip at
 * errors.figentra.com, Figentra Errors, apps/academorix/docs/src/internal/runbooks/glitchtip-errors.md): the build never hard-codes a host.
 * The source-map upload takes its server from SENTRY_URL; the SDK keeps the no-personal-data rules.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("error reporting host (GlitchTip-ready)", () => {
  it("the native build's source-map upload takes SENTRY_URL, never a fixed sentry.io", () => {
    const config = read("../../../app.config.ts");
    expect(config).not.toMatch(/https:\/\/sentry\.io/);
    expect(config).toContain("env.SENTRY_URL");
  });

  it("the SDK reads only the DSN and keeps sendDefaultPii off", () => {
    const sdk = read("../error-reporting.function.ts");
    expect(sdk).not.toMatch(/sentry\.io/);
    expect(sdk).toContain("EXPO_PUBLIC_SENTRY_DSN");
    expect(sdk).toMatch(/sendDefaultPii:\s*false/);
  });

  it("collects no personal data: no screenshot, no view hierarchy, no replay, no tracing (ADR 0008)", () => {
    const init = read("../error-reporting.function.ts");
    const options = init.slice(init.indexOf("Sentry.init({"));
    expect(options).toMatch(/sendDefaultPii:\s*false/);
    expect(options).toMatch(/attachScreenshot:\s*false/);
    expect(options).toMatch(/attachViewHierarchy:\s*false/);
    expect(options).not.toMatch(/replay/i);
    expect(options).not.toMatch(/tracesSampleRate:\s*[1-9]|enableTracing:\s*true/);
  });

  it("every navigation breadcrumb goes through the scrub, never as it came (ACA-2952 gap G2)", () => {
    const init = read("../error-reporting.function.ts");
    const options = init.slice(
      init.indexOf("Sentry.init({"),
      init.indexOf("});", init.indexOf("Sentry.init({")),
    );
    expect(options).toMatch(/beforeBreadcrumb:\s*keptBreadcrumb/);
    expect(init).toMatch(
      /b\.category === "navigation" \|\| b\.category === "passkey" \? scrubBreadcrumb\(b\) : null/,
    );
    expect(init).not.toMatch(/category === "navigation" \? b :/);
  });
});
