import { describe, expect, it } from "vitest";

import { aiProviderNeedsCheck, aiProviderStatusKind } from "../ai-provider-status";

describe("the provider status Settings → AI shows", () => {
  it("is ready only after a call or check that worked", () => {
    expect(aiProviderStatusKind({ configured: true, modelStatus: "callable" })).toBe("ready");
  });

  it("a secret that is merely set, with nothing recorded, is not checked yet (never ready)", () => {
    expect(aiProviderStatusKind({ configured: true, modelStatus: "unknown" })).toBe("not_checked");
    expect(aiProviderStatusKind({ configured: true, modelStatus: "something new" })).toBe(
      "not_checked",
    );
  });

  it("recorded failures say which: the key, the credit, the model", () => {
    expect(aiProviderStatusKind({ configured: true, modelStatus: "key_rejected" })).toBe(
      "key_rejected",
    );
    expect(aiProviderStatusKind({ configured: true, modelStatus: "no_credit" })).toBe("no_credit");
    expect(aiProviderStatusKind({ configured: true, modelStatus: "not_callable" })).toBe(
      "model_unavailable",
    );
  });

  it("no secret wins over any recorded status", () => {
    for (const modelStatus of ["callable", "unknown", "key_rejected"])
      expect(aiProviderStatusKind({ configured: false, modelStatus })).toBe("not_configured");
  });

  it("offers a check unless it is ready or has no secret", () => {
    expect(aiProviderNeedsCheck("not_checked")).toBe(true);
    expect(aiProviderNeedsCheck("key_rejected")).toBe(true);
    expect(aiProviderNeedsCheck("ready")).toBe(false);
    expect(aiProviderNeedsCheck("not_configured")).toBe(false);
  });
});
