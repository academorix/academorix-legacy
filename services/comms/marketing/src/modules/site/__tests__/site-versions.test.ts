import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  siteSafetyProblems,
  type PublicSiteDocument,
  type SiteDocumentV2,
  type SiteSectionV2,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, tenancy } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { getOrm } from "../../../database/orm";
import { SITE_VERSIONS_KEPT, recordSiteVersion } from "../functions/site-version-store";
import { withoutGone } from "../actions/site-versions";
import { publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * The website's published versions (canvas EditorHistory): every publish keeps what went live,
 * listed newest first with who, when and what changed; one can be read to compare and restored as
 * the draft through the same save and version guard (the live site does not change); records that
 * can't come back are left out and counted; the last 50 are kept; another academy sees none of it
 * (endpoints and RLS); only website editors get in.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

interface World extends OpsWorld {
  host: string;
}

async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  return { ...w, host: `${academy!.slug}.sites.academorix.test` };
}

const hero = (title: string): SiteSectionV2 => ({ id: "hero", kind: "hero", title: { en: title } });

const doc = (sections: SiteSectionV2[]): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [{ id: "home", path: "/", title: { en: "Home" }, sections }],
  seo: {},
});

async function saveAndPublish(w: World, d: SiteDocumentV2): Promise<number> {
  const v = await marketing.siteEditorV2({ authData: w.owner });
  const saved = await marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: d },
    { authData: w.owner },
  );
  await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: w.owner });
  return saved.version;
}

let A: World;
let B: World;

beforeAll(async () => {
  A = await world("sva");
  B = await world("svb");
  await saveAndPublish(A, doc([hero("First words")]));
  await saveAndPublish(
    A,
    doc([
      hero("Second words"),
      { id: "faq", kind: "faq", items: [{ question: { en: "When?" }, answer: { en: "Daily" } }] },
    ]),
  );
});

describe("published versions", () => {
  it("keeps every publish, newest first, with who, when and what it changed", async () => {
    const list = await marketing.siteVersions({ authData: A.owner });
    expect(list.kept).toBe(SITE_VERSIONS_KEPT);
    expect(list.versions.map((v) => v.number)).toEqual([2, 1]);
    const [second, first] = list.versions;
    expect(second!.live).toBe(true);
    expect(first!.live).toBe(false);
    expect(Date.parse(second!.publishedAt)).toBeGreaterThan(0);
    expect(second!.changes.sections).toEqual({ added: ["faq"], removed: [], changed: ["hero"] });
    // The first publish: everything is new.
    expect(first!.changes.pages.added).toEqual(["home"]);
    expect(first!.changes.sections.added).toEqual(["hero"]);
  });

  it("reads one version's document to compare", async () => {
    const list = await marketing.siteVersions({ authData: A.owner });
    const one = await marketing.siteVersion({ id: list.versions[1]!.id }, { authData: A.owner });
    expect(one.number).toBe(1);
    expect(one.document.pages[0]!.sections).toEqual([hero("First words")]);
    expect(await code(marketing.siteVersion({ id: "sv_nope" }, { authData: A.owner }))).toBe(
      "not_found",
    );
  });

  it("restores a version as the draft through the version guard; the live site stays", async () => {
    const list = await marketing.siteVersions({ authData: A.owner });
    const first = list.versions.find((v) => v.number === 1)!;
    const v = await marketing.siteEditorV2({ authData: A.owner });
    // A stale editor gets the same refusal as a stale save.
    expect(
      await code(
        marketing.restoreSiteVersion(
          { idempotencyKey: idem(), id: first.id, version: v.version - 1 },
          { authData: A.owner },
        ),
      ),
    ).toBe("aborted");
    const r = await marketing.restoreSiteVersion(
      { idempotencyKey: idem(), id: first.id, version: v.version },
      { authData: A.owner },
    );
    expect(r.version).toBe(v.version + 1);
    expect(r.restored).toEqual({ number: 1, leftOutRecords: 0, hiddenPictures: 0 });
    expect(r.draft.pages[0]!.sections).toEqual([hero("First words")]);
    expect(r.unpublishedChanges).toBe(true);
    const site = await marketing.resolveSite({ host: A.host, accept: "v2" });
    expect(site.renderer).toBe("v2");
    expect(
      (site.site as PublicSiteDocument).pages[0]!.sections.map((x: { id: string }) => x.id),
    ).toEqual(["hero", "faq"]);
  });

  it("leaves out records that can't come back, and counts them", async () => {
    const programmes = (ref: string): SiteSectionV2 =>
      ({
        id: "progs",
        kind: "programmes",
        items: [{ ref, label: { en: "Mini Falcons" } }],
      }) as SiteSectionV2;
    // A version that names another academy's group (as if archived since): not A's to choose now.
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      recordSiteVersion(em, {
        document: doc([hero("Old"), programmes(B.u10.id)]),
        previous: null,
        draftVersion: 1,
        publishedBy: fromPublicId("user", A.owner.userID),
      }),
    );
    const list = await marketing.siteVersions({ authData: A.owner });
    const top = list.versions[0]!;
    expect(top.live).toBe(false);
    const v = await marketing.siteEditorV2({ authData: A.owner });
    const r = await marketing.restoreSiteVersion(
      { idempotencyKey: idem(), id: top.id, version: v.version },
      { authData: A.owner },
    );
    expect(r.restored.leftOutRecords).toBe(1);
    const progs = r.draft.pages[0]!.sections.find((s) => s.id === "progs") as { items: unknown[] };
    expect(progs.items).toEqual([]);
  });

  it("restores a version whose results team, open-day branch and form choices are no longer choosable", async () => {
    const D = await world("svd");
    const other = await world("sve");
    // Another academy's branch and teams: not D's to choose now.
    const gone = (r: string) => ({ ref: r, label: { en: "Gone" } });
    const mine = { ref: D.u10.id, label: { en: "Mine" } };
    const version = doc([
      hero("Old"),
      { id: "res", kind: "results", items: [gone(other.u10.id)] } as unknown as SiteSectionV2,
      {
        id: "open",
        kind: "openday",
        // A whole open day (its day is required by the section type the restore answers with).
        date: "2027-03-14",
        title: { en: "Open day" },
        branch: gone(other.branch.id),
      } as unknown as SiteSectionV2,
      {
        id: "form",
        kind: "form",
        variant: "trial",
        branch: gone(other.branch.id),
        programmes: [gone(other.u10.id), mine],
      } as unknown as SiteSectionV2,
    ]);
    await withTenant(await getOrm(), { tenantID: D.tenantId }, (em) =>
      recordSiteVersion(em, {
        document: version,
        previous: null,
        draftVersion: 1,
        publishedBy: fromPublicId("user", D.owner.userID),
      }),
    );
    const top = (await marketing.siteVersions({ authData: D.owner })).versions[0]!;
    const v = await marketing.siteEditorV2({ authData: D.owner });
    // At the tip this was a 403 (marketing_you_cannot_choose_that_record).
    const r = await marketing.restoreSiteVersion(
      { idempotencyKey: idem(), id: top.id, version: v.version },
      { authData: D.owner },
    );
    expect(r.restored.leftOutRecords).toBe(4);
    const form = r.draft.pages[0]!.sections.find((x) => x.id === "form") as {
      programmes: { ref: string }[];
      branch: unknown;
    };
    expect(form.branch).toBeNull();
    expect(form.programmes.map((c) => c.ref)).toEqual([D.u10.id]);
  });

  it("keeps the last 50", async () => {
    const C = await world("svc");
    const orm = await getOrm();
    const user = fromPublicId("user", C.owner.userID);
    for (let i = 0; i < SITE_VERSIONS_KEPT + 3; i++)
      await withTenant(orm, { tenantID: C.tenantId }, (em) =>
        recordSiteVersion(em, {
          document: doc([hero(`Words ${i}`)]),
          previous: null,
          draftVersion: i + 1,
          publishedBy: user,
        }),
      );
    const list = await marketing.siteVersions({ authData: C.owner });
    expect(list.versions).toHaveLength(SITE_VERSIONS_KEPT);
    expect(list.versions[0]!.number).toBe(SITE_VERSIONS_KEPT + 3);
    expect(list.versions.at(-1)!.number).toBe(4);
  });

  it("only website editors get in", async () => {
    expect(await code(marketing.siteVersions({ authData: A.coach }))).toBe("permission_denied");
    const list = await marketing.siteVersions({ authData: A.owner });
    expect(
      await code(
        marketing.restoreSiteVersion(
          { idempotencyKey: idem(), id: list.versions[0]!.id, version: 1 },
          { authData: A.coach },
        ),
      ),
    ).toBe("permission_denied");
  });
});

describe("published versions: tenant isolation", () => {
  it("another academy lists none of them and gets not_found for each", async () => {
    const mine = await marketing.siteVersions({ authData: A.owner });
    expect(mine.versions.length).toBeGreaterThan(0);
    expect((await marketing.siteVersions({ authData: B.owner })).versions).toEqual([]);
    const id = mine.versions[0]!.id;
    expect(await code(marketing.siteVersion({ id }, { authData: B.owner }))).toBe("not_found");
    expect(
      await code(
        marketing.restoreSiteVersion(
          { idempotencyKey: idem(), id, version: 0 },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    // B's draft was never touched.
    expect((await marketing.siteEditorV2({ authData: B.owner })).version).toBe(0);
  });

  it("RLS is fail-closed: a query outside withTenant sees no versions", async () => {
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM site_versions`),
    );
    expect(rows[0]!.n).toBe(0);
  });
});

describe("withoutGone (pure)", () => {
  it("drops only the choices that are not allowed, and counts them", () => {
    const d = doc([
      hero("x"),
      {
        id: "p",
        kind: "programmes",
        items: [
          { ref: "a", label: { en: "A" } },
          { ref: "b", label: { en: "B" } },
        ],
      } as SiteSectionV2,
    ]);
    const r = withoutGone(d, new Set(["a"]));
    expect(r.leftOut).toBe(1);
    expect((r.doc.pages[0]!.sections[1] as { items: { ref: string }[] }).items).toEqual([
      { ref: "a", label: { en: "A" } },
    ]);
    expect(r.doc.pages[0]!.sections[0]).toBe(d.pages[0]!.sections[0]);
  });

  const allow = (...refs: string[]) => new Set(refs);
  const choice = (ref: string) => ({ ref, label: { en: ref } });
  const only = (d: SiteDocumentV2) => d.pages[0]!.sections[0] as unknown as Record<string, unknown>;

  it("drops a results team that is gone", () => {
    const d = doc([{ id: "r", kind: "results", items: [choice("a"), choice("x")] } as never]);
    const r = withoutGone(d, allow("a"));
    expect(r.leftOut).toBe(1);
    expect(only(r.doc).items).toEqual([choice("a")]);
  });

  it("clears an open day's branch that is gone, and keeps one that is allowed", () => {
    const gone = doc([{ id: "o", kind: "openday", branch: choice("x") } as never]);
    const r = withoutGone(gone, allow("a"));
    expect(only(r.doc).branch).toBeNull();
    expect(r.leftOut).toBe(1);
    const fine = doc([{ id: "o", kind: "openday", branch: choice("a") } as never]);
    const same = withoutGone(fine, allow("a"));
    expect(same.leftOut).toBe(0);
    expect(same.doc.pages[0]!.sections[0]).toBe(fine.pages[0]!.sections[0]);
  });

  it("clears a form's branch and drops its programmes that are gone", () => {
    const d = doc([
      {
        id: "f",
        kind: "form",
        variant: "trial",
        branch: choice("x"),
        programmes: [choice("a"), choice("x")],
      } as never,
    ]);
    const r = withoutGone(d, allow("a"));
    expect(r.leftOut).toBe(2);
    expect(only(r.doc).branch).toBeNull();
    expect(only(r.doc).programmes).toEqual([choice("a")]);
    expect(only(r.doc).hidden).toBeUndefined();
  });

  it("hides a form whose chosen programmes are all gone instead of widening it", () => {
    const d = doc([
      {
        id: "f",
        kind: "form",
        variant: "trial",
        title: { en: "Book" },
        programmes: [choice("x"), choice("y")],
      } as never,
    ]);
    const r = withoutGone(d, allow("a"));
    expect(r.leftOut).toBe(2);
    expect(only(r.doc).programmes).toBeNull();
    expect(only(r.doc).hidden).toBe(true);
    expect(siteSafetyProblems(r.doc).some((p) => /tick at least one programme/.test(p))).toBe(
      false,
    );
  });

  it("drops a fees section's offers and camps that are gone, not just its plans", () => {
    const d = doc([
      {
        id: "fees",
        kind: "fees",
        items: [choice("p")],
        offers: [choice("sibling"), choice("o1")],
        camps: [choice("c1")],
      } as never,
    ]);
    const r = withoutGone(d, allow("p", "sibling"));
    expect(r.leftOut).toBe(2);
    expect(only(r.doc).items).toEqual([choice("p")]);
    expect(only(r.doc).offers).toEqual([choice("sibling")]);
    expect(only(r.doc).camps).toEqual([]);
  });
});
