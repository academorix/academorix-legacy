import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CLAIMS_READ_CAP,
  CONFIRM_POLL_MAX,
  CONFIRM_POLL_MS,
  ME_CLAIMS_SHOWN,
} from "../interface-constants.constant";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

// MB-13: interface timing and list lengths live in one named file, never as settings.
describe("interface constants", () => {
  it("hold the values the screens were built with", () => {
    expect(CONFIRM_POLL_MS).toBe(5_000);
    expect(CONFIRM_POLL_MAX).toBe(24);
    expect(ME_CLAIMS_SHOWN).toBe(3);
    expect(CLAIMS_READ_CAP).toBe(500);
  });

  it("are defined once: the screens import them, nobody redefines them", () => {
    expect(read("../../components/commerce/receipt-status-model.ts")).not.toMatch(
      /export const CONFIRM_POLL/,
    );
    const claims = read("../../components/staff/me-claims.tsx");
    expect(claims).not.toMatch(/const (SHOWN|CLAIMS_READ_CAP) =/);
    expect(claims).toContain('from "@/src/constants/interface-constants.constant"');
  });
});

// iPad all-orientation (the lead's YES): the iPad lists all four, the phone stays portrait, and the
// iOS infoPlist is declared once (a repeated JSON key silently drops the earlier block).
describe("app.json orientation", () => {
  const raw = read("../../../app.json");
  const expo = JSON.parse(raw).expo as {
    orientation: string;
    ios: { supportsTablet: boolean; infoPlist: Record<string, unknown> };
  };

  it("lets the iPad rotate to every orientation and keeps phones in portrait", () => {
    expect(expo.orientation).toBe("portrait");
    expect(expo.ios.supportsTablet).toBe(true);
    expect(expo.ios.infoPlist["UISupportedInterfaceOrientations~ipad"]).toEqual([
      "UIInterfaceOrientationPortrait",
      "UIInterfaceOrientationPortraitUpsideDown",
      "UIInterfaceOrientationLandscapeLeft",
      "UIInterfaceOrientationLandscapeRight",
    ]);
  });

  it("declares the iOS infoPlist once", () => {
    expect(raw.match(/"infoPlist"\s*:/g)).toHaveLength(1);
  });
});
