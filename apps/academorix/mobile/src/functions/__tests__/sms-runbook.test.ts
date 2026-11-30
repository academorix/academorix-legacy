import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..", "..", "..", "..");

describe("phone sign-in code length (M1)", () => {
  it("the SMS runbook says the Verify service's code length must be 6", () => {
    const runbook = readFileSync(
      join(
        ROOT,
        "apps",
        "academorix",
        "docs",
        "src",
        "internal",
        "runbooks",
        "integrations-and-secrets.md",
      ),
      "utf8",
    );
    expect(runbook).toContain("Verify service's code length must be 6");
  });

  it("the app's code step is six cells", () => {
    const screen = readFileSync(
      join(ROOT, "apps", "academorix", "mobile", "src", "app", "phone-sign-in.tsx"),
      "utf8",
    );
    expect(screen).toMatch(/\b6\b|\bSIX\b|length=\{6\}/);
  });
});
