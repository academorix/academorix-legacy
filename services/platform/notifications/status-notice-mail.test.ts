import { describe, expect, it } from "vitest";

import {
  onePerPerson,
  statusNoticeIdempotencyKey,
  statusNoticeMail,
  wordsOk,
} from "./status-notice-mail";

/* Status email to academies (ACA-2938): the delivery's pure part. */

const words = {
  subject: { en: "Academorix: Maintenance complete", ar: "Academorix: اكتملت الصيانة" },
  text: {
    en: "Academorix: The planned maintenance is complete, and you can use sign-in again. <b>",
    ar: "Academorix: اكتملت الصيانة المجدولة",
  },
};

describe("statusNoticeMail", () => {
  it("puts English first, then Arabic right to left, escaped; the subject in the reader's language", () => {
    const en = statusNoticeMail(words, "en");
    expect(en.subject).toBe(words.subject.en);
    expect(en.html).toBe(
      '<p lang="en" dir="ltr">Academorix: The planned maintenance is complete, and you can use sign-in again. &#60;b&#62;</p>\n<p lang="ar" dir="rtl">Academorix: اكتملت الصيانة المجدولة</p>',
    );
    expect(en.text).toBe(`${words.text.en}\n\n${words.text.ar}`);
    expect(statusNoticeMail(words, "ar").subject).toBe(words.subject.ar);
    expect(statusNoticeMail(words, "ar-AE").subject).toBe(words.subject.ar);
    expect(statusNoticeMail(words, null).subject).toBe(words.subject.en);
  });
});

describe("onePerPerson", () => {
  it("sends each person once, in the first academy they were found in", () => {
    const out = onePerPerson([
      { tenantId: "t1", userIds: ["u1", "u2"] },
      { tenantId: "t2", userIds: ["u2", "u3"] },
      { tenantId: "t3", userIds: ["u1"] },
    ]);
    expect([...out.entries()]).toEqual([
      ["t1", ["u1", "u2"]],
      ["t2", ["u3"]],
    ]);
  });
});

describe("the send's keys and bounds", () => {
  it("one provider key per notice per person", () => {
    expect(statusNoticeIdempotencyKey("incident:inc_1:resolved", "usr_1")).toBe(
      "status-notice:incident:inc_1:resolved:usr_1",
    );
  });

  it("refuses empty or oversized words", () => {
    expect(wordsOk(words)).toBe(true);
    expect(wordsOk({ ...words, text: { ...words.text, ar: " " } })).toBe(false);
    expect(wordsOk({ ...words, subject: { ...words.subject, en: "x".repeat(2001) } })).toBe(false);
  });
});
