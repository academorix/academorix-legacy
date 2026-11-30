import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { deskRowPhoto } from "../desk-board.function";

const read = (rel: string) => readFileSync(resolve(__dirname, "..", "..", "..", rel), "utf8");

describe("front-desk roster photo (M7: no photo without consent, memory only)", () => {
  const url = "https://files.example/athlete.jpg?sig=1";

  it("shows no photo when the row carries no consent flag", () => {
    expect(deskRowPhoto({ photoUrl: url })).toBeNull();
  });

  it("shows no photo when consent is off", () => {
    expect(deskRowPhoto({ photoUrl: url, photoConsent: false })).toBeNull();
  });

  it("shows the photo only when the server states consent and a photo exists", () => {
    expect(deskRowPhoto({ photoUrl: url, photoConsent: true })).toBe(url);
    expect(deskRowPhoto({ photoUrl: null, photoConsent: true })).toBeNull();
  });

  it("the row passes the consent-gated photo with the memory-only policy", () => {
    const src = read("src/components/front-desk/desk-arrival-row.tsx");
    expect(src).toContain("photoUrl={deskRowPhoto(a)}");
    expect(src).toContain('photoCachePolicy="memory"');
    expect(src).not.toContain("photoUrl={a.photoUrl}");
  });

  it("the face hands the policy to the athlete avatar", () => {
    const src = read("src/components/ui/staff-avatar.tsx");
    expect(src).toContain("photoCachePolicy={photoCachePolicy}");
  });
});
