/**
 * ACA-3163 (CTO ruling 2 Dec, FIG-88): the community video consent.
 *
 * Community live, clips and replays shown to the academy's members rest on their own Consent Centre
 * kind, `community_video`, with its own wording version, read IN FORCE through the existing re-ask
 * (`consentGrantCurrent` / `consentInForce`). The coaching `video` kind (venue cameras, analysis,
 * skills challenges) is untouched: same wording, same gates, still unversioned. Nothing is carried
 * over from it, so a prior coaching video yes never satisfies community video. The placeholder
 * guard (which fails if the placeholder could reach a family) lives with the flags:
 * @academorix/api `community-video-placeholder.test.ts`.
 */
import { describe, expect, it } from "vitest";

import { communityExternalWithdrawalApplies, communityMediaConsent } from "../../community/rules";
import { parseId, type Id, type Iso } from "../../ids";
import {
  AI_CONSENT_TEXT_VERSION,
  COMMUNITY_VIDEO_CONSENT_TEXT_VERSION,
  CONSENT_CENTER_KINDS,
  CONSENT_CENTER_LABELS,
  CONSENT_KIND_FEATURE,
  CONSENT_TEXT_VERSIONS,
  PHOTO_CONSENT_TEXT_VERSION,
  SKILLS_CHALLENGES_CONSENT_TEXT_VERSION,
  VIDEO_ANALYSIS_CONSENT_TEXT_VERSION,
  communityVideoGranted,
  consentGrantCurrent,
  consentInForce,
  consentTextVersion,
  currentConsents,
  filmingGranted,
  visibleConsentKinds,
  type ConsentCenterKind,
  type ConsentEntry,
} from "../consent";
import { CONSENT_PURPOSES, consentPurposeForKind } from "../consent-purposes";

const ath = parseId("athlete", "ath_x");
const NOW = new Date(Date.UTC(2026, 11, 2, 12));
let n = 0;
const entry = (
  kind: ConsentCenterKind,
  granted: boolean,
  textVersion: string | null = consentTextVersion(kind),
): ConsentEntry => ({
  id: `cns_${n}` as ConsentEntry["id"],
  athleteId: ath,
  kind,
  granted,
  by: "usr_g" as Id<"user">,
  byName: "Guardian",
  at: new Date(Date.UTC(2026, 11, 1, 0, n++)).toISOString() as Iso,
  note: null,
  textVersion,
});

describe("community_video: its own Consent Centre kind and version", () => {
  it("is a Consent Centre kind with its own versioned wording", () => {
    expect(CONSENT_CENTER_KINDS).toContain("community_video");
    // 2026-12-03.2: the interim EU package's row 11 ("from its network around the world", ACA-3137).
    expect(COMMUNITY_VIDEO_CONSENT_TEXT_VERSION).toBe("2026-12-03.2");
    expect(consentTextVersion("community_video")).toBe(COMMUNITY_VIDEO_CONSENT_TEXT_VERSION);
    expect(CONSENT_PURPOSES[consentPurposeForKind("community_video")!].kind).toBe(
      "community_video",
    );
  });

  it("leaves the coaching video kind and every other version unchanged", () => {
    // The coaching `video` consent stays unversioned (its gates read the raw yes, as before).
    expect(consentTextVersion("video")).toBeNull();
    expect(CONSENT_CENTER_LABELS.video).toEqual({
      label: "Video",
      description: "Your child may appear in training and match video used for coaching.",
    });
    // The interim EU hosting (ACA-3137, signed 3 Dec 2026) moved the AI, video analysis and skills
    // texts to 2026-12-03.1; photo is unchanged.
    // The Hetzner pack (ACA-4070, 9 Dec 2026) moved them on to 2026-12-09.1.
    expect(AI_CONSENT_TEXT_VERSION).toBe("2026-12-09.1");
    expect(VIDEO_ANALYSIS_CONSENT_TEXT_VERSION).toBe("2026-12-09.1");
    expect(SKILLS_CHALLENGES_CONSENT_TEXT_VERSION).toBe("2026-12-09.1");
    expect(PHOTO_CONSENT_TEXT_VERSION).toBe("2026-11-27.1");
    expect({ ...CONSENT_TEXT_VERSIONS }).toEqual({
      photo: "2026-11-27.1",
      ai: "2026-12-09.1",
      video_analysis: "2026-12-09.1",
      skills_challenges: "2026-12-09.1",
      community_video: "2026-12-03.2",
    });
  });

  it("is asked only where the academy has community video (fails closed)", () => {
    expect(CONSENT_KIND_FEATURE.community_video).toBe("communityVideo");
    expect(visibleConsentKinds({})).not.toContain("community_video");
    expect(visibleConsentKinds(null)).not.toContain("community_video");
    expect(visibleConsentKinds({ communityVideo: true })).toContain("community_video");
    // The coaching video kind is still always shown.
    expect(visibleConsentKinds({})).toContain("video");
  });
});

describe("community video gates", () => {
  it("refuse without a community_video decision: no decision is no", () => {
    expect(communityVideoGranted([], ath, NOW)).toBe(false);
    expect(communityVideoGranted([entry("photo", true)], ath, NOW)).toBe(false);
  });

  it("a prior coaching video yes does NOT satisfy community_video (nothing migrated)", () => {
    const coaching = [entry("video", true), entry("photo", true)];
    expect(filmingGranted(coaching, ath)).toBe(true);
    expect(communityVideoGranted(coaching, ath, NOW)).toBe(false);
  });

  it("allow when a community_video yes to the current wording is in force", () => {
    const es = [entry("community_video", true)];
    expect(communityVideoGranted(es, ath, NOW)).toBe(true);
    const s = currentConsents(es, ath, { now: NOW }).community_video;
    expect(s.textVersion).toBe(COMMUNITY_VIDEO_CONSENT_TEXT_VERSION);
    expect(s.askAgain).toBe(false);
    expect(consentInForce("community_video", s, NOW)).toBe(true);
  });

  it("the history records who decided and when, with the wording version", () => {
    const yes = entry("community_video", true);
    const s = currentConsents([yes], ath, { now: NOW }).community_video;
    expect(s.byName).toBe("Guardian");
    expect(s.at).toBe(yes.at);
    expect(s.textVersion).toBe(COMMUNITY_VIDEO_CONSENT_TEXT_VERSION);
  });

  it("re-asks on a version bump: a yes to older words is asked again and counts as no", () => {
    const old = [entry("community_video", true, "2026-11-01.1")];
    expect(communityVideoGranted(old, ath, NOW)).toBe(false);
    const s = currentConsents(old, ath, { now: NOW }).community_video;
    expect(s.granted).toBe(true);
    expect(s.askAgain).toBe(true);
    expect(consentGrantCurrent("community_video", s)).toBe(false);
    // A yes recorded with no wording version (an old app) is asked again too.
    expect(communityVideoGranted([entry("community_video", true, null)], ath, NOW)).toBe(false);
  });

  it("a yes given to the placeholder words (2026-12-02.1) is asked again under the signed ones", () => {
    const placeholderYes = [entry("community_video", true, "2026-12-02.1")];
    expect(communityVideoGranted(placeholderYes, ath, NOW)).toBe(false);
    expect(currentConsents(placeholderYes, ath, { now: NOW }).community_video.askAgain).toBe(true);
  });

  it("the latest decision wins (withdrawal)", () => {
    const es = [entry("community_video", true), entry("community_video", false)];
    expect(communityVideoGranted(es, ath, NOW)).toBe(false);
  });

  it("community clips and live need photo consent AND the community_video answer in force", () => {
    const facts = { photoConsent: true, status: "active" };
    expect(communityMediaConsent({ ...facts, ccCommunityVideo: null }).video).toBe(false);
    expect(communityMediaConsent({ ...facts, ccCommunityVideo: false }).video).toBe(false);
    expect(communityMediaConsent({ ...facts, ccCommunityVideo: true }).video).toBe(true);
    // The photo rule is as before: an explicit Consent Centre photo no is no for video too.
    expect(communityMediaConsent({ ...facts, ccPhoto: false, ccCommunityVideo: true })).toEqual({
      photo: false,
      video: false,
    });
  });

  it("a community_video withdrawal reaches a post with a clip already sent out; a coaching video one does not", () => {
    expect(communityExternalWithdrawalApplies("community_video", { hadClip: true })).toBe(true);
    expect(communityExternalWithdrawalApplies("community_video", { hadClip: false })).toBe(false);
    expect(communityExternalWithdrawalApplies("video", { hadClip: true })).toBe(false);
  });
});
