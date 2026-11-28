import { describe, expect, it } from "vitest";

import {
  FAMILY_MEDIA_DAY_KEYS,
  familyMediaDayPage,
  familyPortraitButtons,
  familyPortraitCard,
  type FamilyPortraitConsent,
  type FamilyPortraitView,
  familySeesPortrait,
} from "./mediaday-family";
import { portraitProvenance } from "./mediaday-mark";

/* MD-11 (ACA-1130): the family app page for Media day, built from the server's answer only. */

const mark = portraitProvenance({
  method: "studio-v1",
  provider: "fake",
  finishedAt: "2026-11-20T10:00:00Z",
  status: "succeeded",
});

const view = (over: Partial<FamilyPortraitView> = {}): FamilyPortraitView => ({
  id: "prt_1",
  athleteId: "ath_1",
  athleteName: "Sam",
  status: "awaiting_family",
  mark,
  resultUrl: "https://files.example/signed/1",
  actions: ["family_approve", "family_decline"],
  use: { academy: false, public: false },
  sharedAt: "2026-11-21T09:00:00Z",
  decidedAt: null,
  ...over,
});

const consent = (over: Partial<FamilyPortraitConsent> = {}): FamilyPortraitConsent => ({
  athleteId: "ath_1",
  athleteName: "Sam",
  aiPortrait: true,
  canEdit: true,
  ...over,
});

describe("what a family may see", () => {
  it("only portraits the coach has passed", () => {
    expect(familySeesPortrait("awaiting_family")).toBe(true);
    expect(familySeesPortrait("approved")).toBe(true);
    expect(familySeesPortrait("declined")).toBe(true);
    expect(familySeesPortrait("awaiting_coach")).toBe(false);
    expect(familySeesPortrait("coach_returned")).toBe(false);
  });

  it("drops a portrait still with the coach or sent back, even if the answer carries it", () => {
    expect(familyPortraitCard(view({ status: "awaiting_coach" }))).toBeNull();
    expect(familyPortraitCard(view({ status: "coach_returned" }))).toBeNull();
    const page = familyMediaDayPage({
      portraits: [
        view({ id: "a", status: "awaiting_coach" }),
        view({ id: "b", status: "coach_returned" }),
      ],
      consents: [consent()],
    });
    expect(page.sections).toEqual([]);
    expect(page.empty?.kind).toBe("none_yet");
  });
});

describe("buttons are the server's offer", () => {
  it("shows approve and decline while waiting, both confirmed first", () => {
    const b = familyPortraitButtons(view());
    expect(b.map((x) => x.action)).toEqual(["family_approve", "family_decline"]);
    expect(b[0]!.destructive).toBe(false);
    expect(b[1]!.destructive).toBe(true);
    expect(b[1]!.confirm.bodyKey).toBe("mediaday.family.confirm.remove.body");
    expect(b.every((x) => x.confirm.cancelKey === "mediaday.family.confirm.cancel")).toBe(true);
  });

  it("never adds a button the server did not offer", () => {
    expect(
      familyPortraitButtons(view({ actions: ["family_decline"] })).map((x) => x.action),
    ).toEqual(["family_decline"]);
    expect(familyPortraitButtons(view({ actions: [] }))).toEqual([]);
  });

  it("ignores the coach's actions if a family answer ever carries them", () => {
    expect(familyPortraitButtons(view({ actions: ["coach_approve", "coach_return"] }))).toEqual([]);
  });

  it("words the decline on an approved portrait as taking the approval back", () => {
    const b = familyPortraitButtons(view({ status: "approved", actions: ["family_decline"] }));
    expect(b).toHaveLength(1);
    expect(b[0]!.labelKey).toBe("mediaday.family.action.withdraw");
    expect(b[0]!.confirm.titleKey).toBe("mediaday.family.confirm.withdraw.title");
  });

  it("offers nothing on a declined portrait", () => {
    expect(
      familyPortraitButtons(view({ status: "declined", actions: ["family_decline"] })),
    ).toEqual([]);
  });
});

describe("the image and the AI-made mark", () => {
  it("shows the signed image with the mark and alt text", () => {
    const c = familyPortraitCard(view())!;
    expect(c.image).toEqual({ url: "https://files.example/signed/1", altKey: "mediaday.mark.alt" });
    expect(c.markKey).toBe("mediaday.mark.aiMade");
    expect(c.noteKey).toBeNull();
  });

  it("no mark, no image: the card says why", () => {
    const c = familyPortraitCard(view({ mark: null }))!;
    expect(c.image).toBeNull();
    expect(c.markKey).toBeNull();
    expect(c.noteKey).toBe("mediaday.mark.refused");
  });

  it("no signed link, no image (the server withheld it)", () => {
    expect(familyPortraitCard(view({ resultUrl: null }))!.image).toBeNull();
  });

  it("a declined portrait has no image and says it was deleted", () => {
    const c = familyPortraitCard(view({ status: "declined", resultUrl: "https://stale" }))!;
    expect(c.image).toBeNull();
    expect(c.markKey).toBeNull();
    expect(c.noteKey).toBe("mediaday.family.declinedNote");
    expect(c.tone).toBe("removed");
  });
});

describe("status words, never colour alone", () => {
  it("each status carries words and a tone", () => {
    expect(familyPortraitCard(view())).toMatchObject({
      statusKey: "mediaday.family.status.awaiting",
      tone: "waiting",
      labelKey: "mediaday.family.cardLabel",
    });
    expect(familyPortraitCard(view({ status: "approved" }))).toMatchObject({
      statusKey: "mediaday.review.status.approved",
      tone: "done",
    });
  });
});

describe("where an approved portrait may be used", () => {
  it("academy and public with both consents", () => {
    const c = familyPortraitCard(
      view({ status: "approved", use: { academy: true, public: true } }),
    )!;
    expect(c.useKeys).toEqual(["mediaday.review.use.academy", "mediaday.review.use.public"]);
  });

  it("says it is not for public use without Marketing consent", () => {
    const c = familyPortraitCard(
      view({ status: "approved", use: { academy: true, public: false } }),
    )!;
    expect(c.useKeys).toEqual(["mediaday.review.use.academy", "mediaday.review.use.notPublic"]);
  });

  it("no use lines while waiting", () => {
    expect(familyPortraitCard(view())!.useKeys).toEqual([]);
  });
});

describe("the page", () => {
  it("orders sections and sorts waiting oldest first, decided newest first", () => {
    const page = familyMediaDayPage({
      portraits: [
        view({ id: "d1", status: "declined", decidedAt: "2026-11-22T00:00:00Z" }),
        view({ id: "w2", sharedAt: "2026-11-23T00:00:00Z" }),
        view({ id: "a1", status: "approved", decidedAt: "2026-11-20T00:00:00Z" }),
        view({ id: "w1", sharedAt: "2026-11-21T00:00:00Z" }),
        view({ id: "a2", status: "approved", decidedAt: "2026-11-24T00:00:00Z" }),
      ],
      consents: [consent()],
    });
    expect(page.sections.map((s) => s.key)).toEqual(["to_decide", "approved", "declined"]);
    expect(page.sections[0]!.cards.map((c) => c.id)).toEqual(["w1", "w2"]);
    expect(page.sections[1]!.cards.map((c) => c.id)).toEqual(["a2", "a1"]);
    expect(page.waiting).toBe(2);
    expect(page.empty).toBeNull();
    expect(page.titleKey).toBe("mediaday.family.title");
  });

  it("asks for the consent when no child has it and nothing is shown", () => {
    const page = familyMediaDayPage({ portraits: [], consents: [consent({ aiPortrait: false })] });
    expect(page.empty?.kind).toBe("consent_needed");
    expect(page.consentRows).toEqual([
      {
        athleteId: "ath_1",
        athleteName: "Sam",
        labelKey: "mediaday.family.consent.prompt",
        openKey: "mediaday.family.consent.open",
        hintKey: null,
      },
    ]);
  });

  it("does not offer to open a consent another guardian manages", () => {
    const page = familyMediaDayPage({
      portraits: [],
      consents: [consent({ aiPortrait: false, canEdit: false })],
    });
    expect(page.consentRows[0]).toMatchObject({
      openKey: null,
      hintKey: "mediaday.family.consent.otherGuardian",
    });
  });

  it("lists a consent row only for children without it", () => {
    const page = familyMediaDayPage({
      portraits: [],
      consents: [consent(), consent({ athleteId: "ath_2", athleteName: "Lee", aiPortrait: false })],
    });
    expect(page.consentRows.map((r) => r.athleteId)).toEqual(["ath_2"]);
    expect(page.empty?.kind).toBe("none_yet");
    expect(page.waiting).toBe(0);
  });

  it("every key the page uses is in the key list", () => {
    const page = familyMediaDayPage({
      portraits: [
        view(),
        view({ id: "a", status: "approved", actions: ["family_decline"] }),
        view({ id: "d", status: "declined" }),
      ],
      consents: [consent({ aiPortrait: false, canEdit: false }), consent({ aiPortrait: false })],
    });
    const used = new Set<string>([page.titleKey]);
    for (const s of page.sections) {
      used.add(s.titleKey);
      for (const c of s.cards) {
        for (const k of [c.labelKey, c.statusKey, c.noteKey])
          if (k?.startsWith("mediaday.family.")) used.add(k);
        for (const b of c.buttons) {
          for (const k of [b.labelKey, ...Object.values(b.confirm)])
            if (k.startsWith("mediaday.family.")) used.add(k);
        }
      }
    }
    for (const r of page.consentRows) {
      for (const k of [r.labelKey, r.openKey, r.hintKey]) if (k) used.add(k);
    }
    for (const k of used) expect(FAMILY_MEDIA_DAY_KEYS as readonly string[]).toContain(k);
  });
});
