import { cardShareDecision, type PlayerCardView } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  cardShareChecks,
  shareGate,
  shareLocale,
  shareMessage,
  sharePathOf,
  sharePictureCard,
  shortPublicName,
} from "../share.function";

describe("shareGate", () => {
  it("lets an adult with photo consent share a picture and a link", () => {
    const decision = cardShareDecision({ age: 21, guardianConsent: true });
    expect(shareGate({ decision, viewerIsSubject: true })).toEqual({
      kind: "allowed",
      minor: false,
      image: true,
      link: true,
    });
  });

  it("shares an adult's caption only, with no link, without photo consent", () => {
    const decision = cardShareDecision({ age: 30, guardianConsent: false });
    expect(shareGate({ decision, viewerIsSubject: false })).toEqual({
      kind: "allowed",
      minor: false,
      image: false,
      link: false,
    });
  });

  it("lets a guardian share a consented minor", () => {
    const decision = cardShareDecision({ age: 11, guardianConsent: true });
    expect(shareGate({ decision, viewerIsSubject: false })).toMatchObject({
      kind: "allowed",
      minor: true,
      link: true,
    });
  });

  it("blocks a minor without consent", () => {
    const decision = cardShareDecision({ age: 11, guardianConsent: false });
    expect(shareGate({ decision, viewerIsSubject: false })).toEqual({ kind: "needsConsent" });
  });

  it("never lets a minor share themself, consent or not", () => {
    for (const guardianConsent of [true, false]) {
      const decision = cardShareDecision({ age: 14, guardianConsent });
      expect(shareGate({ decision, viewerIsSubject: true })).toEqual({ kind: "minorSelf" });
    }
  });

  it("follows the server's answer when it refuses", () => {
    expect(
      shareGate({ decision: { allowed: false, minor: true }, viewerIsSubject: false }),
    ).toEqual({ kind: "needsConsent" });
  });
});

describe("shareMessage / shareLocale", () => {
  it("puts the link on its own line", () => {
    expect(shareMessage("Goal achieved", "https://academorix.com/s/x")).toBe(
      "Goal achieved\nhttps://academorix.com/s/x",
    );
    expect(shareMessage("Goal achieved", null)).toBe("Goal achieved");
  });
  it("maps catalogs to the snapshot locale", () => {
    expect(shareLocale("ar")).toBe("ar");
    expect(shareLocale("en")).toBe("en");
  });
});

describe("sharePathOf", () => {
  it("opens English and Arabic share links on the same route", () => {
    expect(sharePathOf("https://academorix.com/s/abc_D-9")).toBe("/s/abc_D-9");
    expect(sharePathOf("https://academorix.com/ar/s/abc")).toBe("/s/abc");
    expect(sharePathOf("/ar/s/abc?utm=x")).toBe("/s/abc");
    expect(sharePathOf("/s/abc/")).toBe("/s/abc");
  });
  it("leaves every other path alone", () => {
    expect(sharePathOf("/goals/g1")).toBeNull();
    expect(sharePathOf("https://academorix.com/pricing")).toBeNull();
    expect(sharePathOf("/s/abc/extra")).toBeNull();
    expect(sharePathOf("/fr/s/abc")).toBeNull();
  });
});

describe("shortPublicName", () => {
  it("names in full only an adult sharing their own achievement", () => {
    expect(shortPublicName({ minor: false, viewerIsSubject: true })).toBe(false);
    expect(shortPublicName({ minor: false, viewerIsSubject: false })).toBe(true);
    expect(shortPublicName({ minor: true, viewerIsSubject: false })).toBe(true);
  });
});

describe("cardShareChecks (ACA-3607)", () => {
  it("a guardian sharing a child's card: first name only, drawn character, a link", () => {
    const decision = cardShareDecision({ age: 9, guardianConsent: true });
    const gate = shareGate({ decision, viewerIsSubject: false });
    if (gate.kind !== "allowed") throw new Error("expected allowed");
    const short = shortPublicName({ minor: decision.minor, viewerIsSubject: false });
    expect(cardShareChecks({ gate, short })).toEqual(["firstName", "drawn", "link"]);
  });

  it("an adult's own card keeps the name check off; no consent means no picture", () => {
    const decision = cardShareDecision({ age: 30, guardianConsent: false });
    const gate = shareGate({ decision, viewerIsSubject: true });
    if (gate.kind !== "allowed") throw new Error("expected allowed");
    const short = shortPublicName({ minor: false, viewerIsSubject: true });
    expect(cardShareChecks({ gate, short })).toEqual(["noPicture"]);
  });

  it("the shared picture uses the consent decision's own rule: first name, no group, no age group (ACA-3607)", () => {
    const card = {
      athleteName: "Omar Haddad",
      group: "Al Noor School U10",
      ratedAgainst: "U10",
      summary: "Omar Haddad, quick on the ball",
    } as unknown as PlayerCardView;
    for (const age of [9, 25]) {
      const s = sharePictureCard(card, "Omar", cardShareDecision({ age, guardianConsent: true }));
      expect(s.athleteName).toBe("Omar");
      expect(s.group).toBeNull();
      expect(s.ratedAgainst).toBeNull();
      expect(JSON.stringify(s)).not.toMatch(/Haddad|School|U10/);
    }
    // No consent for a minor: the picture can't be built at all.
    expect(() =>
      sharePictureCard(card, "Omar", cardShareDecision({ age: 9, guardianConsent: false })),
    ).toThrow();
  });

  it("someone else's adult card is shortened too", () => {
    const decision = cardShareDecision({ age: 25, guardianConsent: true });
    const gate = shareGate({ decision, viewerIsSubject: false });
    if (gate.kind !== "allowed") throw new Error("expected allowed");
    const short = shortPublicName({ minor: false, viewerIsSubject: false });
    expect(cardShareChecks({ gate, short })).toEqual(["firstName", "drawn", "link"]);
  });
});
