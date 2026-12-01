import { describe, expect, it } from "vitest";

import {
  canMoveShowcaseJob,
  isRetryableShowcaseFailure,
  isShowcaseVideoFormat,
  SHOWCASE_JOB_STATES,
  SHOWCASE_KIND_FORMATS,
  showcaseAllowanceState,
  showcaseAthleteRefusals,
  showcaseCheck,
  showcaseDownloadAllowed,
  showcaseDraftExpired,
  showcaseNamesInText,
  showcaseOutputExpired,
  showcaseOutputName,
  showcasePictureRange,
  showcaseTexts,
  type ShowcaseAthleteFacts,
  type ShowcaseCheckInput,
} from "../showcase";

const yes: ShowcaseAthleteFacts = {
  status: "active",
  photoConsent: true,
  ccPhoto: true,
  ccVideo: true,
  ccMarketing: true,
};

const base: ShowcaseCheckInput = {
  kind: "collage",
  layout: "four_squares",
  formats: ["collage"],
  destinations: ["community"],
  sources: [{ listed: true }, { listed: true }, { listed: true }, { listed: true }],
  athletes: [{ facts: yes }],
  noAthletesConfirmed: false,
  namedCount: 0,
  websiteEnabled: false,
  videoRenderer: false,
};

describe("showcase consent per athlete", () => {
  it("needs photo consent from people and no explicit Consent Centre no", () => {
    expect(showcaseAthleteRefusals(yes, { video: false, destination: "community" })).toEqual([]);
    expect(
      showcaseAthleteRefusals(
        { ...yes, photoConsent: false },
        { video: false, destination: "community" },
      ),
    ).toEqual(["photo_consent"]);
    expect(
      showcaseAthleteRefusals(
        { ...yes, ccPhoto: false },
        { video: false, destination: "community" },
      ),
    ).toEqual(["photo_consent"]);
    // No Consent Centre decision on photo leaves people's answer standing.
    expect(
      showcaseAthleteRefusals(
        { ...yes, ccPhoto: null },
        { video: false, destination: "community" },
      ),
    ).toEqual([]);
  });

  it("a video format needs an explicit Video yes; no decision is no (SC-4)", () => {
    expect(
      showcaseAthleteRefusals({ ...yes, ccVideo: null }, { video: true, destination: "community" }),
    ).toEqual(["video_consent"]);
    expect(
      showcaseAthleteRefusals(
        { ...yes, ccVideo: false },
        { video: true, destination: "community" },
      ),
    ).toEqual(["video_consent"]);
  });

  it("the website needs an explicit Marketing yes", () => {
    expect(
      showcaseAthleteRefusals(
        { ...yes, ccMarketing: null },
        { video: false, destination: "website" },
      ),
    ).toEqual(["marketing_consent"]);
    expect(
      showcaseAthleteRefusals(
        { ...yes, ccMarketing: null },
        { video: false, destination: "community" },
      ),
    ).toEqual([]);
  });

  it("fails closed for an unknown or archived athlete", () => {
    expect(showcaseAthleteRefusals(undefined, { video: false, destination: "community" })).toEqual([
      "photo_consent",
    ]);
    expect(
      showcaseAthleteRefusals(
        { ...yes, status: "archived" },
        { video: false, destination: "community" },
      ),
    ).toEqual(["athlete_inactive"]);
  });
});

describe("showcaseCheck", () => {
  it("passes a complete collage with consenting athletes", () => {
    const c = showcaseCheck(base);
    expect(c.ok).toBe(true);
    expect(c.refusals).toEqual([]);
    expect(c.destinations).toEqual([{ destination: "community", ok: true, blocked: 0 }]);
  });

  it("refuses a picture with nobody answered for, until 'no athletes shown' is confirmed", () => {
    const none = { ...base, athletes: [] };
    expect(showcaseCheck(none).refusals).toEqual([{ code: "people_unconfirmed", count: 1 }]);
    expect(showcaseCheck({ ...none, noAthletesConfirmed: true }).ok).toBe(true);
  });

  it("counts pictures short of the layout and pictures taken down", () => {
    const c = showcaseCheck({
      ...base,
      sources: [{ listed: true }, { listed: false }],
    });
    expect(c.refusals).toEqual([
      { code: "no_pictures", count: 2 },
      { code: "source_unavailable", count: 1 },
    ]);
    expect(c.destinations[0]?.ok).toBe(false);
  });

  it("refuses a named athlete with a count, never the name", () => {
    expect(showcaseCheck({ ...base, namedCount: 2 }).refusals).toEqual([
      { code: "name_in_text", count: 2 },
    ]);
  });

  it("blocks one destination only when an athlete lacks marketing consent", () => {
    const c = showcaseCheck({
      ...base,
      destinations: ["community", "website"],
      websiteEnabled: true,
      athletes: [{ facts: { ...yes, ccMarketing: null } }, { facts: yes }],
    });
    expect(c.ok).toBe(false);
    expect(c.destinations).toEqual([
      { destination: "community", ok: true, blocked: 0 },
      { destination: "website", ok: false, blocked: 1 },
    ]);
    expect(c.refusals).toEqual([{ code: "marketing_consent", count: 1 }]);
  });

  it("keeps the website off until the owner rules (SC-6)", () => {
    const c = showcaseCheck({ ...base, destinations: ["website"] });
    expect(c.refusals.map((r) => r.code)).toEqual(["website_off"]);
  });

  it("refuses a clip while no video renderer is wired, and checks Video consent", () => {
    const clip: ShowcaseCheckInput = {
      ...base,
      kind: "clip",
      layout: null,
      formats: ["vertical_video"],
      sources: [{ listed: true }],
      athletes: [{ facts: { ...yes, ccVideo: null } }],
    };
    expect(showcaseCheck(clip).refusals.map((r) => r.code)).toEqual([
      "video_consent",
      "video_renderer_off",
    ]);
    expect(showcaseCheck({ ...clip, videoRenderer: true }).refusals.map((r) => r.code)).toEqual([
      "video_consent",
    ]);
  });

  it("needs a destination and, to publish, alt text", () => {
    expect(
      showcaseCheck({ ...base, destinations: [], altTextMissing: true }).refusals.map(
        (r) => r.code,
      ),
    ).toEqual(["alt_text_missing", "no_destination"]);
  });
});

describe("showcaseNamesInText", () => {
  const people = [
    { id: "ath_1", firstName: "Sara", lastName: "Ahmed" },
    { id: "ath_2", firstName: "Лина", lastName: "Рахман" },
    { id: "ath_3", firstName: "مريم", lastName: "سالم" },
  ];

  it("finds a first name, a last name, the short form and initials", () => {
    expect(showcaseNamesInText(["Well done Sara!"], people)).toBe(1);
    expect(showcaseNamesInText(["The AHMED family"], people)).toBe(1);
    expect(showcaseNamesInText(["Sara A. scored"], people)).toBe(1);
    expect(showcaseNamesInText(["Player of the week: S. A."], people)).toBe(1);
  });

  it("reads Arabic marks and letter forms, and Latin look-alikes as Cyrillic", () => {
    expect(showcaseNamesInText(["أحسنتِ مَرْيَم"], people)).toBe(1);
    // "Pахман" with a Latin P.
    expect(showcaseNamesInText(["Молодец, Pахман"], people)).toBe(1);
  });

  it("counts distinct people and ignores team words", () => {
    expect(showcaseNamesInText(["U12 Girls win 3-1", "Player of the week"], people)).toBe(0);
    expect(showcaseNamesInText(["Sara and Лина", "Sara again"], people)).toBe(2);
    expect(showcaseNamesInText(["", "  "], people)).toBe(0);
    // A score is never initials.
    expect(
      showcaseNamesInText(["Won 3-1"], [{ id: "ath_9", firstName: "Ella", lastName: "Ingram" }]),
    ).toBe(0);
  });

  it("reads every text of a piece", () => {
    const texts = showcaseTexts({
      title: "Gala",
      words: { en: ["U12 Girls"], ar: ["فوز"] },
      caption: { en: "Great day" },
      altText: { en: "Sara at the pool" },
    });
    expect(showcaseNamesInText(texts, people)).toBe(1);
  });
});

describe("showcase jobs, outputs and retention", () => {
  it("moves jobs only along the table", () => {
    expect(canMoveShowcaseJob("queued", "rendering")).toBe(true);
    expect(canMoveShowcaseJob("rendering", "done")).toBe(true);
    expect(canMoveShowcaseJob("failed", "queued")).toBe(true);
    expect(canMoveShowcaseJob("done", "queued")).toBe(false);
    expect(canMoveShowcaseJob("taken_down", "queued")).toBe(false);
    for (const s of SHOWCASE_JOB_STATES) expect(canMoveShowcaseJob("cancelled", s)).toBe(false);
  });

  it("retries only a renderer hiccup", () => {
    expect(isRetryableShowcaseFailure("renderer_failed")).toBe(true);
    expect(isRetryableShowcaseFailure("consent_changed")).toBe(false);
  });

  it("knows the kinds' formats and picture counts", () => {
    expect(SHOWCASE_KIND_FORMATS.clip.every(isShowcaseVideoFormat)).toBe(true);
    expect(isShowcaseVideoFormat("collage")).toBe(false);
    expect(showcasePictureRange("collage", "strip_of_three")).toEqual({ min: 3, max: 3 });
    expect(showcasePictureRange("photo_set", null)).toEqual({ min: 1, max: 10 });
  });

  it("names an output by id and format only", () => {
    expect(showcaseOutputName("sco_1", "collage", "png")).toBe("showcase-sco_1-collage.png");
  });

  it("downloads only an output with nobody in it", () => {
    expect(showcaseDownloadAllowed({ athleteCount: 0, noAthletesConfirmed: true })).toBe(true);
    expect(showcaseDownloadAllowed({ athleteCount: 1, noAthletesConfirmed: false })).toBe(false);
    expect(showcaseDownloadAllowed({ athleteCount: 0, noAthletesConfirmed: false })).toBe(false);
  });

  it("expires drafts after 180 days and unpublished outputs after 30", () => {
    const now = new Date("2026-11-30T00:00:00Z");
    expect(showcaseDraftExpired(new Date("2026-06-02T00:00:00Z"), now)).toBe(true);
    expect(showcaseDraftExpired(new Date("2026-06-04T00:00:00Z"), now)).toBe(false);
    expect(showcaseOutputExpired(new Date("2026-10-31T00:00:00Z"), now)).toBe(true);
    expect(showcaseOutputExpired(new Date("2026-11-02T00:00:00Z"), now)).toBe(false);
  });

  it("tells the allowance state without ever stopping", () => {
    expect(showcaseAllowanceState(10, 60)).toBe("ok");
    expect(showcaseAllowanceState(48, 60)).toBe("nearly");
    expect(showcaseAllowanceState(61, 60)).toBe("reached");
    expect(showcaseAllowanceState(5, 0)).toBe("ok");
  });
});
