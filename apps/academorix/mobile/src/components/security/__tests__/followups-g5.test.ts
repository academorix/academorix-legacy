import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("sign-in and consent follow-ups (16, 18, 33, 103, 105, 107)", () => {
  it("the Photos dialog reads the owner's versioned words, never the generic ones (16, 18)", () => {
    const s = read("../../../../app/safety/consents/[athleteId].tsx");
    expect(s).toContain('const photo = kind === "photo"');
    expect(s).toContain("mobile.cardPhoto.agreeBody");
    expect(s).toContain("mobile.cardPhoto.withdrawBody");
    expect(s).toContain("mobile.cardPhoto.agreeTitle");
  });

  it("a refused sign-out of a device re-reads the session list (33)", () => {
    const s = read("../device-list.tsx");
    expect(s).toMatch(/const failed = \(e: unknown\) => \{[\s\S]*?void changed\(\);/);
  });

  it("adding a passkey is one registration at a time (103)", () => {
    const s = read("../../../../app/security/passkeys.tsx");
    expect(s).toContain("if (adding.current) return;");
    expect(s).toContain("adding.current = false;");
  });

  it("the forgot-password sheet is reachable signed in, for 'Set a password' (105, 107)", () => {
    const s = read("../../../../app/_layout.tsx");
    const guard = s.indexOf("<Stack.Protected guard={!signedIn}>");
    const sheet = s.indexOf('["forgot-password"');
    expect(sheet).toBeGreaterThan(-1);
    expect(sheet).toBeLessThan(guard);
  });
});

describe("account deletion is one request (R4 review)", () => {
  it("a ref and a submitted state shut the button from the press until sign-out", () => {
    const s = read("../../../../app/account-deletion.tsx");
    expect(s).toContain("inFlight.current");
    expect(s).toContain("setSubmitted(true)");
    expect(s).toContain("isDeleting = deletionMutation.isPending || submitted");
    // A failed sign-out is caught; the redirect still happens.
    expect(s).toMatch(
      /await signOut\(\);\s*\} catch \{[\s\S]*?\} finally \{\s*router\.replace\("\/sign-in"\)/,
    );
  });
});
