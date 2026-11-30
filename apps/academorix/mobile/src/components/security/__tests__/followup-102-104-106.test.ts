import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/* Follow-ups 102, 104, 106 (lead's review of the sign-in pieces). */
const src = (p: string) => readFileSync(resolve(__dirname, "..", "..", "..", "..", p), "utf8");

describe("sign-in and settings follow-ups", () => {
  it("102: the identity check's start button says it opens outside the app", () => {
    expect(src("src/app/security/identity-checks.tsx")).toContain(
      't("mobile.kit.external.opens", { label: `${label}: ${purpose}` })',
    );
  });

  it("104: the academy rows keep `disabled` in their accessibility state", () => {
    expect(src("src/components/settings/academy-list.tsx")).toContain(
      "accessibilityState={{ selected: current, busy, disabled: switching }}",
    );
  });

  it("106: a failed or loading two-step status reads Unknown, not Off", () => {
    const s = src("src/app/security/two-factor.tsx");
    expect(s).toContain('t("mobile.security.status.unknown")');
    expect(s).toContain("<Pill label={statusWord}");
  });
});
