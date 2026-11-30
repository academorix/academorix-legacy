import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Verdict M14 (rule 4): a failed invite answer is surfaced through the one failure path, which shows
// the server's message and maps "aborted" to the changed-meanwhile text. Source test.

const src = readFileSync(
  join(__dirname, "..", "..", "..", "src", "app", "join", "[token].tsx"),
  "utf8",
);

describe("invite failure toast", () => {
  it("goes through toastFailure with the error", () => {
    expect(src).toMatch(/import \{ toastFailure \} from "@\/src\/components\/commerce\/feedback"/);
    expect(src).toMatch(
      /const onError = \(e: unknown\) => toastFailure\(toast, t\("mobile\.join\.failed"\), e\)/,
    );
  });

  it("accept and decline both hand the error on", () => {
    expect(src).toMatch(/accept\.mutate\([\s\S]*?\n\s+onError,\n/);
    expect(src).toMatch(
      /decline\.mutate\(\{ id \}, \{ onSuccess: \(\) => router\.replace\("\/"\), onError \}\)/,
    );
  });

  it("never shows its own danger toast", () => {
    expect(src).not.toMatch(/toast\.show\(/);
  });
});
