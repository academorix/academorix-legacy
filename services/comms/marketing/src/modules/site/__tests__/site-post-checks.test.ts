import type { PublicSiteDocument, PublicSocialSection, SiteDocumentV2 } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, tenancy } from "~encore/clients";

import type { Hop, HopAnswer } from "../../../../../../lib/guarded-fetch";
import { idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { publicSite } from "../actions/site";
import {
  askPost,
  checkSitePosts,
  gonePostsOf,
  postAnswerOf,
  postLinksOf,
  POSTS_PER_RUN,
} from "../actions/site-post-checks";
import { publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * "When the post is gone" (canvas EditorEmbedBlocks, sites revamp wave 3j): the daily check asks
 * each post link of a site whether the post still answers. Only "not found" and "gone" count; a
 * timeout, a refusal or an error never does. The network here is a fake hop.
 */

const POST = "https://www.instagram.com/p/Cabc123_x/";
const OTHER = "https://www.facebook.com/eliteacademy/posts/10002345";

const answer = (status: number, location: string | null = null): HopAnswer => ({
  status,
  location,
  contentType: "text/html",
  body: Buffer.alloc(0),
});

/** A fake internet: the answer each URL gives; anything else is 404. */
const internet = (by: Record<string, HopAnswer | "throw">): { hop: Hop; asked: string[] } => {
  const asked: string[] = [];
  return {
    asked,
    hop: async (url) => {
      asked.push(url);
      const a = by[url];
      if (a === "throw") throw new Error("network down");
      return a ?? answer(404);
    },
  };
};

const doc = (urls: { url: string; hidden?: boolean }[]): SiteDocumentV2 => ({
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
      sections: urls.map((u, i) => ({
        id: `post${i}`,
        kind: "social" as const,
        url: u.url,
        ...(u.hidden ? { hidden: true } : {}),
      })),
    },
  ],
  seo: {},
});

describe("what a status says of a post (pure)", () => {
  it("only not found and gone count as gone; a doubt changes nothing", () => {
    expect(postAnswerOf(200)).toBe("ok");
    expect(postAnswerOf(302)).toBe("ok");
    expect(postAnswerOf(404)).toBe("gone");
    expect(postAnswerOf(410)).toBe("gone");
    for (const s of [401, 403, 429, 500, 503]) expect(postAnswerOf(s), String(s)).toBe("unknown");
  });

  it("the post links of a document: social sections only, valid links only", () => {
    const d = doc([
      { url: POST },
      { url: OTHER, hidden: true },
      { url: "https://example.com/not-social" },
      { url: "<blockquote>x</blockquote>" },
    ]);
    expect(postLinksOf(d).sort()).toEqual([OTHER, POST].sort());
    expect(postLinksOf(d, { shown: true })).toEqual([POST]);
    expect(postLinksOf(null)).toEqual([]);
  });
});

describe("asking the service", () => {
  it("not found is gone, an answer is ok, anything else is unknown", async () => {
    const net = internet({ [POST]: answer(404), [OTHER]: answer(200) });
    expect(await askPost(POST, net.hop)).toBe("gone");
    expect(await askPost(OTHER, net.hop)).toBe("ok");
    expect(await askPost(POST, internet({ [POST]: answer(429) }).hop)).toBe("unknown");
    expect(await askPost(POST, internet({ [POST]: "throw" }).hop)).toBe("unknown");
  });

  it("follows a redirect by hand and re-validates the next address", async () => {
    const next = "https://www.instagram.com/p/Cnew/";
    const moved = internet({ [POST]: answer(301, next), [next]: answer(410) });
    expect(await askPost(POST, moved.hop)).toBe("gone");
    expect(moved.asked).toHaveLength(2);
    // A redirect to a private or non-https address is never followed: unknown, nothing flagged.
    for (const to of ["http://10.0.0.5/x", "https://192.168.1.4/x", "https://localhost/x"]) {
      const net = internet({ [POST]: answer(302, to) });
      expect(await askPost(POST, net.hop), to).toBe("unknown");
      expect(net.asked, to).toEqual([POST]);
    }
    // A redirect loop stops.
    const loop = internet({ [POST]: answer(302, POST) });
    expect(await askPost(POST, loop.hop)).toBe("unknown");
    expect(loop.asked.length).toBeLessThanOrEqual(5);
  });

  it("a link the guard refuses is never asked", async () => {
    const net = internet({});
    expect(await askPost("https://10.0.0.1/x", net.hop)).toBe("unknown");
    expect(await askPost("http://www.instagram.com/p/x/", net.hop)).toBe("unknown");
    expect(net.asked).toEqual([]);
  });
});

describe("the daily check, per academy", () => {
  let A: OpsWorld & { host: string };
  let B: OpsWorld & { host: string };

  async function world(tag: string) {
    const w = await opsWorld(tag);
    const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
    return { ...w, host: `${academy!.slug}.sites.academorix.test` };
  }

  const save = async (w: OpsWorld, d: SiteDocumentV2) => {
    const v = await marketing.siteEditorV2({ authData: w.owner });
    return marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: d },
      { authData: w.owner },
    );
  };

  beforeAll(async () => {
    A = await world("spcka");
    B = await world("spckb");
  });

  it("flags only what the service said is gone, and the editor and the live site say so", async () => {
    const d = doc([{ url: POST }, { url: OTHER }]);
    const saved = await save(A, d);
    await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: A.owner });
    expect((await marketing.siteEditorV2({ authData: A.owner })).gonePosts).toBeUndefined();

    const net = internet({ [POST]: answer(404), [OTHER]: answer(200) });
    expect(await checkSitePosts(A.tenantId, net.hop)).toBe(1);
    expect([...(await gonePostsOf(A.tenantId, d))]).toEqual([POST]);
    expect((await marketing.siteEditorV2({ authData: A.owner })).gonePosts).toEqual([POST]);
    const live = (await publicSite(A.host, true))!.site as PublicSiteDocument;
    const cards = live.pages[0]!.sections as PublicSocialSection[];
    expect(cards.find((c) => c.url === POST)?.gone).toBe(true);
    expect(cards.find((c) => c.url === OTHER)).not.toHaveProperty("gone");

    // The same answer again changes nothing.
    expect(await checkSitePosts(A.tenantId, net.hop)).toBe(0);
  });

  it("a doubt never flags a post, and a post that answers again is back at once", async () => {
    const d = doc([{ url: POST }, { url: OTHER }]);
    const doubt = internet({ [POST]: answer(503), [OTHER]: "throw" });
    expect(await checkSitePosts(A.tenantId, doubt.hop)).toBe(0);
    // Still gone: a server error does not bring it back or flag the other.
    expect([...(await gonePostsOf(A.tenantId, d))]).toEqual([POST]);
    const back = internet({ [POST]: answer(200), [OTHER]: answer(200) });
    expect(await checkSitePosts(A.tenantId, back.hop)).toBe(1);
    expect((await gonePostsOf(A.tenantId, d)).size).toBe(0);
    expect((await marketing.siteEditorV2({ authData: A.owner })).gonePosts).toBeUndefined();
  });

  it("an academy with no social section is not asked about anything", async () => {
    const net = internet({});
    expect(await checkSitePosts(B.tenantId, net.hop)).toBe(0);
    expect(net.asked).toEqual([]);
  });

  it("one academy's flags never show on another's draft (RLS), and a run is capped", async () => {
    await checkSitePosts(A.tenantId, internet({ [POST]: answer(404), [OTHER]: answer(404) }).hop);
    expect((await gonePostsOf(A.tenantId, doc([{ url: POST }]))).size).toBe(1);
    expect((await gonePostsOf(B.tenantId, doc([{ url: POST }]))).size).toBe(0);
    expect(POSTS_PER_RUN).toBe(40);
  });
});
