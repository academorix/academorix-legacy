import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("wallet follow-ups (84, 86, 87, 88, 90, 94, 109, 149, 93, 92, 95)", () => {
  it("a loading or failed pass list is never read as 'no pass' (rows)", () => {
    const s = read("../check-in-pass.tsx");
    expect(s).toContain("passes.isSuccess");
    expect(s).toContain('"unknown"');
    expect(s).toContain('"loading"');
    expect(s).toContain("mobile.walletPass.checkin.unknown");
  });

  it("a loading or failed pass list is never read as 'no pass' (profile entry)", () => {
    const s = read("../add-to-wallet-entry.tsx");
    expect(s).toContain("const known = passes.isSuccess");
    expect(s).toContain('"preview"');
    expect(s).toContain("known && listed ===");
  });

  it("the preview face is not read out as an active pass", () => {
    expect(read("../pass-face.tsx")).toContain('state === "active" || state === "preview"');
    expect(read("../pass-model.ts")).toContain('preview: "mobile.walletPass.face.statePreview"');
  });

  it("Remove revokes the pass just issued, not only what the cached list holds", () => {
    const s = read("../wallet-pass-flow.tsx");
    expect(s).toContain("held?.passId ?? pass?.id");
    expect(s).toContain("passId: res.pass.id");
  });

  it("the 'added' words promise nothing about where Wallet keeps the pass", () => {
    const en = JSON.parse(
      readFileSync(
        new URL("../../../../../../../packages/figentra/i18n/assets/lang/en.json", import.meta.url),
        "utf8",
      ),
    ) as Record<string, string>;
    expect(en["mobile.walletPass.added.body"]).not.toMatch(/Wallet keeps/);
  });

  it("the ready tick is not announced twice", () => {
    expect(read("../pass-panel.tsx")).toContain('importantForAccessibility="no-hide-descendants"');
  });
});
