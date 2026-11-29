import { describe, expect, it } from "vitest";
import {
  OCR_DOCUMENT_KINDS,
  OCR_FIELDS,
  OCR_JOB_STATUSES,
  canTransitionOcrJob,
  confidenceBand,
  editField,
  mrzCheckDigit,
  parseMrz,
  processExtraction,
  reviewState,
  type ExtractedField,
} from "../index";

// ICAO 9303 specimen documents.
const TD3 = [
  "P<UTOERIKSSON<<ANNA<MARIA".padEnd(44, "<"),
  "L898902C36UTO7408122F1204159ZE184226B<<<<<10",
];
const TD1 = [
  "I<UTOD231458907".padEnd(30, "<"),
  "7408122F1204159UTO<<<<<<<<<<<6",
  "ERIKSSON<<ANNA<MARIA".padEnd(30, "<"),
];
const NOW = new Date("2026-10-17T00:00:00Z");
const e = (key: string, value: string | null, confidence = 0.95): ExtractedField => ({
  key,
  value,
  confidence,
  source: "engine",
});

describe("MRZ", () => {
  it("computes ICAO check digits", () => {
    expect(mrzCheckDigit("L898902C3")).toBe(6);
    expect(mrzCheckDigit("740812")).toBe(2);
  });

  it("parses a passport (TD3)", () => {
    expect(parseMrz(TD3, NOW)).toEqual({
      format: "td3",
      documentCode: "P",
      issuingState: "UTO",
      documentNumber: "L898902C3",
      nationality: "UTO",
      birthDate: "1974-08-12",
      expiryDate: "2012-04-15",
      sex: "F",
      surname: "ERIKSSON",
      givenNames: "ANNA MARIA",
      valid: true,
    });
  });

  it("parses an ID card (TD1)", () => {
    const m = parseMrz(TD1, NOW);
    expect(m).toMatchObject({ format: "td1", documentNumber: "D23145890", valid: true });
  });

  it("detects a visa and a failed check digit", () => {
    expect(parseMrz(["V" + TD3[0]!.slice(1), TD3[1]!], NOW)?.format).toBe("mrva");
    const tampered = parseMrz([TD3[0]!, TD3[1]!.replace("L898902C3", "L898902C4")], NOW);
    expect(tampered?.valid).toBe(false);
  });

  it("rejects text that is not an MRZ", () => {
    expect(parseMrz(["hello"], NOW)).toBeNull();
  });
});

describe("processExtraction", () => {
  it("fills missing identity fields from a valid MRZ and flags disagreement", () => {
    const out = processExtraction(
      "passport",
      { fields: [e("surname", "ERIKSSON"), e("document_number", "L898902C8")], mrzLines: TD3 },
      NOW,
    );
    const by = Object.fromEntries(out.map((x) => [x.key, x]));
    expect(by.birth_date).toMatchObject({ value: "1974-08-12", source: "mrz" });
    expect(by.surname?.confidence).toBe(0.99);
    expect(by.document_number?.issue).toBe("mrz_mismatch");
    expect(reviewState("passport", out).canConfirm).toBe(false);
  });

  it("returns every field of the kind, marking missing required ones", () => {
    const out = processExtraction("receipt", { fields: [e("total", "1250"), e("noise", "x")] });
    expect(out.map((x) => x.key)).toEqual(OCR_FIELDS.receipt.map((s) => s.key));
    expect(out.find((x) => x.key === "merchant_name")?.issue).toBe("missing");
    expect(out.find((x) => x.key === "tax")?.issue).toBeUndefined();
  });

  it("checks invoice totals in minor units", () => {
    const fields = [e("subtotal", "1000"), e("tax", "50"), e("total", "1100")];
    expect(processExtraction("invoice", { fields }).find((x) => x.key === "total")?.issue).toBe(
      "totals_mismatch",
    );
    fields[2] = e("total", "1050");
    expect(
      processExtraction("invoice", { fields }).find((x) => x.key === "total")?.issue,
    ).toBeUndefined();
  });

  it("flags low confidence and bad formats", () => {
    const out = processExtraction("certificate", {
      fields: [e("title", "First aid", 0.5), e("issued_on", "12/03/2026")],
    });
    expect(out.find((x) => x.key === "title")?.issue).toBe("low_confidence");
    expect(out.find((x) => x.key === "issued_on")?.issue).toBe("invalid_format");
  });
});

describe("review", () => {
  it("lets a person resolve a flag by editing", () => {
    expect(editField("passport", "document_number", "L898902C3")).toEqual({
      key: "document_number",
      value: "L898902C3",
      confidence: 1,
      source: "user",
    });
    expect(editField("receipt", "issued_on", "yesterday").issue).toBe("invalid_format");
    expect(() => editField("receipt", "nope", "x")).toThrow();
  });

  it("non-identity kinds confirm with low-confidence fields but not missing ones", () => {
    const fields = processExtraction("receipt", {
      fields: [
        e("merchant_name", "Cafe", 0.4),
        e("issued_on", "2026-10-01"),
        e("currency", "AED"),
        e("total", "900"),
      ],
    });
    expect(reviewState("receipt", fields)).toEqual({
      attention: [{ key: "merchant_name", issue: "low_confidence" }],
      canConfirm: true,
    });
  });

  it("bands confidence", () => {
    expect([0.95, 0.7, 0.2].map(confidenceBand)).toEqual(["high", "medium", "low"]);
  });
});

describe("job lifecycle", () => {
  it("ends in review and only a person confirms", () => {
    expect(canTransitionOcrJob("processing", "needs_review")).toBe(true);
    expect(canTransitionOcrJob("processing", "confirmed")).toBe(false);
    expect(canTransitionOcrJob("failed", "queued")).toBe(true);
    for (const s of ["confirmed", "discarded", "expired"] as const)
      for (const t of OCR_JOB_STATUSES) expect(canTransitionOcrJob(s, t)).toBe(false);
  });

  it("every kind has at least one required field", () => {
    for (const k of OCR_DOCUMENT_KINDS) expect(OCR_FIELDS[k].some((s) => s.required)).toBe(true);
  });
});
