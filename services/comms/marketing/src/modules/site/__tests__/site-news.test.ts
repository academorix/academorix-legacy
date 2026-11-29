import { newPublicId, withGlobal } from "@academorix/db";
import type { SiteDocumentV2, SiteNewsPostInput } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { files, iam, identity, marketing, settings, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { getOrm } from "../../../database/orm";
import { SHOW_ME_KEY } from "../services/site-coaches";
import { serveSiteImage, sweepSiteImages } from "../actions/site-images";
import { declareStaff, publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * News on the website (canvas SiteNews, SiteNewsPost, SiteNewsMore): staff write a draft, save it
 * under the version guard, publish it now or at a set time, take it off and delete it; the public
 * sees only live posts on /news (newest first, topic counts, a topic filter, paging) and one post
 * by its address with three to keep reading; the author shows only with their own yes; a draft
 * or a post whose time has not come is never public; only website editors get in; another
 * academy sees none of it (endpoints, the public host and RLS).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const as = (a: AuthData) => ({ authData: a });

interface World extends OpsWorld {
  host: string;
}

async function world(tag: string, flags: Record<string, boolean> = {}): Promise<World> {
  const w = await opsWorld(tag, { flags });
  // The staff declaration: an author shows on the public page only after the academy confirmed it.
  await declareStaff(w.tenantId);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  const host = `${academy!.slug}.sites.academorix.test`;
  // A live redesigned site (the public news needs one).
  const d: SiteDocumentV2 = {
    schema: 2,
    defaultLocale: "en",
    locales: ["en"],
    design: { preset: "bold", mode: "system" },
    announcement: null,
    header: { links: [], button: null },
    footer: { links: [] },
    pages: [
      {
        id: "home",
        path: "/",
        title: { en: "Home" },
        sections: [{ id: "hero", kind: "hero", title: { en: "Welcome" } }],
      },
    ],
    seo: {},
  };
  const v = await marketing.siteEditorV2(as(w.owner));
  const saved = await marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: d },
    as(w.owner),
  );
  await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, as(w.owner));
  return { ...w, host };
}

/** A real member with a staff role and a staff record (the author). */
async function staffMember(w: World, name: string) {
  const userId = newPublicId("user");
  await identity.addMembership({
    userId,
    tenantId: w.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role: "coach", scopeId: w.rootScopeId },
    as(w.owner),
  );
  const { staffId } = await tenancy.saveStaff(
    { userId, name, title: "coach", email: null },
    as(w.owner),
  );
  const auth = authAs({
    tenantID: w.tenantId,
    userID: userId,
    grants: [grant("coach", w.rootPath)],
    name,
  });
  return { staffId, auth };
}

const input = (title: string, over: Partial<SiteNewsPostInput> = {}): SiteNewsPostInput => ({
  title: { en: title },
  topic: "camps",
  body: { en: `${title}: the first paragraph.\n\n## Details\n\nMore words here.` },
  cover: null,
  images: [],
  author: null,
  links: [{ label: { en: "Book a trial" }, href: "/trial" }],
  ...over,
});

let A: World;
let B: World;

beforeAll(async () => {
  // A is a demo-seeded academy (tenants.flags.demoWorld), as the demo verification marks need (SI30):
  // setSiteDemoMarks refuses any other academy, and that guard stays. Rule: 53c3a66b3a
  // "fix(marketing,tenancy): demo marks need a demo-seeded academy; production guard tested (SI30)".
  A = await world("nwa", { demoWorld: true });
  B = await world("nwb");
});

describe("news in the editor", () => {
  it("creates a draft with an address from its title; a draft is not public", async () => {
    const p = await marketing.createSiteNews(
      { idempotencyKey: idem(), post: input("Winter camp: four days") },
      as(A.owner),
    );
    expect(p.id).toMatch(/^nws_/);
    expect(p.slug).toBe("winter-camp-four-days");
    expect(p.status).toBe("draft");
    expect(p.publishProblems).toEqual([]);
    // No picture: no consent chip, nothing to clear.
    expect(p.coverConsent).toBeNull();
    expect(p.pictures).toEqual({ total: 0, cleared: 0, blocked: 0 });
    expect(p.editedBy).not.toBeUndefined();
    const list = await marketing.publicNewsList({ host: A.host });
    expect(list.posts.map((x) => x.slug)).not.toContain(p.slug);
    expect(await code(marketing.publicNewsPostBySlug({ host: A.host, slug: p.slug }))).toBe(
      "not_found",
    );
  });

  it("saves under the version guard and refuses what is not a post", async () => {
    const p = await marketing.createSiteNews(
      { idempotencyKey: idem(), post: input("Pitch 2 floodlights") },
      as(A.owner),
    );
    const saved = await marketing.saveSiteNews(
      { idempotencyKey: idem(), id: p.id, version: p.version, post: input("New floodlights") },
      as(A.owner),
    );
    expect(saved.version).toBe(p.version + 1);
    expect(saved.slug).toBe("new-floodlights");
    expect(
      await code(
        marketing.saveSiteNews(
          { idempotencyKey: idem(), id: p.id, version: p.version, post: input("Stale") },
          as(A.owner),
        ),
      ),
    ).toBe("aborted");
    expect(
      await code(
        marketing.saveSiteNews(
          {
            idempotencyKey: idem(),
            id: p.id,
            version: saved.version,
            post: input("Bad", { topic: "gossip" }),
          },
          as(A.owner),
        ),
      ),
    ).toBe("invalid_argument");
    // A picture this website never registered.
    expect(
      await code(
        marketing.saveSiteNews(
          {
            idempotencyKey: idem(),
            id: p.id,
            version: saved.version,
            post: input("Pic", {
              cover: { key: "img_notregistered1", alt: { en: "x" }, people: "none" },
            }),
          },
          as(A.owner),
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("publishes now; the public list and the post show it with its buttons", async () => {
    const p = await marketing.createSiteNews(
      { idempotencyKey: idem(), post: input("U10 boys win round 5", { topic: "results" }) },
      as(A.owner),
    );
    const live = await marketing.publishSiteNews(
      { idempotencyKey: idem(), id: p.id, version: p.version },
      as(A.owner),
    );
    expect(live.status).toBe("published");
    expect(live.publishedAt).not.toBeNull();
    const list = await marketing.publicNewsList({ host: A.host });
    expect(list.posts[0]!.slug).toBe(p.slug);
    expect(list.topics.find((t) => t.topic === "results")?.count).toBe(1);
    expect(list.posts[0]!.excerpt.en).toBe("U10 boys win round 5: the first paragraph.");
    const one = await marketing.publicNewsPostBySlug({ host: A.host, slug: p.slug });
    expect(one.post.links).toEqual([{ label: { en: "Book a trial" }, href: "/trial" }]);
    expect(one.post.author).toBeNull();
    // Nothing internal leaves: no post id, no user or staff id.
    expect(JSON.stringify(one)).not.toMatch(/nws_|usr_|stf_[A-Za-z0-9]{6,}[^_]/);
  });

  it("the small markup (italic, lists, a quote) is stored as written and never leaks into the excerpt", async () => {
    const body =
      "*Warm-up* starts at 16:00.\n\n- Bring water\n- Bring shin guards\n\n1. Arrive early\n2. Check in\n\n> We play for fun first.";
    const p = await marketing.createSiteNews(
      { idempotencyKey: idem(), post: input("Camp day notes", { body: { en: body } }) },
      as(A.owner),
    );
    const live = await marketing.publishSiteNews(
      { idempotencyKey: idem(), id: p.id, version: p.version },
      as(A.owner),
    );
    expect(live.status).toBe("published");
    const one = await marketing.publicNewsPostBySlug({ host: A.host, slug: p.slug });
    expect(one.post.body.en).toBe(body);
    const list = await marketing.publicNewsList({ host: A.host });
    const excerpt = list.posts.find((x) => x.slug === p.slug)!.excerpt.en!;
    expect(excerpt).toBe("Warm-up starts at 16:00.");
    expect(excerpt).not.toMatch(/[*>]|- /);
    await marketing
      .deleteSiteNews({ idempotencyKey: idem(), id: p.id }, as(A.owner))
      .catch(() => {});
  });

  it("schedules a post: not public before its time", async () => {
    const p = await marketing.createSiteNews(
      { idempotencyKey: idem(), post: input("Stroke school moves", { topic: "swimming" }) },
      as(A.owner),
    );
    const at = new Date(Date.now() + 2 * 24 * 3600_000).toISOString();
    const s = await marketing.publishSiteNews(
      { idempotencyKey: idem(), id: p.id, version: p.version, at },
      as(A.owner),
    );
    expect(s.status).toBe("scheduled");
    expect(s.shownStatus).toBe("scheduled");
    expect(s.publishAt).toBe(at);
    const list = await marketing.publicNewsList({ host: A.host });
    expect(list.posts.map((x) => x.slug)).not.toContain(p.slug);
    expect(
      await code(
        marketing.publishSiteNews(
          {
            idempotencyKey: idem(),
            id: p.id,
            version: s.version,
            at: new Date(Date.now() - 60_000).toISOString(),
          },
          as(A.owner),
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("refuses to publish an incomplete post", async () => {
    const p = await marketing.createSiteNews(
      { idempotencyKey: idem(), post: input("x", { title: { ar: "عنوان" } }) },
      as(A.owner),
    );
    expect(p.publishProblems.length).toBeGreaterThan(0);
    expect(
      await code(
        marketing.publishSiteNews(
          { idempotencyKey: idem(), id: p.id, version: p.version },
          as(A.owner),
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("filters by topic and pages the list", async () => {
    const all = await marketing.publicNewsList({ host: A.host });
    const results = await marketing.publicNewsList({ host: A.host, topic: "results" });
    expect(results.posts.every((x) => x.topic === "results")).toBe(true);
    expect(results.total).toBeLessThanOrEqual(all.total);
    const page = await marketing.publicNewsList({ host: A.host, limit: "1", offset: "0" });
    expect(page.posts).toHaveLength(1);
    expect(page.total).toBe(all.total);
  });

  it("takes a post off and deletes one", async () => {
    const p = await marketing.createSiteNews(
      { idempotencyKey: idem(), post: input("Belt grading") },
      as(A.owner),
    );
    const live = await marketing.publishSiteNews(
      { idempotencyKey: idem(), id: p.id, version: p.version },
      as(A.owner),
    );
    const off = await marketing.unpublishSiteNews(
      { idempotencyKey: idem(), id: p.id, version: live.version },
      as(A.owner),
    );
    expect(off.status).toBe("draft");
    // The address stays once it was live.
    expect(off.slug).toBe(live.slug);
    expect(await code(marketing.publicNewsPostBySlug({ host: A.host, slug: live.slug }))).toBe(
      "not_found",
    );
    expect(
      (await marketing.deleteSiteNews({ idempotencyKey: idem(), id: p.id }, as(A.owner))).deleted,
    ).toBe(true);
    expect(await code(marketing.siteNewsPost({ id: p.id }, as(A.owner)))).toBe("not_found");
  });

  it("shows the author only with their own yes", async () => {
    const s = await staffMember(A, "Omar Haddad");
    const p = await marketing.createSiteNews(
      {
        idempotencyKey: idem(),
        post: input("Open day at Marina", {
          topic: "events",
          author: { ref: s.staffId, label: { en: "Omar Haddad" }, role: { en: "Head coach" } },
        }),
      },
      as(A.owner),
    );
    await marketing.publishSiteNews(
      { idempotencyKey: idem(), id: p.id, version: p.version },
      as(A.owner),
    );
    const before = await marketing.publicNewsPostBySlug({ host: A.host, slug: p.slug });
    expect(before.post.author).toBeNull();
    await settings.putValue(
      { idempotencyKey: idem(), scope: "user", key: SHOW_ME_KEY, value: true },
      as(s.auth),
    );
    const after = await marketing.publicNewsPostBySlug({ host: A.host, slug: p.slug });
    expect(after.post.author?.name).toEqual({ en: "Omar Haddad" });
    expect(after.post.author?.role).toEqual({ en: "Head coach" });
    expect(JSON.stringify(after.post.author)).not.toContain(s.staffId);
    // The /news page's featured post (the newest) carries its author by the same rule.
    const list = await marketing.publicNewsList({ host: A.host });
    expect(list.posts[0]!.slug).toBe(p.slug);
    expect(list.featuredAuthor?.name).toEqual({ en: "Omar Haddad" });
  });

  it("marks the author only when the verification source says so, by the key and never the ref (wave 11)", async () => {
    const s = await staffMember(A, "Lina Farouk");
    await settings.putValue(
      { idempotencyKey: idem(), scope: "user", key: SHOW_ME_KEY, value: true },
      as(s.auth),
    );
    const p = await marketing.createSiteNews(
      {
        idempotencyKey: idem(),
        post: input("Summer plans", {
          topic: "events",
          author: { ref: s.staffId, label: { en: "Lina Farouk" }, role: { en: "Coach" } },
        }),
      },
      as(A.owner),
    );
    await marketing.publishSiteNews(
      { idempotencyKey: idem(), id: p.id, version: p.version },
      as(A.owner),
    );
    const plain = await marketing.publicNewsPostBySlug({ host: A.host, slug: p.slug });
    expect(plain.post.author?.name).toEqual({ en: "Lina Farouk" });
    expect(plain.post.author).not.toHaveProperty("verified");
    await marketing.setSiteDemoMarks({
      tenantId: A.tenantId,
      academy: { verified: false, checkedOn: null },
      coaches: [s.staffId],
    });
    const marked = await marketing.publicNewsPostBySlug({ host: A.host, slug: p.slug });
    expect(marked.post.author?.verified).toBe(true);
    expect(JSON.stringify(marked.post.author)).not.toContain(s.staffId);
    await marketing.setSiteDemoMarks({
      tenantId: A.tenantId,
      academy: { verified: false, checkedOn: null },
      coaches: [],
    });
    const gone = await marketing.publicNewsPostBySlug({ host: A.host, slug: p.slug });
    expect(gone.post.author).not.toHaveProperty("verified");
  });

  it("the site's shell carries the academy's mark on every page (resolve), only while verified", async () => {
    const off = await marketing.resolveSite({ host: A.host, accept: "v2" });
    expect(off.academyMark).toBeUndefined();
    await marketing.setSiteDemoMarks({
      tenantId: A.tenantId,
      academy: { verified: true, checkedOn: "2026-11-10" },
      coaches: [],
    });
    const on = await marketing.resolveSite({ host: A.host, accept: "v2" });
    expect(on.academyMark).toEqual({ verified: true, checkedOn: "2026-11-10" });
    // Nothing else of the check travels: the mark and its day.
    expect(Object.keys(on.academyMark!).sort()).toEqual(["checkedOn", "verified"]);
    await marketing.setSiteDemoMarks({
      tenantId: A.tenantId,
      academy: { verified: false, checkedOn: null },
      coaches: [],
    });
    expect(
      (await marketing.resolveSite({ host: A.host, accept: "v2" })).academyMark,
    ).toBeUndefined();
  });

  it("demo marks are refused for an academy the demo seed did not make (SI30)", async () => {
    // Rule: 53c3a66b3a "fix(marketing,tenancy): demo marks need a demo-seeded academy; production
    // guard tested (SI30)".
    expect((await tenancy.demoWorldTenant({ tenantId: A.tenantId })).demoWorld).toBe(true);
    expect((await tenancy.demoWorldTenant({ tenantId: B.tenantId })).demoWorld).toBe(false);
    expect(
      await code(
        marketing.setSiteDemoMarks({
          tenantId: B.tenantId,
          academy: { verified: true, checkedOn: "2026-11-10" },
          coaches: [],
        }),
      ),
    ).toBe("failed_precondition");
    expect(
      (await marketing.resolveSite({ host: B.host, accept: "v2" })).academyMark,
    ).toBeUndefined();
  });

  it("only website editors get in", async () => {
    expect(await code(marketing.listSiteNews(as(A.coach)))).toBe("permission_denied");
    expect(
      await code(
        marketing.createSiteNews({ idempotencyKey: idem(), post: input("x") }, as(A.coach)),
      ),
    ).toBe("permission_denied");
  });
});

describe("news pictures", () => {
  /** platform/files stubbed as in site-images.test.ts: every picture clean with its widths. */
  function fileStore(): void {
    vi.spyOn(files, "attachFiles").mockResolvedValue({ files: [] } as never);
    vi.spyOn(files, "siteImageFiles").mockImplementation((async (req: { fileIds: string[] }) => ({
      files: req.fileIds.map((fileId) => ({
        fileId,
        status: "clean",
        variants: ["480", "960", "1600"],
        width: 1600,
        height: 1067,
      })),
    })) as never);
    vi.spyOn(files, "ownedFileUrl").mockImplementation((async (req: {
      fileId: string;
      variant?: string;
    }) => ({
      url: `https://bucket.test/${req.fileId}/v/${req.variant}?sig=x`,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    })) as never);
    vi.spyOn(files, "removeOwnedFiles").mockResolvedValue({ removed: 0 } as never);
  }
  afterEach(() => vi.restoreAllMocks());

  it("a live post's cover is served by the picture path, a draft's is not, and is never unused", async () => {
    fileStore();
    const img = await marketing.registerSiteImage(
      { idempotencyKey: idem(), fileId: newPublicId("file"), people: "none" },
      as(A.owner),
    );
    const cover = {
      key: img.key,
      alt: { en: "Cones laid out on the pitch" },
      people: "none" as const,
    };
    const p = await marketing.createSiteNews(
      { idempotencyKey: idem(), post: input("New cones for the pitch", { cover }) },
      as(A.owner),
    );
    // The cover has no people in it: cleared, and the post says so.
    expect(p.coverConsent).toEqual({ state: "none", tagged: 0, shown: 0 });
    expect(p.pictures).toEqual({ total: 1, cleared: 1, blocked: 0 });
    // A draft's picture is not public.
    expect(await serveSiteImage({ host: A.host, key: img.key, w: "960" })).toEqual({
      status: "not_found",
    });
    await marketing.publishSiteNews(
      { idempotencyKey: idem(), id: p.id, version: p.version },
      as(A.owner),
    );
    expect(await serveSiteImage({ host: A.host, key: img.key, w: "960" })).toMatchObject({
      status: "redirect",
      url: expect.stringContaining("/v/960"),
    });
    const one = await marketing.publicNewsPostBySlug({ host: A.host, slug: p.slug });
    expect(one.post.cover).toMatchObject({ key: img.key, width: 1600, height: 1067 });
    // Another academy's host never serves it.
    expect(await serveSiteImage({ host: B.host, key: img.key, w: "960" })).toEqual({
      status: "not_found",
    });
    // The hourly sweep counts a post's picture as used (no 30-day clock starts).
    await sweepSiteImages(A.tenantId, new Date(Date.now() + 40 * 24 * 3600_000));
    expect(await serveSiteImage({ host: A.host, key: img.key, w: "480" })).toMatchObject({
      status: "redirect",
    });
  });
});

describe("news: tenant isolation", () => {
  it("another academy lists none of A's posts and gets not_found for each", async () => {
    const mine = await marketing.listSiteNews(as(A.owner));
    expect(mine.posts.length).toBeGreaterThan(0);
    expect((await marketing.listSiteNews(as(B.owner))).posts).toEqual([]);
    const p = mine.posts[0]!;
    expect(await code(marketing.siteNewsPost({ id: p.id }, as(B.owner)))).toBe("not_found");
    expect(
      await code(
        marketing.saveSiteNews(
          { idempotencyKey: idem(), id: p.id, version: p.version, post: input("Taken") },
          as(B.owner),
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        marketing.publishSiteNews(
          { idempotencyKey: idem(), id: p.id, version: p.version },
          as(B.owner),
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(marketing.deleteSiteNews({ idempotencyKey: idem(), id: p.id }, as(B.owner))),
    ).toBe("not_found");
    // A's post is still A's, unchanged.
    expect((await marketing.siteNewsPost({ id: p.id }, as(A.owner))).version).toBe(p.version);
  });

  it("B's public host never shows A's posts", async () => {
    const a = await marketing.publicNewsList({ host: A.host });
    expect(a.posts.length).toBeGreaterThan(0);
    expect((await marketing.publicNewsList({ host: B.host })).posts).toEqual([]);
    expect(
      await code(marketing.publicNewsPostBySlug({ host: B.host, slug: a.posts[0]!.slug })),
    ).toBe("not_found");
    expect(await code(marketing.publicNewsList({ host: "nobody.sites.academorix.test" }))).toBe(
      "not_found",
    );
  });

  it("RLS is fail-closed: a query outside withTenant sees no posts", async () => {
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM site_news_posts`),
    );
    expect(rows[0]!.n).toBe(0);
  });
});
