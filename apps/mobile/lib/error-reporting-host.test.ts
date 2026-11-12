import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
 * Error reporting goes to whichever Sentry-compatible server the DSN names (GlitchTip at
 * errors.academorix.com, docs/runbooks/glitchtip-errors.md): the build never hard-codes a host.
 * The source-map upload takes its server from SENTRY_URL; the SDK keeps the no-personal-data rules.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("error reporting host (GlitchTip-ready)", () => {
  it("the native build's source-map upload takes SENTRY_URL, never a fixed sentry.io", () => {
    const config = read("../app.config.ts");
    expect(config).not.toMatch(/https:\/\/sentry\.io/);
    expect(config).toContain("env.SENTRY_URL");
  });

  it("the SDK reads only the DSN and keeps sendDefaultPii off", () => {
    const sdk = read("./error-reporting.ts");
    expect(sdk).not.toMatch(/sentry\.io/);
    expect(sdk).toContain("EXPO_PUBLIC_SENTRY_DSN");
    expect(sdk).toMatch(/sendDefaultPii:\s*false/);
  });
});
