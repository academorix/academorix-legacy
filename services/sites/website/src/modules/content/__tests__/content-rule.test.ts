import { describe, expect, it } from "vitest";

import { fixtureDocs } from "../functions/content-fixture.function";
import {
  actionOf,
  addressOf,
  analyseRedirect,
  baseId,
  brokenLinks,
  canPublish,
  changeSummary,
  classifyHref,
  collectLinks,
  factsOf,
  groupPages,
  isLocale,
  judgeImport,
  kindOf,
  languagesOf,
  LOCALES,
  normalizeFrom,
  normalizeTo,
  parseRedirectCsv,
  publishChecks,
  requiredProblems,
  sectionChanges,
  statusOf,
  typedPrices,
  type ContentDoc,
  type DocLite,
  type RedirectRow,
} from "../functions/content-rule.function";
import {
  applyEdits,
  barWarnings,
  checkStructure,
  diffStructure,
  structureOf,
  type NavDoc,
  type NavDocs,
} from "../functions/content-structure.function";

const lite = (d: ContentDoc): DocLite => ({
  _id: d._id,
  _type: d._type,
  _updatedAt: d._updatedAt ?? "",
  language: d.language ?? "en",
  slug: typeof d.slug === "string" ? d.slug : (d.slug?.current ?? ""),
  path: d.path ?? null,
  title: d.title ?? "",
  sections: (d.sections ?? []).map((s) => ({ _key: s._key, _type: s._type })),
});

const docs = fixtureDocs();
const groups = groupPages(docs.filter((d) => d._type !== "navigation").map(lite));
const g = (slug: string) => groups.find((x) => x.slug === slug)!;
const doc = (id: string) => docs.find((d) => d._id === id)!;

const targets = {
  pages: new Set(groups.filter((x) => x.docs.en.published).map((x) => x.address)),
  redirects: new Set<string>(),
};

describe("pages: languages and status", () => {
  it("reads published, draft and missing per language", () => {
    const all = (over: Record<string, string> = {}) =>
      Object.fromEntries(LOCALES.map((l) => [l, over[l] ?? "published"]));
    expect(LOCALES).toHaveLength(15);
    expect(languagesOf(g("pricing"))).toEqual(all({ ru: "draft" }));
    expect(languagesOf(g("football"))).toEqual(
      all(Object.fromEntries(LOCALES.filter((l) => l !== "en").map((l) => [l, "missing"]))),
    );
    // Tennis is written in en, ar, ru, hi, fr and es: the other nine are missing, none is a draft
    const tennis = languagesOf(g("tennis"));
    expect(Object.keys(tennis)).toEqual([...LOCALES]);
    expect(LOCALES.filter((l) => tennis[l] === "published")).toEqual([
      "en",
      "ar",
      "hi",
      "ru",
      "fr",
      "es",
    ]);
    expect(LOCALES.filter((l) => tennis[l] === "missing")).toHaveLength(9);
  });

  it("a document in any of the fifteen languages is read; other languages are ignored", () => {
    const base = lite(doc("sport-tennis"));
    const one = (language: string, id: string) => ({ ...base, _id: id, language });
    const gs = groupPages([
      base,
      one("zh-hans", "sport-tennis-zh-hans"),
      one("pt-br", "drafts.sport-tennis-pt-br"),
      one("xx", "sport-tennis-xx"),
    ]);
    expect(gs).toHaveLength(1);
    expect(languagesOf(gs[0]!)).toMatchObject({
      en: "published",
      "zh-hans": "published",
      "pt-br": "draft",
      ar: "missing",
    });
    expect(Object.keys(languagesOf(gs[0]!))).toHaveLength(15);
    expect(isLocale("fil")).toBe(true);
    expect(isLocale("xx")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });

  it("the chip: scheduled first, then changes waiting, then a missing language", () => {
    expect(statusOf(g("pricing"), false)).toBe("changes");
    expect(statusOf(g("pricing"), true)).toBe("scheduled");
    expect(statusOf(g("football"), false)).toBe("missing_language");
    expect(statusOf(g("tennis"), false)).toBe("missing_language");
  });

  it("a page whose English has never been published is a draft", () => {
    const only = groupPages([
      { ...lite(doc("page-pricing")), _id: "drafts.page-new", slug: "new", path: "/new" },
    ]);
    expect(statusOf(only[0]!, false)).toBe("draft");
    expect(factsOf(only[0]!).neverPublished).toBe(true);
  });

  it("addresses and kinds follow the content model", () => {
    expect(addressOf({ type: "sport", slug: "football" })).toBe("/sports/football");
    expect(addressOf({ type: "page", slug: "home", path: "/" })).toBe("/");
    expect(addressOf({ type: "legal", slug: "privacy" })).toBe("/legal/privacy");
    expect(kindOf("page", "/")).toBe("landing");
    expect(kindOf("page", "/pricing")).toBe("pricing");
    expect(kindOf("page", "/product/schedule")).toBe("product");
    expect(kindOf("sport", "/sports/football")).toBe("sport");
    expect(kindOf("page", "/safety")).toBe("trust");
    expect(baseId("drafts.page-pricing")).toBe("page-pricing");
  });
});

describe("publish: what changes and what is checked", () => {
  const published = doc("page-pricing-ru");
  const draft = doc("drafts.page-pricing-ru");

  it("summarises the sections the draft changes, with a word count", () => {
    const ch = sectionChanges(published, draft);
    expect(ch).toHaveLength(1);
    expect(ch[0]).toMatchObject({ key: "plans", change: "changed" });
    expect(ch[0]!.words).toBeGreaterThan(0);
    expect(changeSummary("ru", published, draft).every((c) => c.locale === "ru")).toBe(true);
  });

  it("a section added and one removed", () => {
    const next: ContentDoc = {
      ...draft,
      sections: [
        ...draft.sections!.filter((s) => s._key !== "faq"),
        { _type: "cta", _key: "extra", title: "Added" },
      ],
    };
    const kinds = sectionChanges(published, next).map((c) => `${c.key}:${c.change}`);
    expect(kinds).toContain("extra:added");
    expect(kinds).toContain("faq:removed");
  });

  it("links: internal paths must reach a published page, a redirect or an app route", () => {
    const bad: ContentDoc = {
      ...draft,
      sections: [
        ...draft.sections!,
        { _type: "cta", _key: "help", title: "Help band", href: "/product/shop-old" },
        { _type: "cta", _key: "ext", title: "Outside", href: "https://example.com/x" },
        { _type: "cta", _key: "app", title: "App", href: "console:/sign-up" },
        { _type: "cta", _key: "lib", title: "Lib", href: "/resources/blog/a-post" },
        { _type: "cta", _key: "anchor", title: "Anchor", href: "/ar/pricing#plans" },
      ],
    };
    const broken = brokenLinks(collectLinks(bad), targets);
    expect(broken.map((l) => l.href)).toEqual(["/product/shop-old"]);
    expect(
      brokenLinks(collectLinks(bad), { ...targets, redirects: new Set(["/product/shop-old"]) }),
    ).toHaveLength(0);
    expect(classifyHref("/ar/pricing?x=1#y")).toEqual({ kind: "internal", path: "/pricing" });
    expect(classifyHref("/zh-hans/pricing")).toEqual({ kind: "internal", path: "/pricing" });
    expect(classifyHref("/pt-br")).toEqual({ kind: "internal", path: "/" });
    expect(classifyHref("mailto:a@b.c").kind).toBe("other");
  });

  it("a blocked check names the section and the link; the sections-match check only informs", () => {
    const bad: ContentDoc = {
      ...draft,
      sections: [
        ...draft.sections!,
        { _type: "cta", _key: "help", title: "Help band", href: "/product/shop-old" },
      ],
    };
    const checks = publishChecks({
      drafts: [{ locale: "ru", draft: bad, published }],
      standing: [
        { locale: "en", doc: doc("page-pricing") },
        { locale: "ru", doc: bad },
      ],
      targets,
    });
    const links = checks.find((c) => c.id === "links")!;
    expect(links.ok).toBe(false);
    expect(links.problems[0]).toMatchObject({
      code: "broken_link",
      subject: "/product/shop-old",
      sectionKey: "help",
      sectionLabel: "Help band",
      locale: "ru",
    });
    expect(canPublish(checks, 1)).toBe(false);
    // a different section list in another language does not block
    const langs = checks.find((c) => c.id === "languages")!;
    expect(langs.ok).toBe(false);
    expect(langs.blocking).toBe(false);
  });

  it("a clean draft can publish; nothing to publish cannot", () => {
    const checks = publishChecks({
      drafts: [{ locale: "ru", draft, published }],
      standing: [{ locale: "ru", doc: draft }],
      targets,
    });
    expect(canPublish(checks, 1)).toBe(true);
    expect(canPublish(checks, 0)).toBe(false);
  });

  it("required fields: title, seo, a hero's title", () => {
    const empty: ContentDoc = {
      _id: "x",
      _type: "page",
      title: " ",
      seo: { title: "", description: "d" },
      sections: [{ _type: "hero", _key: "h" }],
    };
    expect(requiredProblems(empty).map((p) => p.field)).toEqual(["title", "seo.title", "title"]);
  });

  it("a price typed into the words is found; a placeholder is not", () => {
    const d: ContentDoc = {
      _id: "x",
      _type: "page",
      sections: [
        { _type: "hero", _key: "h", title: "From AED 99 a month", body: "Pay {price} monthly" },
        { _type: "cta", _key: "c", body: "Only $ 20 now", href: "/pricing" },
      ],
    };
    expect(typedPrices(d).map((p) => p.sectionIndex)).toEqual([0, 1]);
    expect(
      typedPrices({
        _id: "y",
        _type: "page",
        sections: [{ _type: "hero", _key: "h", title: "Pay {price}" }],
      }),
    ).toHaveLength(0);
  });
});

describe("history", () => {
  it("a transaction that writes the live document and drops the draft is a publish", () => {
    const tx = {
      id: "t1",
      at: "2026-11-15T10:00:00Z",
      author: "a",
      mutations: [
        { kind: "createOrReplace" as const, id: "page-pricing", fields: ["document"] },
        { kind: "delete" as const, id: "drafts.page-pricing", fields: [] },
      ],
    };
    expect(actionOf(tx, "page-pricing")).toEqual({ action: "published", fields: ["document"] });
    expect(
      actionOf(
        { ...tx, mutations: [{ kind: "patch", id: "drafts.page-pricing", fields: ["sections"] }] },
        "page-pricing",
      ),
    ).toEqual({ action: "draft_saved", fields: ["sections"] });
    expect(
      actionOf(
        { ...tx, mutations: [{ kind: "delete", id: "drafts.page-pricing", fields: [] }] },
        "page-pricing",
      ).action,
    ).toBe("draft_discarded");
  });
});

describe("redirects", () => {
  const rows: RedirectRow[] = [
    { id: "1", from: "/apps", to: "/integrations", status: 301, locales: true },
    { id: "2", from: "/old-pricing", to: "/pricing-plans", status: 301, locales: true },
    { id: "3", from: "/pricing-plans", to: "/pricing", status: 301, locales: true },
    { id: "4", from: "/sports/swimming", to: "/sports/swim", status: 301, locales: true },
  ];
  const reach = (p: string) => ["/integrations", "/pricing", "/sports/swimming"].includes(p);

  it("a direct loop and a longer one cannot be saved, and the path is shown", () => {
    const a = analyseRedirect(rows, { from: "/sports/swim", to: "/sports/swimming" }, reach);
    expect(a.state).toBe("loop");
    expect(a.loopPath).toEqual(["/sports/swim", "/sports/swimming", "/sports/swim"]);
    expect(a.closesWith?.id).toBe("4");
    const b = analyseRedirect(rows, { from: "/pricing", to: "/old-pricing" }, reach);
    expect(b.state).toBe("loop");
    expect(b.loopPath).toEqual(["/pricing", "/old-pricing", "/pricing-plans", "/pricing"]);
    expect(analyseRedirect(rows, { from: "/x", to: "/x" }, reach).state).toBe("loop");
  });

  it("a chain returns the end as the suggested fix", () => {
    const a = analyseRedirect(rows, rows[1]!, reach);
    expect(a).toMatchObject({
      state: "chain",
      hops: 2,
      finalTarget: "/pricing",
      suggestedTo: "/pricing",
    });
  });

  it("a clean one, an unpublished target, an outside address", () => {
    expect(analyseRedirect(rows, rows[0]!, reach).state).toBe("clean");
    expect(analyseRedirect(rows, { from: "/a", to: "/sports/rugby" }, reach).state).toBe(
      "target_not_published",
    );
    expect(
      analyseRedirect(rows, { from: "/a", to: "https://status.academorix.com" }, reach).state,
    ).toBe("clean");
  });

  it("paths are cleaned and refused when they are not site paths", () => {
    expect(normalizeFrom("/AR/Apps/")).toBe("/apps");
    expect(normalizeFrom("apps")).toBeNull();
    expect(normalizeFrom("/a?b=1")).toBeNull();
    expect(normalizeFrom("/")).toBeNull();
    expect(normalizeTo("/sports#your-sport")).toBe("/sports#your-sport");
    expect(normalizeTo("https://status.academorix.com")).toBe("https://status.academorix.com");
    expect(normalizeTo("http://insecure.example")).toBeNull();
    expect(normalizeTo("//evil.example/x")).toBeNull();
  });

  it("CSV: header, delimiters, quotes and the row limit", () => {
    const { rows: parsed, truncated } = parseRedirectCsv(
      'from,to,type\n/coaches,/product/schedule,permanent\n"/a;b",/c,302\n\n/d;/e\n',
    );
    expect(truncated).toBe(false);
    expect(parsed.map((r) => [r.line, r.from, r.to, r.status])).toEqual([
      [2, "/coaches", "/product/schedule", 301],
      [3, "/a;b", "/c", 302],
      [5, "/d;/e", "", 301],
    ]);
    const big = parseRedirectCsv(Array.from({ length: 600 }, (_, i) => `/a${i},/b`).join("\n"));
    expect(big.rows).toHaveLength(500);
    expect(big.truncated).toBe(true);
  });

  it("an import preview judges every row against the stored ones and the rows above", () => {
    const parsed = parseRedirectCsv(
      "/coaches,/product/schedule\n/blog/launch,/resources\n/apps,/integrations\n/a,/a\n/x,/y\n/y,/x\n/coaches,/other\nbad,/z\n",
    ).rows;
    const out = judgeImport(parsed, rows, () => true);
    expect(out.map((r) => r.state)).toEqual([
      "ready",
      "ready",
      "exists",
      "invalid",
      "ready",
      "loop",
      "repeated_in_file",
      "invalid",
    ]);
  });
});

describe("structure", () => {
  const nav = (): NavDocs => {
    const d = (l: string) => docs.find((x) => x._id === `navigation-${l}`) as NavDoc;
    return Object.fromEntries(LOCALES.map((l) => [l, d(l)])) as NavDocs;
  };

  it("reads groups, pages, bars, previous and next, and header button words per language", () => {
    const s = structureOf(nav(), targets);
    expect(s.map((x) => [x.key, x.kind])).toEqual([
      ["product", "menu"],
      ["sports", "menu"],
      ["pricing", "single"],
    ]);
    const product = s[0]!.pages;
    expect(product.map((p) => p.href)).toEqual([
      "/product/schedule",
      "/product/payments",
      "/product/coach-studio",
      "/safety",
    ]);
    expect(product[0]).toMatchObject({ previous: null, next: "/product/payments", hasBar: true });
    expect(product[1]).toMatchObject({ previous: "/product/schedule", hasBar: false });
    expect(product[0]!.headerCta?.labels.ar).toBe("ar: Book a free trial");
    expect(product[0]!.topics.map((t) => t.id)).toEqual(["overview", "registers"]);
  });

  it("a page with no bar beside pages that have one is a warning, not a problem", () => {
    const w = barWarnings(nav());
    expect(w.map((x) => x.href)).toEqual(["/product/payments", "/safety"]);
    const c = checkStructure(nav(), targets, new Date("2026-11-15T09:00:00Z"));
    expect(c.problems).toEqual([]);
    expect(c.warnings).toHaveLength(2);
    expect(c.links).toBeGreaterThan(10);
  });

  it("a link to a page that is not published is a blocking problem that names where it is", () => {
    const n = nav();
    n.en!.menus![1]!.groups![0]!.items!.push({ title: "Rugby", href: "/sports/rugby" });
    const c = checkStructure(n, targets, new Date());
    expect(c.problems).toEqual([
      {
        code: "broken_link",
        where: "menu:sports",
        label: "Rugby",
        href: "/sports/rugby",
        blocking: true,
      },
    ]);
  });

  it("edits: move, topics, header button, a new bar; and the diff says what moved", () => {
    const before = nav();
    const r = applyEdits(before, [
      { op: "move", href: "/product/payments", menu: "product", after: "/product/coach-studio" },
      {
        op: "set_topics",
        href: "/product/schedule",
        topics: [
          { label: "Overview", id: "overview", href: null, coming: false },
          { label: "Check-in", id: "check-in", href: null, coming: false },
        ],
      },
      {
        op: "set_header_cta",
        href: "/product/schedule",
        labels: { en: "Talk to us", ar: null, ru: undefined as never },
        goesTo: "/enterprise",
      },
      { op: "copy_bar", href: "/product/payments", from: "/product/schedule" },
    ]);
    expect(r.errors).toEqual([]);
    expect(r.touched.sort()).toEqual([...LOCALES].sort());
    // inputs are never mutated
    expect(before.en!.menus![0]!.groups![0]!.items![1]!.href).toBe("/product/payments");
    const s = structureOf(r.docs, targets)[0]!.pages;
    expect(s.map((p) => p.href)).toEqual([
      "/product/schedule",
      "/product/coach-studio",
      "/product/payments",
      "/safety",
    ]);
    expect(s[0]!.headerCta).toEqual({
      labels: { en: "Talk to us", ar: null, ru: "ru: Book a free trial" },
      href: "/enterprise",
    });
    const kinds = diffStructure(before, r.docs).map((c) => `${c.kind}:${c.href}`);
    expect(kinds).toContain("moved:/product/payments");
    expect(kinds).toContain("topic_added:/product/schedule");
    expect(kinds).toContain("topic_removed:/product/schedule");
    expect(kinds).toContain("bar_added:/product/payments");
    expect(kinds).toContain("header_changed:/product/schedule");
  });

  it("an edit that cannot apply is reported, not applied", () => {
    const r = applyEdits(nav(), [
      { op: "move", href: "/product/payments", menu: "nope", after: null },
      { op: "set_topics", href: "/product/payments", topics: [] },
      { op: "start_bar", href: "/product/schedule" },
    ]);
    expect(r.errors.map((e) => e.code)).toEqual(["menu_not_found", "bar_not_found", "bar_exists"]);
    expect(r.touched).toEqual([]);
  });
});
