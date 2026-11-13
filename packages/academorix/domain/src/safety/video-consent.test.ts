import { describe, expect, it } from "vitest";

import type { Id, Iso } from "../ids";
import {
  CONSENT_CENTER_KINDS,
  SELF_DECIDED_CONSENT_KINDS,
  videoAnalysisGranted,
  type ConsentCenterKind,
  type ConsentEntry,
} from "./consent";

const ath = "ath_x" as Id<"athlete">;
let n = 0;
const entry = (kind: ConsentCenterKind, granted: boolean): ConsentEntry => ({
  id: `cns_${n}` as ConsentEntry["id"],
  athleteId: ath,
  kind,
  granted,
  by: "usr_g" as Id<"user">,
  byName: "Guardian",
  at: new Date(Date.UTC(2026, 10, 1, 0, n++)).toISOString() as Iso,
  note: null,
  textVersion: null,
});

describe("video analysis consent (ADR 0041)", () => {
  it("is its own opt-in kind, decided by an adult athlete for themselves", () => {
    expect(CONSENT_CENTER_KINDS).toContain("video_analysis");
    expect(SELF_DECIDED_CONSENT_KINDS).toEqual(["ai", "video_analysis"]);
  });

  it("no decision means no; photo, video and AI do not stand in for it", () => {
    expect(videoAnalysisGranted([], ath)).toBe(false);
    const others = [entry("photo", true), entry("video", true), entry("ai", true)];
    expect(videoAnalysisGranted(others, ath)).toBe(false);
  });

  it("a child needs video and video analysis; an adult needs video analysis only", () => {
    const yes = entry("video_analysis", true);
    expect(videoAnalysisGranted([yes], ath)).toBe(false);
    expect(videoAnalysisGranted([yes], ath, true)).toBe(true);
    expect(videoAnalysisGranted([yes, entry("video", true)], ath)).toBe(true);
  });

  it("the latest decision wins (withdrawal)", () => {
    const es = [
      entry("video", true),
      entry("video_analysis", true),
      entry("video_analysis", false),
    ];
    expect(videoAnalysisGranted(es, ath)).toBe(false);
  });
});
