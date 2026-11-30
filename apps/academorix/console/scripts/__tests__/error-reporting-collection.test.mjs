import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * What crash reports may collect (ADR 0008): nothing. Sentry 11 replaced `sendDefaultPii` with
 * `dataCollection`, whose defaults collect user info, cookies, headers, bodies and query strings, so a
 * later upgrade or edit that drops the option would change what leaves the browser. Read from the
 * source (the module needs Vite's `import.meta.env` and cannot load under plain Node).
 */
const src = readFileSync(
  new URL("../../src/functions/error-reporting.function.ts", import.meta.url),
  "utf8",
);

describe("what crash reports collect (ADR 0008)", () => {
  it("NO_DATA_COLLECTION switches every Sentry 11 data option off", () => {
    const block = src.match(/export const NO_DATA_COLLECTION = \{([^}]*)\}/)?.[1] ?? "";
    const entries = Object.fromEntries(
      block
        .split(",")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => l.split(/:\s*/)),
    );
    assert.deepEqual(entries, {
      userInfo: "false",
      cookies: "false",
      httpHeaders: "false",
      httpBodies: "[]",
      urlQueryParams: "false",
    });
  });

  it("hands exactly that to init, with no tracing and no replay", () => {
    const init = src.slice(src.indexOf("s.init({"));
    assert.match(init, /dataCollection:\s*NO_DATA_COLLECTION/);
    assert.match(init, /tracesSampleRate:\s*0/);
    assert.doesNotMatch(init, /replay/i);
  });
});
