import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import {
  hasSection,
  isEmptySiteDoc,
  readSite,
  siteDocFrom,
  siteKeys,
  writeSite,
} from "../site-doc";

/*
 * The website's shared draft codec (plan sites-builder-2026-11-12 §18.2): the document reads
 * back as it was written, and concurrent edits by two members merge at the grain the plan names
 * (a move and an edit of one section, two languages of one heading, two adds, a move to another
 * page), while a removal stays removed.
 */

interface Section {
  id: string;
  kind: string;
  title?: Record<string, string>;
  body?: Record<string, string>;
  items?: unknown[];
  hidden?: boolean;
}
interface Page {
  id: string;
  path: string;
  title: Record<string, string>;
  hidden?: boolean;
  sections: Section[];
}
interface Site {
  schema: 2;
  defaultLocale: string;
  locales: string[];
  design: { preset: string; mode: string };
  announcement: null;
  header: { links: unknown[]; button: null };
  footer: { links: unknown[] };
  pages: Page[];
  seo: Record<string, unknown>;
}

const site = (): Site => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "clean", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  seo: { title: { en: "Falcons" } },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home" },
      sections: [
        { id: "hero", kind: "hero", title: { en: "Welcome" } },
        { id: "about", kind: "text", body: { en: "First" } },
        { id: "faq", kind: "faq", items: [{ question: { en: "Can we try?" }, answer: {} }] },
      ],
    },
    { id: "page-1", path: "/about", title: { en: "About" }, sections: [] },
  ],
});

/** Two members' copies of one shared document, synced both ways on demand. */
function pair(start: Site) {
  const a = siteDocFrom(start);
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const sync = () => {
    const ab = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
    const ba = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
    Y.applyUpdate(b, ab);
    Y.applyUpdate(a, ba);
  };
  const edit = (d: Y.Doc, f: (s: Site) => Site) => {
    const now = readSite<Site>(d);
    writeSite(d, now, f(structuredClone(now)), "local");
  };
  return { a, b, sync, edit };
}

const sectionsOf = (s: Site, page = "home") => s.pages.find((p) => p.id === page)!.sections;
const moveTo = <T>(list: T[], from: number, to: number): T[] => {
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x!);
  return out;
};
const onPage = (s: Site, page: string, f: (sections: Section[]) => Section[]): Site => ({
  ...s,
  pages: s.pages.map((p) => (p.id === page ? { ...p, sections: f(p.sections) } : p)),
});

describe("site-doc codec", () => {
  it("reads back what was written, in order", () => {
    const d = siteDocFrom(site());
    expect(isEmptySiteDoc(d)).toBe(false);
    expect(isEmptySiteDoc(new Y.Doc())).toBe(true);
    expect(readSite(d)).toEqual(site());
    expect(hasSection(d, "about")).toBe(true);
    expect(hasSection(d, "home")).toBe(false);
  });

  it("a move and an edit of the same section, at once, both land", () => {
    const { a, b, sync, edit } = pair(site());
    edit(a, (s) => onPage(s, "home", (l) => moveTo(l, 1, 0)));
    edit(b, (s) =>
      onPage(s, "home", (l) =>
        l.map((x) => (x.id === "about" ? { ...x, body: { en: "Changed" } } : x)),
      ),
    );
    sync();
    expect(readSite(a)).toEqual(readSite(b));
    const list = sectionsOf(readSite<Site>(a));
    expect(list.map((x) => x.id)).toEqual(["about", "hero", "faq"]);
    expect(list[0]!.body).toEqual({ en: "Changed" });
  });

  it("two languages of one heading, written at once, are both kept", () => {
    const { a, b, sync, edit } = pair(site());
    const set = (lang: string, v: string) => (s: Site) =>
      onPage(s, "home", (l) =>
        l.map((x) => (x.id === "hero" ? { ...x, title: { ...x.title, [lang]: v } } : x)),
      );
    edit(a, set("en", "Welcome, Falcons"));
    edit(b, set("ar", "أهلاً"));
    sync();
    expect(readSite(a)).toEqual(readSite(b));
    expect(sectionsOf(readSite<Site>(a))[0]!.title).toEqual({
      en: "Welcome, Falcons",
      ar: "أهلاً",
    });
  });

  it("two sections added at once (client-unique ids) are both kept", () => {
    const { a, b, sync, edit } = pair(site());
    edit(a, (s) => onPage(s, "home", (l) => [...l, { id: "cta-ka1", kind: "cta" }]));
    edit(b, (s) => onPage(s, "home", (l) => [...l, { id: "cta-zq1", kind: "cta" }]));
    sync();
    expect(readSite(a)).toEqual(readSite(b));
    const ids = sectionsOf(readSite<Site>(a)).map((x) => x.id);
    expect(ids.slice(0, 3)).toEqual(["hero", "about", "faq"]);
    expect(ids.slice(3).sort()).toEqual(["cta-ka1", "cta-zq1"]);
  });

  it("a section moved to another page keeps an edit made to it meanwhile", () => {
    const { a, b, sync, edit } = pair(site());
    edit(a, (s) => {
      const faq = sectionsOf(s).find((x) => x.id === "faq")!;
      return onPage(
        onPage(s, "home", (l) => l.filter((x) => x.id !== "faq")),
        "page-1",
        (l) => [...l, faq],
      );
    });
    edit(b, (s) =>
      onPage(s, "home", (l) => l.map((x) => (x.id === "faq" ? { ...x, hidden: true } : x))),
    );
    sync();
    const merged = readSite<Site>(a);
    expect(merged).toEqual(readSite(b));
    expect(sectionsOf(merged).map((x) => x.id)).toEqual(["hero", "about"]);
    expect(sectionsOf(merged, "page-1")).toEqual([
      expect.objectContaining({ id: "faq", hidden: true }),
    ]);
  });

  it("a removed section stays removed; a removed page takes its sections with it", () => {
    const { a, b, sync, edit } = pair(site());
    edit(a, (s) => onPage(s, "home", (l) => l.filter((x) => x.id !== "about")));
    edit(b, (s) =>
      onPage(s, "home", (l) => l.map((x) => (x.id === "about" ? { ...x, hidden: true } : x))),
    );
    sync();
    expect(sectionsOf(readSite<Site>(a)).map((x) => x.id)).toEqual(["hero", "faq"]);

    edit(b, (s) => onPage(s, "page-1", () => [{ id: "late", kind: "text", body: {} }]));
    edit(a, (s) => ({ ...s, pages: s.pages.filter((p) => p.id !== "page-1") }));
    sync();
    const merged = readSite<Site>(a);
    expect(merged.pages.map((p) => p.id)).toEqual(["home"]);
    expect(JSON.stringify(merged)).not.toContain("late");
  });

  it("folding a draft saved elsewhere (prev = null) makes the document equal to it", () => {
    const d = siteDocFrom(site());
    const other = onPage(site(), "home", (l) => l.slice(0, 1));
    other.design = { preset: "night", mode: "dark" };
    writeSite(d, null, other);
    expect(readSite(d)).toEqual(other);
  });

  it("siteKeys lists orphaned sections too, so their ids are never reused (a page id coming back)", () => {
    const base = siteDocFrom(site());
    const a = new Y.Doc();
    const b = new Y.Doc();
    Y.applyUpdate(a, Y.encodeStateAsUpdate(base));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(base));
    const add = (d: Y.Doc, f: (s: Site) => Site) => {
      const now = readSite<Site>(d);
      writeSite(d, now, f(structuredClone(now)), "local");
    };
    add(a, (s) => ({
      ...s,
      pages: [...s.pages, { id: "page-1", path: "/p", title: {}, sections: [] }],
    }));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    // b adds a section to the page while a removes the page.
    add(b, (s) => onPage(s, "page-1", () => [{ id: "late", kind: "text", body: {} }]));
    add(a, (s) => ({ ...s, pages: s.pages.filter((p) => p.id !== "page-1") }));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    for (const d of [a, b]) {
      expect(JSON.stringify(readSite(d))).not.toContain("late");
      const keys = siteKeys(d);
      expect(keys.has("late")).toBe(true);
      expect(keys.has("home")).toBe(true);
    }
  });

  it("an unchanged write adds nothing to the document", () => {
    const d = siteDocFrom(site());
    const sv = Y.encodeStateVector(d);
    writeSite(d, readSite(d), site());
    // An empty update is 2 bytes (no structs, empty delete set).
    expect(Y.encodeStateAsUpdate(d, sv).length).toBe(2);
  });

  it("the generated pages, the app banner and the Beta confirmation survive the shared draft", () => {
    const base = site();
    const doc = siteDocFrom(base);
    const next = {
      ...base,
      generated: { trial: false },
      appBanner: { on: false },
      betaConfirmed: ["hi", "ur"],
    };
    writeSite(doc, base, next);
    expect(readSite(doc)).toEqual(next);
    // Taking them away again removes them.
    writeSite(doc, next, base);
    expect(readSite(doc)).toEqual(base);
  });
});
