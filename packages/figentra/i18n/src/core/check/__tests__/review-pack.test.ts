import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { defineLocales, type LocaleDefinition } from "../../define-locales";
import {
  REVIEW_COLUMNS,
  REVIEW_KINDS,
  SIGN_OFF_STATUSES,
  buildPacks,
  landingEntries,
  landingPlace,
  placeOf,
  productKinds,
  recordCodeOf,
  reviewLocales,
  surfaceOf,
  toCsv,
  whereShown,
  type LandingInput,
  type LandingString,
  type PackInput,
  type ProductRules,
  type ReviewRow,
} from "../review-pack";

/*
 * The review packs (ACA-2753) driven with fixtures: a made-up set of review records, a small
 * source catalogue and a small landing, so no test names the thirteen real languages. The real
 * tree is exercised by `review-pack-cli.test.ts`.
 */

const PKG = fileURLToPath(new URL("../../../../", import.meta.url));

const DEFINITIONS = {
  en: { label: "English", nativeLabel: "English", review: "native" },
  ar: { label: "Arabic", nativeLabel: "العربية", review: "native" },
  de: { label: "German", nativeLabel: "Deutsch", review: "machine" },
  "pt-BR": { label: "Portuguese (Brazil)", nativeLabel: "Português", review: "machine" },
  // Nothing recorded: fails closed like "machine".
  qq: { label: "Unrecorded", nativeLabel: "Qq" },
  "en-XA": {
    label: "Pseudo (accented)",
    nativeLabel: "[Þšéûðö]",
    catalog: "en",
    pseudo: "accent",
    qa: true,
  },
} satisfies Readonly<Record<string, LocaleDefinition>>;

const recordsOf = (definitions: Readonly<Record<string, LocaleDefinition>>) =>
  defineLocales(definitions, { defaultLocale: "en" });
const RECORDS = recordsOf(DEFINITIONS);

const RULES: ProductRules = {
  legal: {
    patterns: [
      { match: "^familyConsent\\.", why: "consent: the first-use family consent" },
      {
        match: "^mobile\\.safety\\.consentKind\\.",
        why: "consent notice: the Consent Centre names",
      },
      {
        match: "^console\\.assistant\\.notice\\.",
        why: "legal notice: the AI notice an owner accepts",
      },
    ],
    keys: { "console.signup.terms": "acceptance statement: the terms accepted at sign-up" },
    except: {},
  },
  hosting: { keys: ["console.privacy.regionHelper"], pattern: "\\bDoha\\b" },
  detector: {
    reviewed: {},
    allow: [{ why: "not legal text", keys: ["console.misc.acceptRate"] }],
    except: { "console.misc.agreeHeld": "held by a ruling" },
  },
  consentKeys: ["familyConsent.point.storage.body"],
};

const SOURCE: Record<string, string> = {
  "console.settings.title": "Settings",
  "console.signup.terms": "I accept the terms",
  "console.assistant.notice.accept": "I have read this and accept it",
  "familyConsent.intro": "Before we start",
  "familyConsent.point.storage.body": "Stored in Qatar",
  "console.privacy.regionHelper": "Your data stays in the region",
  "console.other.where": "We host in Doha",
  "mobile.home.title": "Home",
  "mobile.safety.consentKind.photo.name": "Photo",
  "console.misc.agreeLabel": "Yes, go ahead",
  "console.misc.acceptRate": "Acceptance rate",
  "console.misc.agreeHeld": "Agreed by ruling",
  "console.misc.note": "We ask for your consent",
  "setting.theme.label": "Theme",
};

const CATALOGS: Record<string, Record<string, string>> = {
  de: {
    "console.settings.title": "Einstellungen",
    "mobile.home.title": "Startseite",
    "setting.theme.label": "Design",
    // a legal key a machine catalogue should not carry, with words other than English
    "console.signup.terms": "Ich akzeptiere die Bedingungen",
    "console.other.where": "We host in Doha",
  },
  "pt-BR": { "console.settings.title": "Configurações" },
};

const ROUTES = {
  "console.settings.title": [
    "apps/academorix/console/src/components/dashboard/settings/page.tsx",
    "apps/academorix/console/src/routes/settings.tsx",
  ],
  "mobile.home.title": ["apps/academorix/mobile/src/app/(tabs)/index.tsx"],
  "setting.theme.label": ["apps/academorix/mobile/src/components/theme-row.tsx"],
};

const text = (
  key: string,
  value: string,
  flags: Partial<Omit<LandingString, "key" | "text">> = {},
): LandingString => ({
  key,
  text: value,
  pinned: false,
  hostingClaim: false,
  legal: false,
  ...flags,
});

const LANDING: LandingInput = {
  strings: [
    text("page.trust.sections[0:hero].title", "Trust"),
    text("page.home.sections[0:hero].cta", "Trust"),
    text("siteSettings.consent.close", "Close", { legal: true }),
    text("legal.terms.sections[0:prose].paragraph", "The Academy shall keep records", {
      pinned: true,
      legal: true,
    }),
    text("page.trust.sections[2:dataResidency].map.note", "Data is kept in Doha", {
      hostingClaim: true,
      legal: true,
    }),
    text("page.about.sections[1:facts].body", "Hosted in Doha", { legal: true }),
    text("navigation.items[0].label", "Pricing"),
  ],
  isLegalKey: (key) => key.startsWith("siteSettings.consent.") || key.startsWith("legal.terms."),
  legalReason: (key) =>
    key.startsWith("siteSettings.consent.") ? "consent: the cookie banner" : null,
  dictionaries: {
    de: { Trust: "Vertrauen", Close: "Schließen", Pricing: "Preise" },
    "pt-br": { Trust: "Confiança" },
    // native: no pack, its dictionary is read and ignored
    ar: { Trust: "ثقة" },
  },
};

const input = (over: Partial<PackInput> = {}): PackInput => ({
  records: RECORDS,
  source: SOURCE,
  catalogs: CATALOGS,
  rules: RULES,
  usage: ROUTES,
  landing: LANDING,
  ...over,
});

const rowsOf = (locale: string, set = buildPacks(input())) => {
  const pack = set.packs.find((p) => p.locale === locale);
  if (!pack) throw new Error(`no pack for ${locale}`);
  return pack.rows;
};
const byKey = (rows: readonly ReviewRow[], key: string) => {
  const row = rows.find((r) => r.key === key);
  if (!row) throw new Error(`no row ${key}`);
  return row;
};

describe("which languages get a pack", () => {
  it("is exactly the languages whose review record is not native, read from the records", () => {
    expect(reviewLocales(RECORDS)).toEqual(["de", "pt-BR", "qq"]);
    expect(buildPacks(input()).packs.map((p) => p.locale)).toEqual(["de", "pt-BR", "qq"]);
  });

  it("gives no pack to a native language or to a QA pseudo-locale", () => {
    const locales = buildPacks(input()).packs.map((p) => p.locale);
    for (const never of ["en", "ar", "en-XA"]) expect(locales).not.toContain(never);
  });

  it("drops a language the day its record flips to native, and leaves the others as they were", () => {
    const before = buildPacks(input());
    const flipped = recordsOf({ ...DEFINITIONS, de: { ...DEFINITIONS.de, review: "native" } });
    const after = buildPacks(input({ records: flipped }));
    expect(after.packs.map((p) => p.locale)).toEqual(["pt-BR", "qq"]);
    expect(after.packs.find((p) => p.locale === "pt-BR")?.csv).toBe(
      before.packs.find((p) => p.locale === "pt-BR")?.csv,
    );
    // every row of the flipped language leaves with it, the README stops listing it
    expect(after.readme).not.toContain("| de |");
    expect(before.readme).toContain("| de |");
  });

  it("picks up a language that loses its native record (fail closed)", () => {
    const lost = recordsOf({ ...DEFINITIONS, ar: { label: "Arabic", nativeLabel: "العربية" } });
    expect(buildPacks(input({ records: lost })).packs.map((p) => p.locale)).toContain("ar");
  });

  it("writes only the languages asked for, and refuses one that has no pack", () => {
    expect(buildPacks(input({ only: ["qq"] })).packs.map((p) => p.locale)).toEqual(["qq"]);
    expect(() => buildPacks(input({ only: ["ar"] }))).toThrow(/gets no review pack/);
    expect(() => buildPacks(input({ only: ["nope"] }))).toThrow(/gets no review pack/);
  });

  it("maps a landing file code to its record code in any case, and refuses an unknown one", () => {
    expect(recordCodeOf("pt-br", RECORDS.codes)).toBe("pt-BR");
    expect(recordCodeOf("zh-hans", ["zh-Hans"])).toBe("zh-Hans");
    expect(recordCodeOf("xx", RECORDS.codes)).toBeUndefined();
    const dictionaries = { ...LANDING.dictionaries, xx: {} };
    expect(() => buildPacks(input({ landing: { ...LANDING, dictionaries } }))).toThrow(
      /matches no language/,
    );
  });

  it("reads the lower-case landing dictionary of a mixed-case record", () => {
    const row = byKey(rowsOf("pt-BR"), "landing:page.home.sections[0:hero].cta");
    expect(row.currentTranslation).toBe("Confiança");
  });
});

describe("row order", () => {
  it("puts legal, consent and hosting claims before ordinary text, product and landing alike", () => {
    for (const pack of buildPacks(input()).packs) {
      const ranks = pack.rows.map((r) => REVIEW_KINDS.indexOf(r.kind));
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
      const firstUi = pack.rows.findIndex((r) => r.kind === "ui");
      expect(pack.rows.slice(0, firstUi).every((r) => r.kind !== "ui")).toBe(true);
      expect(pack.rows.slice(firstUi).every((r) => r.kind === "ui")).toBe(true);
      // the three held kinds are all there, from the product and from the landing
      expect(new Set(pack.rows.slice(0, firstUi).map((r) => r.kind))).toEqual(
        new Set(["legal", "consent", "hosting_claim"]),
      );
    }
  });

  it("sorts by key inside a kind, in plain code-unit order", () => {
    for (const pack of buildPacks(input()).packs)
      for (const kind of REVIEW_KINDS) {
        const keys = pack.rows.filter((r) => r.kind === kind).map((r) => r.key);
        expect(keys).toEqual([...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
      }
  });

  it("is the same whatever order the inputs arrive in", () => {
    const reversed = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).reverse());
    const shuffled = input({
      source: reversed(SOURCE),
      catalogs: { "pt-BR": CATALOGS["pt-BR"] ?? {}, de: reversed(CATALOGS.de ?? {}) },
      landing: { ...LANDING, strings: [...LANDING.strings].reverse() },
    });
    const a = buildPacks(input());
    const b = buildPacks(shuffled);
    expect(b.packs.map((p) => p.csv)).toEqual(a.packs.map((p) => p.csv));
    expect(b.readme).toBe(a.readme);
  });

  it("gives the same bytes on a second run", () => {
    const a = buildPacks(input());
    const b = buildPacks(input());
    expect(b).toEqual(a);
  });
});

describe("what kind a row is, by the repo's own classifiers", () => {
  const kinds = productKinds(SOURCE, RULES);

  it("a consent is a legalTexts key whose reason says consent, or a family consent key", () => {
    expect(kinds.get("familyConsent.intro")).toBe("consent");
    expect(kinds.get("mobile.safety.consentKind.photo.name")).toBe("consent");
    expect(kinds.get("familyConsent.point.storage.body")).toBe("consent");
  });

  it("other legalTexts keys are legal", () => {
    expect(kinds.get("console.signup.terms")).toBe("legal");
    expect(kinds.get("console.assistant.notice.accept")).toBe("legal");
  });

  it("a hosting text, by key or by the English naming Doha, is a hosting claim", () => {
    expect(kinds.get("console.privacy.regionHelper")).toBe("hosting_claim");
    expect(kinds.get("console.other.where")).toBe("hosting_claim");
  });

  it("the detector finds what looks legal and is not listed, and clears allowed and held keys", () => {
    expect(kinds.get("console.misc.agreeLabel")).toBe("legal");
    expect(kinds.get("console.misc.note")).toBe("legal");
    expect(kinds.get("console.misc.acceptRate")).toBe("ui");
    expect(kinds.get("console.misc.agreeHeld")).toBe("ui");
  });

  it("everything else is ordinary text", () => {
    for (const key of ["console.settings.title", "mobile.home.title", "setting.theme.label"])
      expect(kinds.get(key)).toBe("ui");
  });

  it("landing: a legal key is legal or consent by its reason, a pinned page is legal, the rest hosting or ui", () => {
    const entries = landingEntries(LANDING);
    const kindOf = (key: string) => entries.find((e) => e.key === key)?.kind;
    expect(kindOf("siteSettings.consent.close")).toBe("consent");
    expect(kindOf("legal.terms.sections[0:prose].paragraph")).toBe("legal");
    expect(kindOf("page.trust.sections[2:dataResidency].map.note")).toBe("hosting_claim");
    expect(kindOf("page.about.sections[1:facts].body")).toBe("hosting_claim");
    expect(kindOf("navigation.items[0].label")).toBe("ui");
  });

  it("landing: ordinary text is one row per English text, naming the first place and counting the rest", () => {
    const rows = rowsOf("de");
    const trust = rows.filter((r) => r.englishSource === "Trust");
    expect(trust).toHaveLength(1);
    expect(trust[0]?.key).toBe("landing:page.home.sections[0:hero].cta");
    expect(trust[0]?.whereShown).toBe('landing · page "home" (+1 more places)');
  });
});

describe("what a row says", () => {
  const de = rowsOf("de");

  it("ordinary text shows its translation: machine, with the words", () => {
    expect(byKey(de, "console.settings.title")).toMatchObject({
      currentTranslation: "Einstellungen",
      reviewStatus: "machine",
      kind: "ui",
    });
  });

  it("ordinary text with no translation shows the English: empty words, english_shown", () => {
    expect(byKey(de, "console.misc.acceptRate")).toMatchObject({
      currentTranslation: "",
      reviewStatus: "english_shown",
    });
    expect(byKey(rowsOf("pt-BR"), "mobile.home.title")).toMatchObject({
      currentTranslation: "",
      reviewStatus: "english_shown",
    });
  });

  it("legal, consent and hosting rows say the English is shown, with an empty value when the tree has no words", () => {
    for (const key of [
      "familyConsent.intro",
      "console.privacy.regionHelper",
      "console.assistant.notice.accept",
      "landing:legal.terms.sections[0:prose].paragraph",
    ])
      expect(byKey(de, key)).toMatchObject({
        currentTranslation: "",
        reviewStatus: "english_shown",
      });
  });

  it("a held row that still carries words keeps them to review but still says english_shown", () => {
    expect(byKey(de, "console.signup.terms")).toMatchObject({
      currentTranslation: "Ich akzeptiere die Bedingungen",
      reviewStatus: "english_shown",
    });
    expect(byKey(de, "landing:siteSettings.consent.close")).toMatchObject({
      currentTranslation: "Schließen",
      reviewStatus: "english_shown",
    });
  });

  it("a held row whose words equal the English carries none", () => {
    expect(byKey(de, "console.other.where").currentTranslation).toBe("");
  });

  it("a language with no catalogue at all reads all English", () => {
    for (const row of rowsOf("qq").filter((r) => !r.key.startsWith("landing:")))
      expect(row).toMatchObject({ currentTranslation: "", reviewStatus: "english_shown" });
  });

  it("every product key is a row of every pack, and the landing adds its own", () => {
    for (const pack of buildPacks(input()).packs) {
      const product = pack.rows.filter((r) => !r.key.startsWith("landing:"));
      expect(product.map((r) => r.key).sort()).toEqual(Object.keys(SOURCE).sort());
      expect(pack.rows.length).toBeGreaterThan(product.length);
    }
  });
});

describe("where a row is shown", () => {
  it("names the surface from the key and the route from the file that uses it", () => {
    expect(surfaceOf("console.a.b")).toBe("console");
    expect(surfaceOf("mobile.a")).toBe("mobile");
    expect(surfaceOf("ops.a")).toBe("ops");
    expect(surfaceOf("setting.theme.label")).toBe("shared");
    expect(placeOf("apps/academorix/console/src/routes/settings.tsx")).toBe("/settings");
    expect(placeOf("apps/academorix/mobile/src/app/(tabs)/index.tsx")).toBe("/");
    expect(placeOf("apps/academorix/mobile/src/app/security/two-factor.tsx")).toBe(
      "/security/two-factor",
    );
    expect(placeOf("apps/academorix/mobile/src/app/pay/[invoiceId].tsx")).toBe("/pay/[invoiceId]");
    expect(placeOf("apps/academorix/mobile/src/components/theme-row.tsx")).toBe(
      "apps/academorix/mobile/src/components/theme-row.tsx (component)",
    );
  });

  it("prefers a route to a component, caps the list and counts the rest", () => {
    const de = rowsOf("de");
    expect(byKey(de, "console.settings.title").whereShown).toBe("console · /settings");
    expect(byKey(de, "mobile.home.title").whereShown).toBe("mobile · /");
    expect(byKey(de, "setting.theme.label").whereShown).toBe(
      "shared · apps/academorix/mobile/src/components/theme-row.tsx (component)",
    );
    expect(
      whereShown("console.x", [
        "apps/academorix/console/src/routes/a.tsx",
        "apps/academorix/console/src/routes/b.tsx",
        "apps/academorix/console/src/routes/c.tsx",
        "apps/academorix/console/src/routes/d.tsx",
      ]),
    ).toBe("console · /a, /b, /c (+1 more)");
  });

  it("says so when no source file passes the key to t()", () => {
    expect(byKey(rowsOf("de"), "familyConsent.intro").whereShown).toBe(
      "shared · key built at run time",
    );
  });

  it("names a landing text by its document, and site-wide texts as every page", () => {
    expect(landingPlace("page.trust.sections[0:hero].title")).toBe('page "trust"');
    expect(landingPlace("legal.privacy.sections[1].x")).toBe('legal "privacy"');
    expect(landingPlace("siteSettings.consent.close")).toBe("site settings, every page");
    expect(landingPlace("navigation.items[0].label")).toBe("navigation, every page");
    expect(byKey(rowsOf("de"), "landing:siteSettings.consent.close").whereShown).toBe(
      "landing · site settings, every page",
    );
  });
});

describe("the CSV", () => {
  const row = (over: Partial<ReviewRow>): ReviewRow => ({
    key: "k",
    englishSource: "English",
    currentTranslation: "",
    whereShown: "console · /x",
    kind: "ui",
    reviewStatus: "english_shown",
    ...over,
  });

  it("has the six columns in order, then one line per row, LF endings, ending in a newline", () => {
    expect([...REVIEW_COLUMNS]).toEqual([
      "key",
      "english_source",
      "current_translation",
      "where_shown",
      "kind",
      "review_status",
    ]);
    expect(toCsv([row({})])).toBe(
      "key,english_source,current_translation,where_shown,kind,review_status\nk,English,,console · /x,ui,english_shown\n",
    );
    expect(toCsv([])).toBe(
      "key,english_source,current_translation,where_shown,kind,review_status\n",
    );
  });

  it("quotes a field with a comma, a quote, a line break or edge space (RFC 4180), and never writes CR", () => {
    const csv = toCsv([
      row({
        englishSource: 'He said "hi", twice',
        currentTranslation: "two\r\nlines\rand more",
        whereShown: " padded",
      }),
    ]);
    expect(csv).toContain('"He said ""hi"", twice"');
    expect(csv).toContain('"two\nlines\nand more"');
    expect(csv).toContain('" padded"');
    expect(csv).not.toContain("\r");
  });

  it("writes right-to-left and Indic words as they are (UTF-8, no byte-order mark)", () => {
    const csv = toCsv([row({ currentTranslation: "مرحبا", englishSource: "नमस्ते" })]);
    expect(csv).toContain("नमस्ते,مرحبا");
    expect(csv.charCodeAt(0)).not.toBe(0xfeff);
  });
});

describe("the README for reviewers", () => {
  const { readme } = buildPacks(input());

  it("names every column and every kind", () => {
    for (const word of [...REVIEW_COLUMNS, ...REVIEW_KINDS])
      expect(readme).toContain(`\`${word}\``);
  });

  it("says how to mark a row: which column, which values", () => {
    expect(readme).toContain("Change only `review_status`");
    for (const status of SIGN_OFF_STATUSES) expect(readme).toContain(`\`${status}\``);
  });

  it("says the record is per language and that a sign-off ends the English fallback only then", () => {
    expect(readme).toContain("language by language, not row by row");
    expect(readme).toContain("src/core/definitions/locales.ts");
    expect(readme).toContain("`native`");
    expect(readme).toContain("the English is shown");
  });

  it("lists exactly the languages of the packs, with their counts", () => {
    const lines = readme.split("\n").filter((l) => /^\| (de|pt-BR|qq|ar|en) \|/.test(l));
    expect(lines.map((l) => l.split(" | ")[0])).toEqual(["| de", "| pt-BR", "| qq"]);
    const de = rowsOf("de");
    expect(lines[0]).toContain(`| ${de.length} |`);
  });
});

describe("no personal data, no network", () => {
  const read = (rel: string) => readFileSync(join(PKG, rel), "utf8");

  for (const file of ["src/core/check/review-pack.ts", "scripts/review-pack.mjs"])
    it(`${file} reaches nothing outside the repository's files`, () => {
      const source = read(file);
      for (const pattern of [
        /\bfetch\s*\(/,
        /node:(?:https?|net|dns|dgram|tls|http2)\b/,
        /\b(?:XMLHttpRequest|WebSocket|navigator)\b/,
        /\bprocess\.env\b/,
        /\bhomedir\b|node:os\b/,
        /\bnew Date\b|\bDate\.now\b|\bMath\.random\b|performance\.now/,
        /\/work\/|\/Users\//,
      ])
        expect(source, `${file} matches ${pattern}`).not.toMatch(pattern);
    });

  it("a pack row carries only the six catalogue columns", () => {
    const { packs } = buildPacks(input());
    for (const pack of packs)
      for (const r of pack.rows)
        expect(Object.keys(r).sort()).toEqual(
          [
            "currentTranslation",
            "englishSource",
            "key",
            "kind",
            "reviewStatus",
            "whereShown",
          ].sort(),
        );
  });
});
