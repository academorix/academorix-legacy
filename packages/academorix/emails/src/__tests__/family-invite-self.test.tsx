import { describe, expect, it } from "vitest";

import { EMAIL_LOCALES, renderEmail, type FamilyInviteEmailProps } from "../index";

/*
 * ACA-2775: an invitation to the athlete's OWN login reads as theirs, not as a guardian's. It keeps
 * what makes the family invite safe (no child's name, the join link, "This isn't me") and says the
 * date of birth on the record is asked. English and Arabic pinned by snapshots; every language has
 * its own words.
 */

const base: FamilyInviteEmailProps = {
  academy: { name: "Elite Sports Academy" },
  joinUrl: "https://academorix.com/join/preview-token-never-real",
  expiresInDays: 7,
};

describe("family-invite for the athlete's own login", () => {
  const pinned: (typeof EMAIL_LOCALES)[number][] = ["en", "ar"];
  for (const locale of pinned)
    it(`in ${locale} (snapshot)`, async () => {
      const out = await renderEmail("family-invite", { ...base, forAthlete: true, locale });
      expect(out.html).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
      expect({ subject: out.subject, text: out.text }).toMatchSnapshot();
    });

  it("speaks to the athlete, never as a guardian, in every language", async () => {
    for (const locale of EMAIL_LOCALES) {
      const own = await renderEmail("family-invite", { ...base, forAthlete: true, locale });
      const guardian = await renderEmail("family-invite", { ...base, locale });
      expect(own.text, locale).not.toBe(guardian.text);
      expect(own.text, locale).toContain(base.joinUrl);
      expect(own.text, locale).toContain("Elite Sports Academy");
    }
    const en = await renderEmail("family-invite", { ...base, forAthlete: true, locale: "en" });
    expect(en.text).toContain("a login of your own");
    expect(en.text).toContain("date of birth");
    expect(en.text).not.toContain("parent or guardian");
  });

  it("a guardian's invite is unchanged when the flag is absent or false", async () => {
    const plain = await renderEmail("family-invite", { ...base, locale: "en" });
    const off = await renderEmail("family-invite", { ...base, forAthlete: false, locale: "en" });
    expect(off.text).toBe(plain.text);
    expect(plain.text).toContain("parent or guardian");
  });
});
