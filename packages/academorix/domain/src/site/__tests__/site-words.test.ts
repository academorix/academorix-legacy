import { describe, expect, it } from "vitest";

import {
  OVERRIDABLE_PHRASES,
  SITE_WORD_GROUPS,
  blockingWordProblem,
  checkOverride,
  checkPlatformWord,
  classifyWord,
  fillWord,
  isSiteWordKey,
  missingLocales,
  overridablePhrase,
  policyLocalesToCheck,
  policyNeedsReview,
  policyProblems,
  policyWrittenLocales,
  policyRichProblems,
  policyReview,
  resolveWordsFor,
  trialTermsProblem,
  wordNeeds,
  wordPlaceholders,
  SITE_WORD_LOCALES,
  type SitePolicyContent,
  type SiteWordCheck,
} from "../site-words";

/** The three languages that shipped before the fifteen; a language with no text yet is `empty`. */
const core = (c: SiteWordCheck[]): SiteWordCheck[] =>
  c.filter((p) => ["en", "ar", "ru"].includes(p.locale));

describe("word keys and placeholders", () => {
  it("accepts <area>.<path> keys only", () => {
    expect(isSiteWordKey("frame.stickyTitle")).toBe(true);
    expect(isSiteWordKey("kinds.faq.0.q")).toBe(true);
    expect(isSiteWordKey("forms.errors.name_missing")).toBe(true);
    for (const bad of ["frame", "Frame.x", "frame.", "frame.a b", ".x", "a.b".padEnd(90, "c")])
      expect(isSiteWordKey(bad)).toBe(false);
  });

  it("reads and fills {placeholders}; a missing one stays visible", () => {
    expect(wordPlaceholders("{name}, {date} and {name}")).toEqual(["date", "name"]);
    expect(wordPlaceholders("no placeholders")).toEqual([]);
    expect(fillWord("Hi {name}, {x}", { name: "Elite" })).toBe("Hi Elite, {x}");
  });
});

describe("plural forms", () => {
  it("a language needs only the plural forms its rules can pick", () => {
    expect(wordNeeds("org.title.few", "en")).toBe(false);
    expect(wordNeeds("org.title.few", "ar")).toBe(true);
    expect(wordNeeds("org.title.few", "ru")).toBe(true);
    expect(wordNeeds("org.title.zero", "ru")).toBe(false);
    expect(wordNeeds("live.groupsTwo", "ru")).toBe(false);
    expect(wordNeeds("live.groupsTwo", "ar")).toBe(true);
    expect(wordNeeds("frame.close", "en")).toBe(true);
    expect(missingLocales("org.title.few", { ar: "x", ru: "y" })).toEqual([]);
    expect(missingLocales("frame.close", { en: "Close", ar: " " })).toEqual(
      SITE_WORD_LOCALES.filter((l) => l !== "en"),
    );
    // The fifteen: the plural forms each language's rules can pick (CLDR), none for Chinese but other.
    expect(wordNeeds("org.title.few", "fr")).toBe(false);
    expect(wordNeeds("org.title.many", "fr")).toBe(false);
    expect(wordNeeds("org.title.many", "ru")).toBe(true);
    expect(wordNeeds("org.title.one", "zh-Hans")).toBe(false);
    expect(wordNeeds("org.title.other", "zh-Hans")).toBe(true);
    expect(wordNeeds("org.title.one", "hi")).toBe(true);
    expect(wordNeeds("live.groupsFew", "pt-BR")).toBe(false);
    expect(missingLocales("org.title.few", { ar: "x", ru: "y" })).toEqual([]);
  });
});

describe("plural forms keep their own placeholders", () => {
  it("a plural form is not held to English's placeholders", () => {
    // English has no `two` form, so nothing is missing and nothing is compared.
    expect(checkPlatformWord("org.branches.two", "label", { ar: "فرعان", ru: "x" })).toEqual([]);
    expect(
      checkPlatformWord("org.branches.few", "label", {
        en: "{count} branches",
        ar: "{count} فروع",
        ru: "{count} филиала",
      }),
    ).toEqual([]);
  });
});

describe("ICU rules in a platform phrase", () => {
  const en = "{count, plural, one {# branch} other {# branches}}";
  const probs = (locale: string, t: string) =>
    checkPlatformWord("org.x", "label", { en, [locale]: t })
      .filter((p) => p.locale === locale)
      .map((p) => p.problem);

  it("accepts valid plural forms for the language", () => {
    expect(probs("ru", "{count, plural, one {#} few {#} many {#} other {#}}")).toEqual([]);
    expect(probs("zh-Hans", "{count, plural, other {# 个}}")).toEqual([]);
    expect(probs("de", "{count, plural, one {#} other {#}}")).toEqual([]);
  });

  it("refuses broken braces, a missing other, and a form the language does not have", () => {
    expect(probs("de", "{count, plural, one {#} other {#}")).toContain("icu_broken");
    expect(probs("de", "{count, plural, one {#} few {#}}")).toContain("plural_other_missing");
    const bad = checkPlatformWord("org.x", "label", {
      en,
      "zh-Hans": "{count, plural, one {#} other {#}}",
    }).find((p) => p.problem === "plural_form_invalid");
    expect(bad).toEqual({
      locale: "zh-Hans",
      problem: "plural_form_invalid",
      names: ["count"],
      forms: ["one"],
    });
    // Blocking: the draft cannot be sent with a plural the language cannot pick.
    expect(blockingWordProblem({ locale: "de", problem: "plural_form_invalid" })).toBe(true);
  });
});

describe("the fixed list of phrases an academy may reword", () => {
  it("has fourteen phrases in the editor's five groups, each key once", () => {
    expect(OVERRIDABLE_PHRASES).toHaveLength(14);
    expect(new Set(OVERRIDABLE_PHRASES.map((p) => p.key)).size).toBe(14);
    for (const g of SITE_WORD_GROUPS)
      expect(OVERRIDABLE_PHRASES.some((p) => p.group === g)).toBe(true);
    for (const p of OVERRIDABLE_PHRASES) {
      expect(isSiteWordKey(p.key)).toBe(true);
      expect(p.max.ru).toBeGreaterThanOrEqual(p.max.en);
    }
  });

  it("checks an override against the phrase's limit, links, markup and placeholders", () => {
    const main = overridablePhrase("content.bookTrial")!;
    expect(checkOverride(main, "en", "Book a place", "Book a trial")).toEqual([]);
    expect(checkOverride(main, "en", "  ", "Book a trial")).toEqual([
      { locale: "en", problem: "empty" },
    ]);
    const long = checkOverride(main, "en", "Book a free place for your child today", "Book");
    expect(long).toEqual([{ locale: "en", problem: "too_long", limit: 32, length: 38 }]);
    expect(checkOverride(main, "ru", "я".repeat(40), "x")).toEqual([]);
    expect(checkOverride(main, "ru", "я".repeat(41), "x")[0]!.problem).toBe("too_long");
    const probs = (t: string) => checkOverride(main, "en", t, "Book {name}").map((c) => c.problem);
    expect(probs("see https://x.example")).toContain("has_link");
    expect(probs("write to a@b.example")).toContain("has_link");
    expect(probs("buy <b>now</b>")).toContain("has_markup");
    expect(probs("two\nlines")).toContain("has_line_break");
    expect(probs("Book {name}")).toEqual([]);
    expect(probs("Book")).toEqual([]);
    expect(probs("Book {other}")).toEqual(["placeholder_unknown"]);
  });
});

describe("a platform phrase in Ops", () => {
  it("keeps English's placeholders in every language and the kind's limit", () => {
    const done = checkPlatformWord("forms.x", "label", {
      en: "Hi {name}",
      ar: "مرحبا {name}",
      ru: "Привет {name}",
    });
    expect(core(done)).toEqual([]);
    // The twelve other languages have no text yet: a warning each, never blocking.
    expect(done.map((p) => `${p.locale}:${p.problem}`)).toEqual(
      SITE_WORD_LOCALES.filter((l) => !["en", "ar", "ru"].includes(l)).map((l) => `${l}:empty`),
    );
    expect(done.filter(blockingWordProblem)).toEqual([]);
    const c = core(
      checkPlatformWord("forms.x", "label", {
        en: "Hi {name}",
        ar: "مرحبا",
        ru: "Привет {x}",
      }),
    );
    expect(c.map((p) => `${p.locale}:${p.problem}`)).toEqual([
      "ar:placeholder_missing",
      "ru:placeholder_missing",
      "ru:placeholder_unknown",
    ]);
    const e = core(checkPlatformWord("frame.x", "button", { en: "x".repeat(41), ar: "a", ru: "" }));
    expect(e.map((p) => `${p.locale}:${p.problem}`)).toEqual(["en:too_long", "ru:empty"]);
    // An empty Arabic or Russian is a warning the draft can still be sent with; English is not.
    expect(e.filter(blockingWordProblem).map((p) => p.problem)).toEqual(["too_long"]);
    // A new language's text is held to its own limit (Chinese half, Malayalam 40% more) and to
    // English's placeholders.
    const zh = checkPlatformWord("frame.x", "button", { en: "x", "zh-Hans": "字".repeat(21) });
    expect(zh.find((p) => p.locale === "zh-Hans")).toEqual({
      locale: "zh-Hans",
      problem: "too_long",
      limit: 20,
      length: 21,
    });
    const ml = (n: number) =>
      checkPlatformWord("frame.x", "button", { en: "x", ml: "അ".repeat(n) }).find(
        (p) => p.locale === "ml",
      );
    expect(ml(56)).toBeUndefined();
    expect(ml(57)).toEqual({ locale: "ml", problem: "too_long", limit: 56, length: 57 });
    expect(checkPlatformWord("a.b", "label", { ar: "a", ru: "b" })[0]).toEqual({
      locale: "en",
      problem: "empty",
    });
  });
});

describe("classifying a phrase", () => {
  it("is deterministic and puts the fixed list under its own kinds", () => {
    expect(classifyWord("content.bookTrial", "Book a free trial")).toBe("button");
    expect(classifyWord("frame.stickyTitle", "x")).toBe("sticky");
    expect(classifyWord("email.trial", "x")).toBe("email");
    expect(classifyWord("content.sportsEyebrow", "Sports")).toBe("eyebrow");
    expect(classifyWord("forms.errors.name_missing", "Enter your name.")).toBe("state");
    expect(classifyWord("forms.guardianName", "Parent or guardian name")).toBe("form");
    expect(classifyWord("content.photos", "{count} photos")).toBe("label");
  });
});

describe("what a site is served", () => {
  const catalogue = {
    "frame.stickyTitle": { en: "Book a trial", ar: "احجز", ru: "Запись" },
    "frame.stickyTitle.free": {
      en: "First session free",
      ar: "الأولى مجانية",
      ru: "Первое бесплатно",
    },
    "frame.close": { en: "Close", ar: "إغلاق", ru: "Закрыть" },
    "org.title.few": { ar: "x", ru: "y" },
  };
  it("uses the neutral form unless the academy's trial is free; the .free keys are never sent", () => {
    const neutral = resolveWordsFor(catalogue, {}, false);
    expect(neutral.en["frame.stickyTitle"]).toBe("Book a trial");
    expect(Object.keys(neutral.en).some((k) => k.endsWith(".free"))).toBe(false);
    const free = resolveWordsFor(catalogue, {}, true);
    expect(free.ru["frame.stickyTitle"]).toBe("Первое бесплатно");
    expect(free.en["frame.close"]).toBe("Close");
    // English needs no `few` form: it is simply not there.
    expect(neutral.en["org.title.few"]).toBeUndefined();
    expect(neutral.ar["org.title.few"]).toBe("x");
  });
  it("puts the academy's own words over the platform's, per language, even over the free form", () => {
    const out = resolveWordsFor(catalogue, { "frame.stickyTitle": { en: "Come and play" } }, true);
    expect(out.en["frame.stickyTitle"]).toBe("Come and play");
    expect(out.ar["frame.stickyTitle"]).toBe("الأولى مجانية");
  });
});

describe("the trial setting", () => {
  it("a priced trial needs a positive whole number of minor units and a currency", () => {
    expect(trialTermsProblem(null)).toBeNull();
    expect(trialTermsProblem({ kind: "free" })).toBeNull();
    expect(trialTermsProblem({ kind: "priced", priceMinor: 5000, currency: "AED" })).toBeNull();
    expect(trialTermsProblem({ kind: "priced", priceMinor: 0, currency: "AED" })).toBe(
      "price_invalid",
    );
    expect(trialTermsProblem({ kind: "priced", priceMinor: 50.5, currency: "AED" })).toBe(
      "price_invalid",
    );
    expect(trialTermsProblem({ kind: "priced", priceMinor: 5000, currency: "aed" })).toBe(
      "currency_invalid",
    );
    expect(
      trialTermsProblem({ kind: "priced", priceMinor: undefined as never, currency: "AED" }),
    ).toBe("price_missing");
  });
});

const sec = (id: string, en: string): SitePolicyContent["sections"][number] => ({
  id,
  heading: { en: `H ${id}`, ar: `ع ${id}`, ru: `З ${id}` },
  paragraphs: { en: [en], ar: [`${en} ar`], ru: [`${en} ru`] },
});
const policy = (...s: SitePolicyContent["sections"]): SitePolicyContent => ({
  title: { en: "Policy", ar: "سياسة", ru: "Политика" },
  sections: s,
});

describe("policies", () => {
  it("checks a policy for the languages it is written in", () => {
    expect(policyProblems(policy(sec("cancel", "a")), ["en", "ar", "ru"])).toEqual([]);
    expect(policyProblems(policy(), ["en"])).toEqual([{ problem: "sections_none" }]);
    const bad = policy(sec("Cancel!", "a"), sec("x_y", "<b>"), sec("x_y", "ok"));
    const kinds = policyProblems(bad, ["en"]).map((p) => p.problem);
    expect(kinds).toContain("section_id_invalid");
    expect(kinds).toContain("section_id_duplicate");
    expect(kinds).toContain("has_markup");
    const noRu = policy({ ...sec("cancel", "a"), paragraphs: { en: ["a"] } });
    expect(policyProblems(noRu, ["en", "ru"])).toEqual([
      { problem: "text_missing", locale: "ru", section: "cancel" },
    ]);
  });

  it("reviews a moved template section by section", () => {
    const base = policy(
      sec("keep", "k1"),
      sec("cancel", "c1"),
      sec("refund", "r1"),
      sec("old", "o1"),
    );
    const latest = policy(
      sec("keep", "k1"),
      sec("cancel", "c2"),
      sec("refund", "r2"),
      sec("new", "n1"),
    );
    const mine = policy(
      sec("keep", "k1"),
      sec("cancel", "c1"),
      sec("refund", "r-mine"),
      sec("old", "o1"),
    );
    const rows = policyReview(base, latest, mine);
    expect(Object.fromEntries(rows.map((r) => [r.id, r.state]))).toEqual({
      keep: "same",
      cancel: "template_only",
      refund: "both",
      new: "added",
      old: "removed",
    });
    expect(policyNeedsReview(rows)).toBe(true);
    expect(policyNeedsReview(policyReview(base, base, base))).toBe(false);
    // Only the academy moved: nothing to review.
    const own = policyReview(base, base, policy(sec("keep", "k-mine"), ...base.sections.slice(1)));
    expect(own.find((r) => r.id === "keep")!.state).toBe("changed_by_you");
    expect(policyNeedsReview(own)).toBe(false);
    // The template and the academy made the same change: no decision left.
    const same = policyReview(base, latest, latest);
    expect(same.find((r) => r.id === "cancel")!.state).toBe("same");
  });
});

describe("the safe rich subset of a policy", () => {
  it("accepts headings, lists, bold and links to https, mailto, tel and a page of the site", () => {
    for (const ok of [
      "### Refunds",
      "- first\n- second",
      "We **never** share it.",
      "Write to [us](mailto:hello@academy.example) or call [the desk](tel:+971 4 555 0100).",
      "See [the refund policy](/refunds) and [the guide](https://academy.example/guide).",
    ])
      expect(policyRichProblems(ok), ok).toEqual([]);
  });

  it("refuses an unsafe link, a broken link, an unclosed bold and a heading the site does not draw", () => {
    expect(policyRichProblems("[x](javascript:alert(1))")).toContain("link_unsafe");
    expect(policyRichProblems("[x](http://academy.example)")).toContain("link_unsafe");
    expect(policyRichProblems("[x](//evil.example)")).toContain("link_unsafe");
    expect(policyRichProblems("[x]()")).toContain("link_malformed");
    expect(policyRichProblems("[](/refunds)")).toContain("link_malformed");
    expect(policyRichProblems("[x](https://academy.example")).toContain("link_malformed");
    expect(policyRichProblems("a **b")).toContain("bold_unclosed");
    for (const h of ["# One", "## Two", "#### Four", "###Tight"])
      expect(policyRichProblems(h), h).toContain("heading_unsupported");
  });

  it("is part of a policy's own problems, per language and section", () => {
    const content: SitePolicyContent = {
      title: { en: "Privacy" },
      sections: [
        {
          id: "collect",
          heading: { en: "What we collect" },
          paragraphs: { en: ["See [this](javascript:x) and **bold"] },
        },
      ],
    };
    const kinds = policyProblems(content, ["en"]).map((p) => p.problem);
    expect(kinds).toContain("link_unsafe");
    expect(kinds).toContain("bold_unclosed");
  });
});

describe("a policy in the fifteen languages", () => {
  const content = (hi: boolean): SitePolicyContent => ({
    title: {
      en: "Privacy",
      ar: "الخصوصية",
      ru: "Конфиденциальность",
      ...(hi ? { hi: "गोपनीयता" } : {}),
    },
    sections: [
      {
        id: "collect",
        heading: { en: "What", ar: "ما", ru: "Что", ...(hi ? { hi: "क्या" } : {}) },
        paragraphs: { en: ["a"], ar: ["ب"], ru: ["в"], ...(hi ? { hi: [] } : {}) },
      },
    ],
  });

  it("a language with no words at all is optional, one that was started is checked", () => {
    expect(policyWrittenLocales(content(false))).toEqual(["en", "ar", "ru"]);
    expect(policyWrittenLocales(content(true))).toEqual(["en", "ar", "hi", "ru"]);
    const written = ["en", "ar", "ru"] as const;
    expect(policyLocalesToCheck(content(false), written)).toEqual(["en", "ar", "ru"]);
    expect(policyProblems(content(false), policyLocalesToCheck(content(false), written))).toEqual(
      [],
    );
    // Hindi has a title and a heading but no paragraph: unfinished, so not allowed to go live.
    const problems = policyProblems(content(true), policyLocalesToCheck(content(true), written));
    expect(problems).toEqual([{ problem: "text_missing", locale: "hi", section: "collect" }]);
  });

  it("a link that is not safe is found in every language", () => {
    const c = content(false);
    c.sections[0]!.paragraphs.tr = ["[bak](javascript:alert(1))"];
    const found = policyProblems(c, SITE_WORD_LOCALES).filter((p) => p.problem === "link_unsafe");
    expect(found).toEqual([{ problem: "link_unsafe", locale: "tr", section: "collect" }]);
  });
});
