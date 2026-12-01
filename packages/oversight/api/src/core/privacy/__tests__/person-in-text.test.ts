import { describe, expect, it } from "vitest";

import { holdsAPerson, PERSON_IN_TEXT, personInTextRefusal, refuseAPerson } from "../index";

/*
 * What the rule recognises as a person in free text, by itself and in any script. The fixture's
 * contract suite (`contract.screening.test.ts`) runs the same rule through every field of the API.
 */

const PEOPLE = {
  reference: "Seen with ATH-0000 on the court",
  email: "Write to somebody@example.com about it",
  digits: "Their number is 0501234567 on the form",
  arabicDigits: "رقمه ٠٥٠١٢٣٤٥٦٧ في الاستمارة",
  persianDigits: "شماره ۰۹۱۲۳۴۵۶۷۸ است",
  birth: "The date of birth is on the form",
  dottedPhone: "Call 050.123.4567 after training",
  bracketPhone: "Call (050) 123 4567 after training",
  bornNumeric: "Born 15/03/2012 according to the form",
  dobIso: "DOB: 2012-03-15",
  arabicBorn: "مولود ١٥/٠٣/٢٠١٢ حسب الاستمارة",
} as const;
const CLEAN = "The renewed check was verified and the coach left sessions on the day.";

describe("what is a person in free text", () => {
  it("catches the digits of any script and says no for a plain sentence", () => {
    for (const text of Object.values(PEOPLE)) expect(holdsAPerson(text), text).toBe(true);
    expect(holdsAPerson("هاتفها ٠٥٠ ١٢٣ ٤٥٦٧")).toBe(true);
    expect(holdsAPerson(CLEAN)).toBe(false);
    expect(holdsAPerson("Two coaches and 12 sessions this week")).toBe(false);
    expect(holdsAPerson("مدربان و١٢ حصة هذا الأسبوع")).toBe(false);
  });

  it("does not take the product's own references, dates and counts for a person", () => {
    for (const text of [
      "Raised again in ref C-2026-014 after the visit",
      "See case CC-2026-027 and request REQ-2026-0115",
      "Licence SP-AUH-2024-0618 was renewed (see AUD-2026-118300)",
      "Reviewed on 2026-11-20 and again on 20/11/2026",
      "The 2024 2025 season and the 2024-2025 season and 2024/25",
      "Kids aged 12 13 14 15 16 17 train together",
      "الحالة CC-2026-027 والطلب REQ-2026-0115 بتاريخ ٢٠٢٦-١١-٢٠",
    ])
      expect(holdsAPerson(text), text).toBe(false);
  });

  it("still refuses a phone or an identity number however it is written, and a date of birth", () => {
    for (const text of [
      "call 050.123.4567",
      "call (050) 123-4567",
      "call 050 123 4567 or 0501234567",
      "identity 784-1990-1234567-1",
      "born 15/03/2012",
      "born 15.3.12",
      "dob 2012-03-15",
      "Date of birth 15-03-2012",
      "مولود ١٥/٠٣/٢٠١٢",
      "تاريخ الميلاد: ١٥-٠٣-٢٠١٢",
      "seen with ATH-0000 on 2026-11-20",
      "CC-2026-027 and call 0501234567",
      "ref C-2026-014 call 050.123.4567",
    ])
      expect(holdsAPerson(text), text).toBe(true);
  });
});

describe("the refusal", () => {
  class Refused extends Error {
    constructor(readonly refusal: ReturnType<typeof personInTextRefusal>) {
      super(refusal.message);
    }
  }
  const raise = (r: ReturnType<typeof personInTextRefusal>): never => {
    throw new Refused(r);
  };

  it("names the field and the reason, and carries none of the text", () => {
    const r = personInTextRefusal("note");
    expect(r.code).toBe("invalid_argument");
    expect(r.reason).toBe(PERSON_IN_TEXT);
    expect(PERSON_IN_TEXT).toBe("person_in_text");
    expect(r.fields.map((f) => f.field)).toEqual(["note"]);
    expect(JSON.stringify(r)).not.toContain("ATH-0000");
  });

  it("is raised through the caller's own error, and keeps quiet for clean text or none", () => {
    expect(() => refuseAPerson("note", CLEAN, raise)).not.toThrow();
    expect(() => refuseAPerson("note", undefined, raise)).not.toThrow();
    expect(() => refuseAPerson("note", "", raise)).not.toThrow();
    expect(() => refuseAPerson("grounds", PEOPLE.arabicDigits, raise)).toThrow(Refused);
    let caught: unknown;
    try {
      refuseAPerson("grounds", PEOPLE.email, raise);
    } catch (e) {
      caught = e;
    }
    expect((caught as Refused).refusal.fields[0]!.field).toBe("grounds");
  });
});
