import { createI18n } from "@academorix/i18n";
import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { describe, expect, it } from "vitest";

import {
  buildAssistantContext,
  capabilities,
  isPrivateRoute,
  stripSensitive,
  suggestedPrompts,
  toAssistantRecord,
} from "./assistant-context";

const t = createI18n({
  locales: ACADEMORIX_LOCALES,
  catalogs: ACADEMORIX_CATALOGS,
  locale: "en",
}).t;

describe("isPrivateRoute", () => {
  it.each([
    "/safety",
    "/safety/medical/ath_1",
    "/safety/incident/inc_9",
    "/medical/ath_1",
    "/medical/team",
    "/cases",
    "/cases/case_3",
    "/cases/new?x=1",
    "/coach/(me)/medical",
  ])("treats %s as private", (path) => {
    expect(isPrivateRoute(path)).toBe(true);
  });

  it.each(["/coach", "/players/ath_1", "/events/evt_1", "/messages/thr_1", "/showcase"])(
    "treats %s as public",
    (path) => {
      expect(isPrivateRoute(path)).toBe(false);
    },
  );
});

describe("buildAssistantContext — private routes", () => {
  it("collapses to a generic private context with no record, params or topic", () => {
    const ctx = buildAssistantContext(t, {
      persona: "coach",
      pathname: "/safety/medical/ath_1",
      params: { athleteId: "ath_1", id: "ath_1" },
      record: { kind: "athlete", id: "ath_1", label: "Omar Haddad", allergies: ["peanuts"] },
      topic: "coach.player-summary",
    });
    expect(ctx).toEqual({
      persona: "coach",
      private: true,
      screen: { key: "private", label: "This screen is private" },
      record: null,
      topic: null,
    });
    expect(JSON.stringify(ctx)).not.toMatch(/Omar|ath_1|peanut/);
    expect(suggestedPrompts(t, ctx)).toEqual([]);
  });

  it("does the same for safeguarding cases", () => {
    const ctx = buildAssistantContext(t, {
      persona: "family",
      pathname: "/cases/case_42",
      params: { id: "case_42" },
    });
    expect(ctx.private).toBe(true);
    expect(ctx.record).toBeNull();
  });
});

describe("stripSensitive", () => {
  it("removes medical and safeguarding keys at any depth", () => {
    const input = {
      name: "Omar",
      medical: { conditions: ["asthma"] },
      medicalNotes: "inhaler",
      allergies: ["peanuts"],
      injuryDetails: "ACL",
      nested: {
        safeguardingConcern: "x",
        concerns: [1],
        list: [{ incidentId: "inc_1", ok: true, diagnosis: "y" }],
        disclosure: "z",
        healthStatus: "amber",
        caseRef: "c1",
      },
    };
    expect(stripSensitive(input)).toEqual({
      name: "Omar",
      nested: { list: [{ ok: true }] },
    });
    // The input is not mutated.
    expect(input.medicalNotes).toBe("inhaler");
  });

  it("passes primitives through", () => {
    expect(stripSensitive("x")).toBe("x");
    expect(stripSensitive(null)).toBeNull();
  });
});

describe("toAssistantRecord — allow-list", () => {
  it("keeps only kind, id and label", () => {
    expect(
      toAssistantRecord({
        kind: "athlete",
        id: "ath_1",
        label: "Omar Haddad",
        dob: "2014-02-01",
        guardianPhone: "+973…",
        attributes: { pace: 80 },
      }),
    ).toEqual({ kind: "athlete", id: "ath_1", label: "Omar Haddad" });
  });

  it("rejects unknown kinds and missing ids", () => {
    expect(toAssistantRecord({ kind: "medicalCard", id: "m1" })).toBeNull();
    expect(toAssistantRecord({ kind: "incident", id: "i1" })).toBeNull();
    expect(toAssistantRecord({ kind: "athlete" })).toBeNull();
    expect(toAssistantRecord({ kind: "athlete", id: 5 })).toBeNull();
    expect(toAssistantRecord("athlete")).toBeNull();
    expect(toAssistantRecord(null)).toBeNull();
  });

  it("drops a label that reads as medical or safeguarding, keeps ordinary names", () => {
    expect(toAssistantRecord({ kind: "athlete", id: "a", label: "Omar – injury update" })).toEqual({
      kind: "athlete",
      id: "a",
    });
    expect(toAssistantRecord({ kind: "thread", id: "t", label: "Safeguarding concern" })).toEqual({
      kind: "thread",
      id: "t",
    });
    expect(toAssistantRecord({ kind: "athlete", id: "a", label: "Casey Hale" })).toEqual({
      kind: "athlete",
      id: "a",
      label: "Casey Hale",
    });
  });
});

describe("buildAssistantContext — public screens", () => {
  it("names the persona home", () => {
    const ctx = buildAssistantContext(t, { persona: "coach", pathname: "/coach" });
    expect(ctx.screen).toEqual({ key: "coach.home", label: "Today" });
    expect(ctx.record).toBeNull();
    expect(buildAssistantContext(t, { persona: "family", pathname: "/family" }).screen.label).toBe(
      "Home",
    );
  });

  it("names a tab", () => {
    const ctx = buildAssistantContext(t, { persona: "athlete", pathname: "/athlete/progress" });
    expect(ctx.screen).toEqual({ key: "athlete.progress", label: "Progress" });
  });

  it("uses a supplied record, stripped and allow-listed", () => {
    const ctx = buildAssistantContext(t, {
      persona: "coach",
      pathname: "/players/ath_1",
      params: { id: "ath_1" },
      record: {
        kind: "athlete",
        id: "ath_1",
        label: "Omar Haddad",
        medical: { allergies: ["peanuts"] },
        returningFromInjury: true,
      },
      topic: "coach.player-summary",
    });
    expect(ctx.record).toEqual({ kind: "athlete", id: "ath_1", label: "Omar Haddad" });
    expect(ctx.screen).toEqual({ key: "player", label: "Omar Haddad's profile" });
    expect(ctx.topic).toBe("coach.player-summary");
    expect(JSON.stringify(ctx)).not.toMatch(/peanut|allerg|injur|medical/i);
  });

  it("falls back to the route's [id] when no record is supplied", () => {
    const ctx = buildAssistantContext(t, {
      persona: "coach",
      pathname: "/events/evt_7",
      params: { id: "evt_7" },
    });
    expect(ctx.record).toEqual({ kind: "event", id: "evt_7" });
    expect(ctx.screen).toEqual({ key: "event", label: "Session" });
  });

  it("strips sensitive params before reading them", () => {
    const ctx = buildAssistantContext(t, {
      persona: "family",
      pathname: "/messages/thr_1",
      params: { id: "thr_1", concernId: "c_1", medicalNotes: "x" },
    });
    expect(ctx.record).toEqual({ kind: "thread", id: "thr_1" });
    expect(JSON.stringify(ctx)).not.toMatch(/c_1|medical/);
  });

  it("drops a topic that reads as sensitive", () => {
    const ctx = buildAssistantContext(t, {
      persona: "coach",
      pathname: "/coach",
      topic: "injury report",
    });
    expect(ctx.topic).toBeNull();
  });
});

describe("suggestedPrompts", () => {
  it("leads with the card's topic and caps at four", () => {
    const ctx = buildAssistantContext(t, {
      persona: "coach",
      pathname: "/coach",
      topic: "coach.brief",
    });
    const prompts = suggestedPrompts(t, ctx);
    expect(prompts[0]).toBe("Brief me on today");
    expect(prompts.length).toBeLessThanOrEqual(4);
    expect(new Set(prompts).size).toBe(prompts.length);
  });

  it("uses the player's first name on a profile", () => {
    const ctx = buildAssistantContext(t, {
      persona: "coach",
      pathname: "/players/ath_1",
      record: { kind: "athlete", id: "ath_1", label: "Omar Haddad" },
    });
    expect(suggestedPrompts(t, ctx)[0]).toBe("Summarise Omar's last month");
  });

  it("offers translation in a family thread", () => {
    const ctx = buildAssistantContext(t, {
      persona: "family",
      pathname: "/messages/thr_1",
      params: { id: "thr_1" },
    });
    expect(suggestedPrompts(t, ctx)).toContain("Translate to Arabic");
  });
});

describe("capabilities", () => {
  it("lists something for every persona", () => {
    for (const p of ["coach", "family", "athlete"] as const) {
      expect(capabilities(t, p).length).toBeGreaterThan(1);
    }
  });
});
