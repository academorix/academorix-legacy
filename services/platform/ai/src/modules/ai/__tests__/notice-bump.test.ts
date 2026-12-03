import { AI_NOTICE_VERSION } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  BEDROCK_NOTICE_FROM,
  noticeNamesBedrock,
  noticeVersionAtLeast,
} from "../../provider/functions/provider-policy.function";
import { aiRuns, noticeOutdated, type AiConfig } from "../actions/settings-read.action";

/*
 * ACA-3137 wave e3 (the owner-signed interim EU hosting package of 3 Dec 2026, FIG-88; CTO ruling of
 * 3 Dec 2026): the academy AI notice says the data is hosted on Amazon Web Services in Milan, Italy,
 * for now, and AI_NOTICE_VERSION moved from 2026-11-30.1 to 2026-12-03.1
 * (apps/academorix/docs/src/internal/policies/ai-consent-texts.md A9, "interim EU hosting"). Before
 * it, ACA-2872 r6 moved it from 2026-11-23.1 to 2026-11-30.1. The mechanism is unchanged (addendum
 * decision D3): an academy whose stored acceptance is not the current version reads as AI off until an
 * owner or admin accepts the new notice in Settings, AI. These tests pin that for this bump; ai.test.ts
 * ("a new notice version needs a new acceptance") pins the endpoints.
 */
const PREVIOUS = "2026-11-30.1";
const on = (noticeAccepted: string | null): AiConfig => ({
  enabled: true,
  provider: "anthropic",
  monthlyCap: null,
  noticeAccepted,
});

describe("the notice bump needs a re-acceptance (ACA-3137 e3, addendum D3)", () => {
  it("the current version is the new one", () => {
    expect(AI_NOTICE_VERSION).toBe("2026-12-03.1");
    expect(AI_NOTICE_VERSION).not.toBe(PREVIOUS);
  });

  it("an academy that accepted 2026-11-30.1 reads as paused: switch on, notice outdated, AI off", () => {
    const c = on(PREVIOUS);
    expect(aiRuns(c)).toBe(false);
    expect(noticeOutdated(c)).toBe(true);
  });

  it("accepting the new version turns AI back on", () => {
    const c = on(AI_NOTICE_VERSION);
    expect(aiRuns(c)).toBe(true);
    expect(noticeOutdated(c)).toBe(false);
  });

  it("an academy that never accepted or has AI off is off, not 'outdated': nothing to re-accept", () => {
    expect(aiRuns(on(null))).toBe(false);
    expect(noticeOutdated(on(null))).toBe(false);
    const off: AiConfig = { ...on(PREVIOUS), enabled: false };
    expect(aiRuns(off)).toBe(false);
    expect(noticeOutdated(off)).toBe(false);
  });

  it("every earlier notice version reads as outdated, so one bump re-asks everyone once", () => {
    for (const old of ["2026-11-11.3", "2026-11-13.1", "2026-11-23.1", PREVIOUS]) {
      expect(aiRuns(on(old)), old).toBe(false);
      expect(noticeOutdated(on(old)), old).toBe(true);
    }
  });

  it("the new notice still names Bedrock, so the bump neither pauses nor allows it by itself", () => {
    expect(noticeVersionAtLeast(AI_NOTICE_VERSION, BEDROCK_NOTICE_FROM)).toBe(true);
    expect(noticeNamesBedrock(AI_NOTICE_VERSION)).toBe(true);
    expect(noticeNamesBedrock(PREVIOUS)).toBe(true);
  });
});
