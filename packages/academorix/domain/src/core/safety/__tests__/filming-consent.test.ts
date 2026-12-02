import { describe, expect, it } from "vitest";

import {
  consentTextVersion,
  filmingGranted,
  videoAnalysisGranted,
  type ConsentCenterKind,
  type ConsentEntry,
} from "../consent";

/* Venue cameras (ACA-2830): who may be in a camera recording at all (the consent gate's rule). */

const ath = "ath_filming";
let n = 0;
const entry = (kind: ConsentCenterKind, granted: boolean): ConsentEntry => ({
  id: `cns_${n}`,
  athleteId: ath,
  kind,
  granted,
  by: "usr_guardian",
  byName: "Guardian",
  at: new Date(Date.UTC(2026, 10, 1, 0, n++)).toISOString(),
  note: null,
  textVersion: consentTextVersion(kind),
});

describe("filmingGranted", () => {
  it("is opt-in: no decision is no", () => {
    expect(filmingGranted([], ath)).toBe(false);
    expect(filmingGranted([], ath, true)).toBe(false);
  });

  it("a child needs a guardian's video yes; video analysis alone is not enough", () => {
    expect(filmingGranted([entry("video", true)], ath)).toBe(true);
    expect(filmingGranted([entry("video_analysis", true)], ath)).toBe(false);
    expect(filmingGranted([entry("photo", true), entry("ai", true)], ath)).toBe(false);
  });

  it("the latest decision wins: a withdrawal stops it", () => {
    expect(filmingGranted([entry("video", true), entry("video", false)], ath)).toBe(false);
    expect(filmingGranted([entry("video", false), entry("video", true)], ath)).toBe(true);
  });

  it("an adult's own video or video analysis yes is enough", () => {
    expect(filmingGranted([entry("video", true)], ath, true)).toBe(true);
    expect(filmingGranted([entry("video_analysis", true)], ath, true)).toBe(true);
    expect(
      filmingGranted([entry("video_analysis", true), entry("video_analysis", false)], ath, true),
    ).toBe(false);
  });

  it("being recorded is not being measured: a child with video only is never identified", () => {
    const videoOnly = [entry("video", true)];
    expect(filmingGranted(videoOnly, ath)).toBe(true);
    expect(videoAnalysisGranted(videoOnly, ath)).toBe(false);
  });
});
