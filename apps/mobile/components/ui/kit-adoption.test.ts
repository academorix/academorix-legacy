import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

// FS-3 (frontend sweep): screens use the kit's field and toggle rows, not their own copies.
describe("kit adoption (FS-3)", () => {
  const FIELDS = [
    "../../app/staff/(desk)/register.tsx",
    "../../app/front-desk/credentials.tsx",
    "../onboarding/arrival-steps.tsx",
  ];
  it("labelled text fields are the kit's FormField, not a hand-built TextField", () => {
    for (const f of FIELDS) {
      const s = read(f);
      expect(s, f).toContain("<FormField");
      expect(s, f).not.toContain("<TextField");
    }
  });

  const TOGGLES = ["../../app/community/compose.tsx", "../../app/match/[fixtureId]/live.tsx"];
  it("a toggle row with a title and a hint is the kit's SwitchRow", () => {
    for (const f of TOGGLES) expect(read(f), f).toContain("<SwitchRow");
  });
});

describe("desk registration next steps (spec 054 8.5)", () => {
  it("after a registration the screen offers payment, the console and the desk, and does not just go back", () => {
    const s = read("../../app/staff/(desk)/register.tsx");
    expect(s).toContain("setRegistered(result)");
    expect(s).toContain('testID="desk.register.takePayment"');
    expect(s).toContain("<OpenInConsoleRow");
    expect(s).toContain('testID="desk.register.toDesk"');
    // The payment offer needs the first invoice and the server-granted permission.
    expect(s).toContain("invoice && canPay");
    // The registration's own success path no longer closes the screen.
    expect(s.slice(s.indexOf("onSuccess:"), s.indexOf("onError:"))).not.toContain("router.back()");
  });
});
