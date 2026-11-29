import {
  STARTER_WORD_NAMES,
  buildStarterDocument,
  errorCodeOf,
  siteV2Problems,
  type StarterInput,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, support } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import { asOperator } from "../../../../../../platform/settings/src/__tests__/test-fixtures";
import {
  cleanText,
  joinTexts,
  parseEyebrows,
  seedStarterWords,
  seedTemplateTexts,
  topUpVersion,
} from "../actions/site-templates";

/*
 * The starter template catalogue (sites revamp wave 3g, boards OpsStarterTemplates, EditorStart):
 * versions are frozen, a new version never changes a site already made from the template, a
 * template is published only when every language is complete, retired templates are not offered, and
 * only operators with the website capability edit any of it.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return errorCodeOf(err.details) ?? err.code ?? String(e);
  }
};

let A: OpsWorld;
let B: OpsWorld;
let op: AuthData;
let outsider: AuthData;

beforeAll(async () => {
  A = await opsWorld("tmpla");
  B = await opsWorld("tmplb");
  op = asOperator(authAs({ tenantID: null, name: "Lina Haddad" }));
  outsider = asOperator(authAs({ tenantID: null, name: "Sami Support" }));
  await support.devAddOperator({ userId: op.userID, capabilities: ["website_content"] });
  await support.devAddOperator({ userId: outsider.userID, capabilities: ["support"] });
});

const input = (over: Partial<StarterInput> = {}): StarterInput => ({
  defaultLocale: "en",
  locales: ["en", "ar", "ru"],
  preset: "bold",
  mode: "system",
  headline: "Train with us",
  eyebrow: { en: "Football" },
  branchRefs: [],
  email: null,
  phone: null,
  fees: false,
  ...over,
});

const use = (w: OpsWorld, key: string, over: Partial<StarterInput> = {}) =>
  marketing.useSiteTemplate(
    { idempotencyKey: idem(), key, input: input(over) },
    { authData: w.owner },
  );
const opsList = (filter: { status?: string; q?: string } = {}) =>
  marketing.opsSiteTemplates(filter, { authData: op });

describe("the seeded templates", () => {
  it("offers the four layouts, live, with their sections and every language ready", async () => {
    const l = await opsList();
    for (const key of ["one", "branches", "sports", "full"]) {
      const c = l.templates.find((t) => t.key === key)!;
      expect(c, key).toBeDefined();
      expect(c).toMatchObject({ status: "live", layout: key });
      expect(c.sections[0]).toBe("hero");
      expect(c.readiness.percent).toMatchObject({ en: 100, ar: 100, ru: 100 });
      // Fifteen languages are counted; the twelve others come with seed/site-templates.json.
      expect(Object.keys(c.readiness.percent)).toHaveLength(15);
      expect(c.live?.version).toBe(1);
    }
    expect(l.counts.all).toBeGreaterThanOrEqual(4);
    expect(l.counts.live).toBeGreaterThanOrEqual(4);
    const found = await opsList({ q: "multi-sport" });
    expect(found.templates.map((t) => t.key)).toContain("sports");
  });

  it("without the website capability the routes do not exist", async () => {
    expect(await code(marketing.opsSiteTemplates({}, { authData: outsider }))).toBe(
      "marketing_site_not_found",
    );
    expect(
      await code(
        marketing.opsCreateSiteTemplate(
          { idempotencyKey: idem(), name: { en: "X" } },
          { authData: outsider },
        ),
      ),
    ).toBe("marketing_site_not_found");
    expect(await code(marketing.opsSiteTemplate({ key: "one" }, { authData: A.owner }))).toBe(
      "marketing_site_not_found",
    );
  });

  it("an academy lists the live ones and is suggested by its shape", async () => {
    const small = await marketing.siteTemplates({ branches: 1, sports: 1 }, { authData: A.owner });
    expect(small.suggested).toBe("one");
    expect(small.templates.find((t) => t.key === "branches")!.offered).toBe(false);
    expect(small.templates.find((t) => t.key === "one")!.offered).toBe(true);
    const many = await marketing.siteTemplates({ branches: 3, sports: 1 }, { authData: A.owner });
    expect(many.suggested).toBe("branches");
    expect(many.templates.find((t) => t.key === "branches")!.offered).toBe(true);
    const coach = authAs({ tenantID: A.tenantId, grants: [] });
    expect(await code(marketing.siteTemplates({}, { authData: coach }))).toBe("missing_permission");
  });
});

describe("a template's words and the preview", () => {
  it("each choice carries its words and its pages, so the wizard can build its live document", async () => {
    const l = await marketing.siteTemplates({ branches: 3, sports: 3 }, { authData: A.owner });
    for (const c of l.templates.filter((t) =>
      ["one", "branches", "sports", "full"].includes(t.key),
    )) {
      expect(Object.keys(c.words).sort(), c.key).toEqual([...STARTER_WORD_NAMES].sort());
      expect(c.words.home.en, c.key).toBeTruthy();
      expect(c.words.home.ar, c.key).toBeTruthy();
      expect(c.pages[0]).toMatchObject({ path: "/" });
      expect(c.pages.map((p) => p.sections[0])).toContain("hero");
      // What the wizard builds from the choice is what the server builds.
      const mine = buildStarterDocument(
        c.layout,
        c.words,
        input({ locales: ["en", "ar"], branchRefs: ["scp_abcdef"], fees: true }),
      );
      const theirs = await marketing.previewSiteTemplate(
        {
          key: c.key,
          defaultLocale: "en",
          locales: "en,ar",
          preset: "clean",
          mode: "system",
          headline: "Where every child plays",
          branches: "scp_abcdef",
          fees: true,
        },
        { authData: A.owner },
      );
      expect(theirs.template).toEqual({ key: c.key, version: c.version });
      expect(siteV2Problems(theirs.document, { complete: false }), c.key).toEqual([]);
      expect(mine.pages.map((p) => p.path)).toEqual(theirs.document.pages.map((p) => p.path));
    }
  });

  it("a preview records no use and no audit, and refuses what a use refuses", async () => {
    const before = await opsList();
    const academiesBefore = before.templates.find((t) => t.key === "one")!.academies;
    await marketing.previewSiteTemplate(
      { key: "one", defaultLocale: "en", locales: "en" },
      { authData: A.owner },
    );
    const after = await opsList();
    expect(after.templates.find((t) => t.key === "one")!.academies).toBe(academiesBefore);
    expect(
      await code(
        marketing.previewSiteTemplate(
          { key: "no-such", defaultLocale: "en", locales: "en" },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_template_not_found");
    expect(
      await code(
        marketing.previewSiteTemplate(
          { key: "one", defaultLocale: "ar", locales: "en" },
          { authData: A.owner },
        ),
      ),
    ).toBe("marketing_template_invalid");
    expect(
      await code(
        marketing.previewSiteTemplate(
          { key: "one", defaultLocale: "en", locales: "en", preset: "loud" },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const coach = authAs({ tenantID: A.tenantId, grants: [] });
    expect(
      await code(
        marketing.previewSiteTemplate(
          { key: "one", defaultLocale: "en", locales: "en" },
          { authData: coach },
        ),
      ),
    ).toBe("missing_permission");
  });
});

describe("using a template", () => {
  it("builds a draft document that passes the draft check, in the site's languages, without a claim", async () => {
    for (const key of ["one", "branches", "sports", "full"]) {
      const used = await use(A, key, { branchRefs: ["scp_abcdef", "scp_ghijkl"], fees: true });
      expect(used.template).toEqual({ key, version: 1 });
      expect(siteV2Problems(used.document, { complete: false }), key).toEqual([]);
      expect(JSON.stringify(used.document)).not.toMatch(/free/i);
    }
    const en = await use(A, "one", { locales: ["en"] });
    expect(en.document.locales).toEqual(["en"]);
    expect(JSON.stringify(en.document)).not.toContain("احجز");
    expect(await code(use(A, "no-such"))).toBe("marketing_template_not_found");
    expect(await code(use(A, "one", { locales: ["en"], defaultLocale: "ar" }))).toBe(
      "marketing_template_invalid",
    );
  });
});

describe("a template's name in the fifteen languages", () => {
  it("a copy takes a name per language: English is required, the others optional, a stranger is dropped", async () => {
    // The key comes from the English name and is global: a name per run.
    const en = `Swim school ${Math.random().toString(16).slice(2, 8)}`;
    const made = await marketing.opsCreateSiteTemplate(
      {
        idempotencyKey: idem(),
        name: {
          en,
          ar: "مدرسة السباحة",
          hi: "तैराकी स्कूल",
          "zh-Hans": "游泳学校",
          "pt-BR": "Escola de natação",
          xx: "nope",
        } as never,
        copyOf: "one",
      },
      { authData: op },
    );
    const d = await marketing.opsSiteTemplate({ key: made.key }, { authData: op });
    expect(d.card.name).toEqual({
      en,
      ar: "مدرسة السباحة",
      hi: "तैराकी स्कूल",
      "zh-Hans": "游泳学校",
      "pt-BR": "Escola de natação",
    });
    // Russian is still missing and is required to publish; Hindi's other texts are optional.
    expect(d.card.readiness.gaps.ru).toContain("name");
    expect(
      await code(
        marketing.opsCreateSiteTemplate(
          { idempotencyKey: idem(), name: { ar: "بلا إنجليزية" } },
          { authData: op },
        ),
      ),
    ).toBe("marketing_template_invalid");
  });
});

describe("Ops: a template's life", () => {
  let key = "";

  it("a copy is a draft with no academies; Publish stays off until every language is complete", async () => {
    const made = await marketing.opsCreateSiteTemplate(
      {
        idempotencyKey: idem(),
        name: { en: "Football club, youth" },
        copyOf: "sports",
        suits: ["football", "futsal"],
      },
      { authData: op },
    );
    key = made.key;
    expect(key).toBe("football-club-youth");
    const d = await marketing.opsSiteTemplate({ key }, { authData: op });
    expect(d.card).toMatchObject({
      status: "draft",
      copiedFrom: "sports",
      suits: ["football", "futsal"],
      academies: 0,
    });
    expect(d.card.draft?.version).toBe(1);
    // The copy has no Arabic or Russian name yet: not ready.
    expect(d.card.readiness.gaps.ar).toContain("name");
    expect(
      await code(
        marketing.opsPublishSiteTemplate({ idempotencyKey: idem(), key }, { authData: op }),
      ),
    ).toBe("marketing_template_not_ready");
    // The same name again is refused.
    expect(
      await code(
        marketing.opsCreateSiteTemplate(
          { idempotencyKey: idem(), name: { en: "Football club, youth" } },
          { authData: op },
        ),
      ),
    ).toBe("marketing_template_exists");
    await marketing.opsEditSiteTemplate(
      {
        idempotencyKey: idem(),
        key,
        name: { ar: "نادي كرة القدم للناشئين", ru: "Футбольный клуб, дети" },
        description: {
          en: "A football club for young players.",
          ar: "نادٍ لكرة القدم للاعبين الصغار.",
          ru: "Футбольный клуб для юных игроков.",
        },
        words: { trial: { en: "Book a trial session" } },
      },
      { authData: op },
    );
    const edited = await marketing.opsSiteTemplate({ key }, { authData: op });
    expect(edited.card.readiness.gaps).toMatchObject({ en: [], ar: [], ru: [] });
    // The twelve other languages are optional: a gap there does not stop Publish.
    expect(edited.card.readiness.gaps.hi).toContain("name");
    expect(edited.texts.words.trial).toMatchObject({ en: "Book a trial session" });
    // A word far beyond its limit is refused rather than quietly cut.
    expect(
      await code(
        marketing.opsEditSiteTemplate(
          { idempotencyKey: idem(), key, words: { trial: { en: "x".repeat(400) } } },
          { authData: op },
        ),
      ),
    ).toBe("marketing_template_invalid");
    // Publishing needs a fresh second factor.
    const stale = { ...op, secondFactorAt: new Date(Date.now() - 11 * 60_000).toISOString() };
    expect(
      await code(
        marketing.opsPublishSiteTemplate({ idempotencyKey: idem(), key }, { authData: stale }),
      ),
    ).toBe("operator_step_up_required");
    const pub = await marketing.opsPublishSiteTemplate(
      { idempotencyKey: idem(), key, note: "First version" },
      { authData: op },
    );
    expect(pub.version).toBe(1);
    const live = await marketing.opsSiteTemplate({ key }, { authData: op });
    expect(live.card).toMatchObject({ status: "live", draft: null });
    expect(live.versions[0]).toMatchObject({
      version: 1,
      state: "published",
      publishedByName: "Lina Haddad",
      note: "First version",
    });
    expect(STARTER_WORD_NAMES.length).toBeGreaterThan(10);
  });

  it("a new version never changes a site already made from the template", async () => {
    const used = await use(A, key);
    expect(used.template.version).toBe(1);
    const v = await marketing.opsNewTemplateVersion(
      { idempotencyKey: idem(), key },
      { authData: op },
    );
    expect(v.version).toBe(2);
    // Starting again returns the same draft.
    expect(
      (await marketing.opsNewTemplateVersion({ idempotencyKey: idem(), key }, { authData: op }))
        .version,
    ).toBe(2);
    await marketing.opsEditSiteTemplate(
      {
        idempotencyKey: idem(),
        key,
        words: { trial: { en: "Try a session", ar: "جرّب حصة", ru: "Попробуйте занятие" } },
      },
      { authData: op },
    );
    // Until published, academies still get version 1.
    expect((await use(B, key)).template.version).toBe(1);
    await marketing.opsPublishSiteTemplate({ idempotencyKey: idem(), key }, { authData: op });
    const d = await marketing.opsSiteTemplate({ key }, { authData: op });
    // A used v1 (A's), a used v1 again (B's started before v2): both stay on v1; new academies get v2.
    expect(d.versions.find((x) => x.version === 1)!.academies).toBe(2);
    expect(d.versions.find((x) => x.version === 2)!.academies).toBe(0);
    expect(JSON.stringify(used.document)).toContain("Book a trial session");
    const fresh = await use(A, key);
    expect(fresh.template.version).toBe(2);
    expect(JSON.stringify(fresh.document)).toContain("Try a session");
    // A's record moved to v2 (one template at a time); B stays on v1.
    const after = await marketing.opsSiteTemplate({ key }, { authData: op });
    expect(after.versions.find((x) => x.version === 1)!.academies).toBe(1);
    expect(after.versions.find((x) => x.version === 2)!.academies).toBe(1);
    expect(after.card.academies).toBe(2);
  });

  it("restore makes an older version the new draft; discarding the draft keeps the live ones", async () => {
    const r = await marketing.opsRestoreTemplateVersion(
      { idempotencyKey: idem(), key, version: 1 },
      { authData: op },
    );
    expect(r.version).toBe(3);
    const d = await marketing.opsSiteTemplate({ key }, { authData: op });
    expect(d.texts).toMatchObject({ version: 3, state: "draft" });
    expect(d.texts.words.trial).toMatchObject({ en: "Book a trial session" });
    expect(
      await code(
        marketing.opsRestoreTemplateVersion(
          { idempotencyKey: idem(), key, version: 9 },
          { authData: op },
        ),
      ),
    ).toBe("marketing_template_version_not_found");
    expect(
      (await marketing.opsDiscardTemplateDraft({ idempotencyKey: idem(), key }, { authData: op }))
        .discarded,
    ).toBe(true);
    expect((await marketing.opsSiteTemplate({ key }, { authData: op })).card.draft).toBeNull();
  });

  it("retire needs a reason; a retired template is not offered or usable; bring it back", async () => {
    expect(
      await code(
        marketing.opsRetireSiteTemplate(
          { idempotencyKey: idem(), key, reason: "old" },
          { authData: op },
        ),
      ),
    ).toBe("marketing_template_reason_required");
    await marketing.opsRetireSiteTemplate(
      { idempotencyKey: idem(), key, reason: "Replaced by Multi-sport academy." },
      { authData: op },
    );
    const card = (await marketing.opsSiteTemplate({ key }, { authData: op })).card;
    expect(card).toMatchObject({
      status: "retired",
      retired: { reason: "Replaced by Multi-sport academy.", byName: "Lina Haddad" },
    });
    expect(
      (await marketing.siteTemplates({}, { authData: A.owner })).templates.map((t) => t.key),
    ).not.toContain(key);
    expect(await code(use(A, key))).toBe("marketing_template_retired");
    // The sites made from it keep their record.
    expect(card.academies).toBe(2);
    expect(
      await code(
        marketing.opsRetireSiteTemplate(
          { idempotencyKey: idem(), key, reason: "Again, for no reason" },
          { authData: op },
        ),
      ),
    ).toBe("marketing_template_retired");
    await marketing.opsBringBackSiteTemplate({ idempotencyKey: idem(), key }, { authData: op });
    expect(
      (await marketing.siteTemplates({}, { authData: A.owner })).templates.map((t) => t.key),
    ).toContain(key);
    expect(
      await code(
        marketing.opsBringBackSiteTemplate({ idempotencyKey: idem(), key }, { authData: op }),
      ),
    ).toBe("marketing_template_not_retired");
  });

  it("a template that was never published goes away with its only draft", async () => {
    const made = await marketing.opsCreateSiteTemplate(
      { idempotencyKey: idem(), name: { en: "Scratch template" }, layout: "one" },
      { authData: op },
    );
    expect(
      (
        await marketing.opsDiscardTemplateDraft(
          { idempotencyKey: idem(), key: made.key },
          { authData: op },
        )
      ).discarded,
    ).toBe(true);
    expect(await code(marketing.opsSiteTemplate({ key: made.key }, { authData: op }))).toBe(
      "marketing_template_not_found",
    );
  });
});

describe("the fifteen languages of the seeded templates (pure)", () => {
  it("joins the seed file's languages under the code's, never over them", () => {
    expect(
      joinTexts({ en: "Home", ar: "الرئيسية" }, { en: "x", hi: "मुखपृष्ठ", xx: "no" } as never),
    ).toEqual({
      en: "Home",
      ar: "الرئيسية",
      hi: "मुखपृष्ठ",
    });
    expect(joinTexts({ en: "Home" }, undefined)).toEqual({ en: "Home" });
  });

  it("seeds every word and every template with English, Arabic and Russian at least", () => {
    const words = seedStarterWords();
    for (const n of STARTER_WORD_NAMES) {
      expect(words[n].en, n).toBeTruthy();
      expect(words[n].ar, n).toBeTruthy();
      expect(words[n].ru, n).toBeTruthy();
    }
    for (const k of ["one", "branches", "sports", "full"]) {
      const t = seedTemplateTexts(k);
      expect(t.name.en && t.name.ar && t.name.ru, k).toBeTruthy();
      expect(t.description.en && t.description.ar && t.description.ru, k).toBeTruthy();
    }
  });

  it("tops a stored version up with the languages it lacks and changes nothing it has", () => {
    const seed = {
      name: { en: "One page", hi: "एक पृष्ठ" },
      description: { en: "d", hi: "वि" },
      words: { ...seedStarterWords(), home: { en: "Home", ar: "الرئيسية", hi: "मुखपृष्ठ" } },
    };
    const row = {
      name: { en: "One page (edited)" },
      description: { en: "d" },
      words: { home: { en: "Home", ar: "الرئيسية" } },
    };
    const up = topUpVersion(row, seed);
    expect(up.changed).toBe(true);
    expect(up.name).toEqual({ en: "One page (edited)", hi: "एक पृष्ठ" });
    expect(up.words.home).toEqual({ en: "Home", ar: "الرئيسية", hi: "मुखपृष्ठ" });
    // A second pass finds nothing to add.
    expect(topUpVersion(up, seed).changed).toBe(false);
  });

  it("cuts each language at its own limit and ignores a language that is not one of the fifteen", () => {
    const t = cleanText(
      { en: "x".repeat(130), "zh-Hans": "字".repeat(100), ml: "അ".repeat(200), xx: "no" },
      120,
    );
    expect([...t!.en!]).toHaveLength(120);
    expect([...t!["zh-Hans"]!]).toHaveLength(60);
    expect([...t!.ml!]).toHaveLength(168);
    expect(t).not.toHaveProperty("xx");
    expect(cleanText({ en: "x".repeat(400) }, 120)).toBeNull();
    expect(cleanText("nope", 120)).toBeNull();
  });

  it("reads the preview's eyebrows for the other languages and ignores bad input", () => {
    expect(parseEyebrows('{"hi":"फुटबॉल","en":"Football","xx":"no"}')).toEqual({
      hi: "फुटबॉल",
      en: "Football",
    });
    expect(parseEyebrows("not json")).toEqual({});
    expect(parseEyebrows(undefined)).toEqual({});
    expect(parseEyebrows("{".repeat(2001))).toEqual({});
  });
});
