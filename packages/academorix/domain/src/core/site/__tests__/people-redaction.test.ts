import { describe, expect, it } from "vitest";

import {
  PEOPLE_PLACEHOLDER_NOTE,
  PERSON_ID_PREFIXES,
  peopleDataLeft,
  peopleRedactor,
  redactPeople,
} from "../people-redaction";

/*
 * ACA-2896: people redaction before support triage and the operator assistant call an AI
 * provider. The fixture set below is the acceptance list: every name, e-mail, phone and person id
 * in it must be gone from what the model would see (no false negatives), and the redaction must
 * come back exactly on the server for display. All people here are invented.
 */

interface Fixture {
  label: string;
  text: string;
  /** Every value that must not reach the model. */
  secrets: string[];
  /** Words that should survive (the request must still read as a request). */
  keeps?: string[];
  knownNames?: string[];
}

const FIXTURES: Fixture[] = [
  // ---- names, English
  {
    label: "a child's name after a relationship cue",
    text: "Hi, my son Zayd Al Nuaimi can't log in to the app since Monday.",
    secrets: ["Zayd", "Nuaimi"],
    keeps: ["log in", "Monday", "app"],
  },
  {
    label: "a name at the start of a sentence, two words",
    text: "Tamim Rashed was charged twice for the March invoice.",
    secrets: ["Tamim", "Rashed"],
    keeps: ["charged twice", "March invoice"],
  },
  {
    label: "a given name alone at the start of a sentence, any case",
    text: "omar can't see his schedule. Layla can.",
    secrets: ["omar", "Layla"],
    keeps: ["schedule"],
  },
  {
    label: "a capitalised name inside a sentence",
    text: "Please move Kenji to the U12 squad on Saturdays.",
    secrets: ["Kenji"],
    keeps: ["U12 squad", "Saturdays"],
  },
  {
    label: "greeting and sign-off",
    text: "Dear Support,\nThe receipt shows the wrong amount.\nRegards,\nGwendolyn Okafor",
    secrets: ["Gwendolyn", "Okafor"],
    keeps: ["receipt", "wrong amount"],
  },
  {
    label: "an honorific with a full stop",
    text: "Mr. Quentin asked about the refund.",
    secrets: ["Quentin"],
    keeps: ["refund"],
  },
  {
    label: "a possessive keeps its 's outside the placeholder",
    text: "I paid for Priya's trial but it shows unpaid.",
    secrets: ["Priya"],
    keeps: ["'s trial", "unpaid"],
  },
  {
    label: "a lower-case name after a cue",
    text: "my daughter sara khalid needs a new password",
    secrets: ["sara", "khalid"],
    keeps: ["new password"],
  },
  {
    label: "a name the caller knows, in any case",
    text: "Coach PATRICIA NWOSU said bianca needs a kit size change.",
    secrets: ["PATRICIA", "NWOSU", "bianca"],
    knownNames: ["Patricia Nwosu", "Bianca Ferreira"],
    keeps: ["kit size"],
  },
  // ---- names, Arabic
  {
    label: "Arabic: my son + name",
    text: "ابني جاسر لا يستطيع تسجيل الدخول",
    secrets: ["جاسر"],
    keeps: ["لا يستطيع تسجيل الدخول"],
  },
  {
    label: "Arabic: his name is + full name with a family name",
    text: "اسمه عمر الحمادي ويحتاج إلى تغيير الفريق",
    secrets: ["عمر", "الحمادي"],
    keeps: ["تغيير الفريق"],
  },
  {
    label: "Arabic: a name chain with بن",
    text: "تم خصم المبلغ مرتين من حساب سيف بن راشد",
    secrets: ["سيف", "راشد"],
    keeps: ["مرتين"],
  },
  {
    label: "Arabic: عبد الله and أبو",
    text: "المدرب عبد الله طلب تغيير موعد الحصة، وأبو خالد لم يستلم الفاتورة",
    secrets: ["عبد الله", "أبو خالد"],
    keeps: ["تغيير موعد الحصة"],
  },
  {
    label: "Arabic: a given name with a و prefix and with marks",
    text: "سجلت مريم وفاطمة لكن عُمَر لم يظهر في القائمة",
    secrets: ["مريم", "فاطمة", "عُمَر"],
    keeps: ["لم يظهر في القائمة"],
  },
  {
    label: "Arabic: a guardian signs off",
    text: "شكرا\nتحياتي، هند المنصوري",
    secrets: ["هند", "المنصوري"],
  },
  {
    label: "Arabic: an unknown first name after a cue",
    text: "ابنتي جيهان مسجلة في فريق تحت ١٢",
    secrets: ["جيهان"],
  },
  // ---- mixed right-to-left text
  {
    label: "mixed: English cue, Arabic name",
    text: "My son \u202Bعبدالرحمن\u202C can't open the invoice.",
    secrets: ["عبدالرحمن"],
    keeps: ["open the invoice"],
  },
  {
    label: "mixed: Arabic cue, Latin name, bidi marks inside",
    text: "ابني \u200FYoussef\u200F لم يحضر التدريب أمس",
    secrets: ["Youssef"],
  },
  {
    label: "mixed: an e-mail and a phone inside Arabic text",
    text: "يرجى التواصل على jumana.k@example.ae أو \u200E+971 50 123 4567\u200E",
    secrets: ["jumana.k@example.ae", "123 4567"],
  },
  // ---- e-mails
  {
    label: "e-mails, plain and spelled out",
    text: "Send it to Parent.One+club@mail.example.com or faris at example dot org please.",
    secrets: ["Parent.One+club@mail.example.com", "faris at example dot org"],
    keeps: ["Send it to", "please"],
  },
  // ---- phones, UAE and international
  {
    label: "UAE mobile and landline formats",
    text: "Call 050 123 4567, 0502223344, +971-50-765-4321, 00971 4 321 9876 or 04 555 0199.",
    secrets: ["050 123 4567", "0502223344", "+971-50-765-4321", "00971 4 321 9876", "04 555 0199"],
  },
  {
    label: "international formats",
    text: "UK +44 20 7946 0958, US +1 (415) 555-0132, India +91 98765 43210, (020) 7946 0959.",
    secrets: ["7946 0958", "555-0132", "98765 43210", "7946 0959"],
  },
  {
    label: "Arabic-Indic digits",
    text: "رقمي ٠٥٠١٢٣٤٥٦٧ والرقم الآخر ۰۵۵۹۸۷۶۵۴۳",
    secrets: ["٠٥٠١٢٣٤٥٦٧", "۰۵۵۹۸۷۶۵۴۳"],
  },
  // ---- ids
  {
    label: "athlete, person and user ids",
    text: "See ath_01jd3k9x7q2m5n8p4r6t0v1w2y and per_01jd3k9x7q2m5n8p4r6t0v1w3z, also usr_7f3k2.",
    secrets: ["ath_01jd3k9x7q2m5n8p4r6t0v1w2y", "per_01jd3k9x7q2m5n8p4r6t0v1w3z", "usr_7f3k2"],
  },
];

describe("people redaction: the fixture set (no false negatives)", () => {
  it.each(FIXTURES)("$label", (f) => {
    const r = peopleRedactor({ knownNames: f.knownNames });
    const out = r.redact(f.text);
    for (const s of f.secrets) expect(out, `"${s}" leaked: ${out}`).not.toContain(s);
    for (const k of f.keeps ?? []) expect(out, `"${k}" was lost: ${out}`).toContain(k);
    expect(r.total()).toBeGreaterThan(0);
    // Server-side restore gives the text back (bidi marks aside: they are dropped first).
    expect(r.restore(out)).toBe(f.text.replace(/[\u200E\u200F\u202A-\u202E]/g, ""));
  });
});

describe("people redaction: placeholders", () => {
  it("the same value keeps its placeholder across texts of one request", () => {
    const r = peopleRedactor();
    const a = r.redact("Hi, my son Zayd can't log in. Email zayd.dad@example.com");
    const b = r.redact("Operator: is Zayd on the U10 team? Reply to ZAYD.DAD@example.com");
    expect(a).toContain("[name 1]");
    expect(b).toContain("[name 1]");
    expect(a).toContain("[email 1]");
    expect(b).toContain("[email 1]");
    expect(r.counts()).toEqual({ name: 2, email: 2, phone: 0, id: 0 });
  });

  it("one phone written two ways is one placeholder", () => {
    const r = peopleRedactor();
    expect(r.redact("050 123 4567")).toBe("[phone 1]");
    expect(r.redact("+971 50 123 4567")).toBe("[phone 1]");
    expect(r.redact("00971501234567")).toBe("[phone 1]");
  });

  it("restores a model's answer that uses the placeholders, and leaves unknown ones", () => {
    const r = peopleRedactor();
    r.redact("My son Zayd Al Nuaimi, phone 050 123 4567");
    expect(
      r.restore("Hi, we fixed [name 1]'s login; we will call [phone 1]. [name 9] stays."),
    ).toBe("Hi, we fixed Zayd Al Nuaimi's login; we will call 050 123 4567. [name 9] stays.");
    expect(r.restore("[Name 1]")).toBe("Zayd Al Nuaimi");
  });

  it("never exposes the map: only counts leave the redactor", () => {
    const r = peopleRedactor();
    r.redact("my son Zayd, zayd@example.com");
    expect(Object.keys(r).sort()).toEqual(["counts", "redact", "restore", "total"]);
    expect(JSON.stringify(r.counts())).not.toMatch(/zayd/i);
  });

  it("a placeholder already in the text is not redacted again", () => {
    const r = peopleRedactor();
    expect(r.redact("[name 1] and [email 2]")).toBe("[name 1] and [email 2]");
    expect(r.total()).toBe(0);
  });
});

describe("people redaction: what stays", () => {
  it("dates, times, amounts and short numbers are not phones", () => {
    const text =
      "Paid AED 1,250.00 on 2026-11-30 14:30 for invoice 4567, booking 30/11/2026, ref INV-2026000123.";
    const { text: out, counts } = redactPeople(text);
    expect(out).toBe(text);
    expect(counts.phone).toBe(0);
  });

  it("product words, places and calendar words are not names", () => {
    const text =
      "Since Monday the Console shows an error on Settings in Chrome on my iPhone in Abu Dhabi.";
    expect(redactPeople(text).text).toBe(text);
  });

  it("the academy's own name is kept when the caller says so", () => {
    const text = "Is Desert Falcons Academy on the Pro plan?";
    expect(redactPeople(text, { keep: ["Desert Falcons Academy"] }).text).toBe(text);
    expect(redactPeople(text).text).not.toContain("Falcons");
  });

  it("Arabic function words and everyday words are not names", () => {
    const text = "لا يستطيع تسجيل الدخول إلى التطبيق منذ يوم الاثنين";
    expect(redactPeople(text).text).toBe(text);
  });

  it("على (on) is not علي (Ali)", () => {
    expect(redactPeople("على الحساب").text).toBe("على الحساب");
    expect(redactPeople("علي يحتاج").text).not.toContain("علي");
  });

  it("a non-person id is kept; every person id prefix is replaced", () => {
    expect(redactPeople("ten_01jd3k9x7q2m5n8p4r6t0v1w2y").text).toBe(
      "ten_01jd3k9x7q2m5n8p4r6t0v1w2y",
    );
    for (const p of PERSON_ID_PREFIXES)
      expect(redactPeople(`id ${p}_01jd3k9x7q`).text, p).toBe("id [id 1]");
  });
});

describe("peopleDataLeft (the ai service's residual check)", () => {
  it("finds an e-mail, a phone or a person id still in a text", () => {
    expect(peopleDataLeft("write to a@b.co")).toEqual(["email"]);
    expect(peopleDataLeft("call +971 50 123 4567")).toEqual(["phone"]);
    expect(peopleDataLeft("ath_01jd3k9x7q2m5n8p4r6t0v1w2y")).toEqual(["id"]);
    expect(peopleDataLeft("on 2026-11-30, AED 1,250")).toEqual([]);
  });

  it("a redacted text has none left", () => {
    for (const f of FIXTURES) {
      const out = peopleRedactor({ knownNames: f.knownNames }).redact(f.text);
      expect(peopleDataLeft(out), out).toEqual([]);
    }
  });

  it("the system-prompt note names every placeholder kind", () => {
    for (const k of ["[name 1]", "[email 1]", "[phone 1]", "[id 1]"])
      expect(PEOPLE_PLACEHOLDER_NOTE).toContain(k);
  });
});
