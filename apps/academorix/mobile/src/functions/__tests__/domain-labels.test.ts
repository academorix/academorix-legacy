import {
  checkRefundAmount,
  describePeak,
  COMPETITION_FORMAT_LABEL,
  INTENSITY_LABEL,
  NORM_BAND_LABEL,
  PLAN_PHASE_LABEL,
  SPECIAL_CARD_LABEL,
  SPECIAL_CARD_TITLE,
  SPORTS,
  SWIM_ZONE_LABEL,
  TIE_BREAKER_LABEL,
  TIER_LABEL,
  validateCheckIn,
  validateCheer,
  validateCommunicationPrefs,
  validateDocumentDraft,
  validateIncidentDraft,
  validateMedicalCard,
  validatePickupAuthorisation,
  validateRegistrationRequest,
  validateSignature,
  validateSpecialCard,
  type SportKey,
  validateClearance,
} from "@academorix/domain";
import { createI18n } from "@academorix/i18n";
import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { describe, expect, it } from "vitest";

import {
  COMPETITION_FORMAT_KEY,
  deciderLabel,
  describePeakT,
  formatFileSizeT,
  formatMinutesT,
  INTENSITY_KEY,
  PLAN_PHASE_KEY,
  PLAYER_TIER_KEY,
  pointsRuleLabel,
  roundLabel,
  scorerLabel,
  setPieceLabel,
  SPECIAL_CARD_KEY,
  SPECIAL_PROMPT_KEY,
  sportNameOf,
  SWIM_ZONE_KEY,
  termsOf,
  TIE_BREAKER_KEY,
  tieBreakerLabel,
} from "../domain-labels.function";
import { validationMessage } from "../validation-messages.function";

const make = (locale: "en" | "ar") =>
  createI18n({ locales: ACADEMORIX_LOCALES, catalogs: ACADEMORIX_CATALOGS, locale }).t;
const en = make("en");
const ar = make("ar");

const sportKeys = Object.keys(SPORTS) as SportKey[];

describe("label tables keep English identical", () => {
  it("maps every domain table entry to a key whose English equals the domain's", () => {
    for (const [k, label] of Object.entries(COMPETITION_FORMAT_LABEL))
      expect(en(COMPETITION_FORMAT_KEY[k as keyof typeof COMPETITION_FORMAT_KEY])).toBe(label);
    for (const [k, label] of Object.entries(PLAN_PHASE_LABEL))
      expect(en(PLAN_PHASE_KEY[k as keyof typeof PLAN_PHASE_KEY])).toBe(label);
    for (const [k, label] of Object.entries(INTENSITY_LABEL))
      expect(en(INTENSITY_KEY[Number(k) as keyof typeof INTENSITY_KEY])).toBe(label);
    for (const [k, label] of Object.entries(SWIM_ZONE_LABEL))
      expect(en(SWIM_ZONE_KEY[k as keyof typeof SWIM_ZONE_KEY])).toBe(label);
    for (const [k, label] of Object.entries(SPECIAL_CARD_LABEL))
      expect(en(SPECIAL_CARD_KEY[k as keyof typeof SPECIAL_CARD_KEY])).toBe(label);
    for (const [k, rule] of Object.entries(SPECIAL_CARD_TITLE))
      expect(en(SPECIAL_PROMPT_KEY[k as keyof typeof SPECIAL_PROMPT_KEY])).toBe(rule.prompt);
    for (const [k, label] of Object.entries(TIER_LABEL))
      expect(en(PLAYER_TIER_KEY[k as keyof typeof PLAYER_TIER_KEY])).toBe(label);
    for (const [k, label] of Object.entries(TIE_BREAKER_LABEL)) {
      expect(en(TIE_BREAKER_KEY[k as keyof typeof TIE_BREAKER_KEY])).toBe(label);
      expect(tieBreakerLabel(en, label)).toBe(label);
    }
    expect(Object.keys(NORM_BAND_LABEL)).toHaveLength(5);
  });

  it("translates the same entries into Arabic", () => {
    expect(ar(SWIM_ZONE_KEY.EN1)).not.toBe(SWIM_ZONE_LABEL.EN1);
    expect(ar(COMPETITION_FORMAT_KEY.league)).not.toBe("League");
  });
});

describe("sport names and terminology", () => {
  it.each(sportKeys)("%s: English wording is unchanged", (key) => {
    expect(sportNameOf(en, key)).toBe(SPORTS[key].name);
    expect(termsOf(en, key)).toEqual(SPORTS[key].terminology);
  });

  it.each(sportKeys)("%s: Arabic wording replaces every word", (key) => {
    const terms = termsOf(ar, key);
    for (const f of Object.keys(SPORTS[key].terminology) as (keyof typeof terms)[])
      expect(terms[f]).not.toBe(SPORTS[key].terminology[f]);
  });

  it("keeps a tenant's own wording", () => {
    const own = { ...SPORTS.football.terminology, squad: "Roster A" };
    expect(termsOf(ar, "football", own).squad).toBe("Roster A");
    expect(termsOf(ar, "football", own).event).not.toBe("Match");
  });

  it("an unknown sport falls back to the generic vocabulary", () => {
    expect(termsOf(en, "curling")).toEqual(SPORTS.generic.terminology);
  });
});

describe("set pieces, durations and sizes", () => {
  it("translates a known set piece and falls back for an unknown one", () => {
    expect(setPieceLabel(en, "corner_left", "x")).toBe("Corner (left)");
    expect(setPieceLabel(en, "new_thing", "Brand new")).toBe("Brand new");
  });

  it("matches the domain formatters in English", () => {
    for (const w of [
      { weekdays: [1, 2, 3, 4], from: "17:00", to: "21:00" },
      { weekdays: [0, 6], from: "09:00", to: "11:00" },
    ])
      expect(describePeakT(en, w as never)).toBe(describePeak(w as never));
    expect(formatMinutesT(en, 90)).toBe("1h 30m");
    expect(formatMinutesT(en, 60)).toBe("1h");
    expect(formatMinutesT(en, 45)).toBe("45m");
    expect(formatFileSizeT(en, 2.4 * 1024 * 1024)).toBe("2.4 MB");
    expect(formatFileSizeT(en, 830 * 1024)).toBe("830 KB");
    expect(formatFileSizeT(en, 10)).toBe("1 KB");
  });
});

describe("server-composed competition strings", () => {
  it("keeps English identical", () => {
    expect(roundLabel(en, "Final")).toBe("Final");
    expect(roundLabel(en, "Semi-finals")).toBe("Semi-finals");
    expect(roundLabel(en, "Matchday 3")).toBe("Matchday 3");
    expect(roundLabel(en, "Round of 16")).toBe("Round of 16");
    expect(roundLabel(en, "Session 2")).toBe("Session 2");
    expect(pointsRuleLabel(en, "Win 3 · Draw 1 · Loss 0")).toBe("Win 3 · Draw 1 · Loss 0");
    expect(pointsRuleLabel(en, "Win 2 · no draws · Loss 1")).toBe("Win 2 · no draws · Loss 1");
    expect(pointsRuleLabel(en, "Placings score 9-7-6")).toBe("Placings score 9-7-6");
    expect(pointsRuleLabel(en, "Knockout — the winner goes through")).toBe(
      "Knockout — the winner goes through",
    );
    expect(deciderLabel(en, "Penalties")).toBe("Penalties");
    expect(deciderLabel(en, "Hantei (judges' decision)")).toBe("Hantei (judges' decision)");
    expect(scorerLabel(en, "Goals")).toBe("Goals");
  });

  it("translates them and leaves unknown text alone", () => {
    expect(roundLabel(ar, "Matchday 3")).not.toBe("Matchday 3");
    expect(roundLabel(ar, "Matchday 3")).toContain("3");
    expect(pointsRuleLabel(ar, "Win 3 · Draw 1 · Loss 0")).not.toContain("Win");
    expect(roundLabel(ar, "Grand final")).toBe("Grand final");
  });
});

describe("validationMessage", () => {
  const today = "2026-10-04";
  const raws: string[] = [];
  const push = (m: string | null | undefined) => {
    if (m) raws.push(m);
  };
  const pushAll = (list: readonly { message: string }[]) => list.forEach((e) => push(e.message));

  it("collects domain sentences", () => {
    push(validateSpecialCard({ kind: "x", title: null }).kind);
    for (const kind of Object.keys(SPECIAL_CARD_TITLE)) {
      push(validateSpecialCard({ kind, title: null }).title);
      push(validateSpecialCard({ kind, title: "x".repeat(41) }).title);
    }
    push(validateCommunicationPrefs({ channels: [], language: "en" } as never));
    push(validateCommunicationPrefs({ channels: ["push", "push"], language: "en" } as never));
    push(validateCommunicationPrefs({ channels: ["pigeon"], language: "en" } as never));
    push(validateCommunicationPrefs({ channels: ["push"], language: "fr" } as never));
    const doc = { type: "passport", label: null, number: null, issuedOn: null, expiresOn: null };
    push(validateDocumentDraft({ ...doc, type: "nope" } as never, today));
    push(validateDocumentDraft({ ...doc, type: "other" } as never, today));
    push(validateDocumentDraft({ ...doc, label: "x".repeat(61) } as never, today));
    push(validateDocumentDraft({ ...doc, number: "!" } as never, today));
    push(validateDocumentDraft({ ...doc, issuedOn: "yesterday" } as never, today));
    push(validateDocumentDraft({ ...doc, expiresOn: "tomorrow" } as never, today));
    push(validateDocumentDraft({ ...doc, issuedOn: "2027-01-01" } as never, today));
    push(
      validateDocumentDraft(
        { ...doc, issuedOn: "2025-01-02", expiresOn: "2025-01-01" } as never,
        today,
      ),
    );
    for (const type of ["passport", "national_id", "emirates_id", "gcc_id", "medical_form"])
      push(validateDocumentDraft({ ...doc, type } as never, today));
    const win = { startedOn: "2026-01-01", today };
    push(validateCheckIn({ value: null, note: null, date: today }, win));
    push(validateCheckIn({ value: -1, note: null, date: today }, win));
    push(validateCheckIn({ value: 1, note: "x".repeat(501), date: today }, win));
    push(validateCheckIn({ value: 1, note: null, date: "" }, win));
    push(validateCheckIn({ value: 1, note: null, date: "2027-01-01" }, win));
    push(validateCheckIn({ value: 1, note: null, date: "2025-01-01" }, win));
    push(validateCheer(""));
    push(validateCheer("x".repeat(500)));
    pushAll(
      validateRegistrationRequest(
        {
          athleteId: null,
          child: { firstName: "", lastName: "", dateOfBirth: "", gender: "" },
          sportKey: "",
          guardian: { firstName: "", lastName: "", email: "", phone: "abc" },
          message: "x".repeat(1001),
          acceptTerms: false,
        } as never,
        today,
        "family_app",
      ),
    );
    pushAll(
      validateRegistrationRequest(
        {
          athleteId: null,
          child: { firstName: "A", lastName: "B", dateOfBirth: "2099-01-01", gender: "male" },
          sportKey: "football",
          guardian: { firstName: "A", lastName: "B", email: "a@b.co", phone: null },
        } as never,
        today,
        "family_app",
      ),
    );
    const pick = {
      name: "Yusuf",
      relationship: "parent",
      validFrom: today,
      validUntil: null,
      days: null,
      phone: null,
    };
    push(validatePickupAuthorisation({ ...pick, name: "" } as never));
    push(validatePickupAuthorisation({ ...pick, relationship: "x" } as never));
    push(validatePickupAuthorisation({ ...pick, validFrom: "" } as never));
    push(validatePickupAuthorisation({ ...pick, validUntil: "2020-01-01" } as never));
    push(validatePickupAuthorisation({ ...pick, days: [] } as never));
    push(validatePickupAuthorisation({ ...pick, phone: "1" } as never));
    const card = {
      allergies: [],
      conditions: [],
      emergencyContacts: [{ name: "Sam", phone: "123456789" }],
    };
    push(validateMedicalCard({ ...card, emergencyContacts: [] } as never));
    push(validateMedicalCard({ ...card, emergencyContacts: [{ name: "", phone: "1" }] } as never));
    push(
      validateMedicalCard({ ...card, emergencyContacts: [{ name: "Sam", phone: "1" }] } as never),
    );
    push(
      validateMedicalCard({
        ...card,
        allergies: [{ name: "", severity: "mild", action: "" }],
      } as never),
    );
    push(
      validateMedicalCard({
        ...card,
        allergies: [{ name: "Nuts", severity: "severe", action: "" }],
      } as never),
    );
    push(validateMedicalCard({ ...card, conditions: [{ name: "" }] } as never));
    const inc = {
      kind: "injury",
      occurredAt: "2026-10-01T10:00:00.000Z",
      description: "He fell during the warm-up.",
      bodyPart: "Knee",
      firstAidGiven: "Ice",
      suspectedConcussion: false,
    };
    const now = new Date("2026-10-04T00:00:00Z");
    push(validateIncidentDraft({ ...inc, kind: "x" } as never, now));
    push(validateIncidentDraft({ ...inc, occurredAt: "soon" } as never, now));
    push(validateIncidentDraft({ ...inc, occurredAt: "2027-01-01T00:00:00.000Z" } as never, now));
    push(validateIncidentDraft({ ...inc, description: "short" } as never, now));
    push(validateIncidentDraft({ ...inc, bodyPart: "" } as never, now));
    push(validateIncidentDraft({ ...inc, firstAidGiven: "" } as never, now));
    push(
      validateIncidentDraft({ ...inc, kind: "illness", suspectedConcussion: true } as never, now),
    );
    const sig = {
      typedName: "Sam Lee",
      drawnSvgPath: "",
      signerName: { firstName: "Sam", lastName: "Lee" },
      agreed: true,
    };
    push(validateSignature({ ...sig, agreed: false }));
    push(validateSignature({ ...sig, typedName: "S" }));
    push(validateSignature({ ...sig, typedName: "Someone Else" }));
    push(validateSignature(sig));
    const cl = { kind: "pre_participation", outcome: "cleared", issuedOn: today } as const;
    const inj = [{ id: "inj_1" as never }];
    push(validateClearance({ ...cl, kind: "x" } as never, today, inj));
    push(validateClearance({ ...cl, outcome: "x" } as never, today, inj));
    push(validateClearance({ ...cl, issuedOn: "2027-01-01" }, today, inj));
    push(validateClearance({ ...cl, outcome: "cleared_with_restrictions" }, today, inj));
    push(validateClearance({ ...cl, restrictions: "x".repeat(201) }, today, inj));
    push(validateClearance({ ...cl, kind: "return_to_play" }, today, inj));
    push(
      validateClearance({ ...cl, kind: "return_to_play", injuryId: "inj_2" as never }, today, inj),
    );
    expect(raws.length).toBeGreaterThan(50);
  });

  it("never falls back to the generic message for a domain sentence, and keeps English identical", () => {
    for (const raw of raws) {
      expect(validationMessage(en, raw), raw).toBe(raw);
      expect(validationMessage(ar, raw), raw).not.toBe(validationMessage(ar, "unmapped sentence"));
    }
  });

  it("shows the generic localised message for an unknown sentence, never the English", () => {
    expect(validationMessage(ar, "Something brand new went wrong")).toBe(
      ar("mobile.validation.generic"),
    );
    expect(validationMessage(en, null)).toBeNull();
  });

  it("covers the refund amount checks the refund screen mirrors", () => {
    expect(checkRefundAmount(0, 100)).toBe("Enter a positive amount");
  });
});
