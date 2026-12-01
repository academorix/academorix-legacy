import type {
  PublicDownloadSection,
  PublicSiteDocument,
  PublicVideoSection,
  SiteDocumentV2,
  SiteSectionV2,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { files, iam, marketing, scheduling, settings, tenancy } from "~encore/clients";

import type { HopAnswer } from "#lib/guarded-fetch";
import { idem } from "#lib/testing";
import { opsWorld, type OpsWorld } from "../../../../../../operations/scheduling/src/__tests__/test-world";
import { getOrm } from "../../../database/orm";
import { publicSite } from "../actions/site.action";
import { brandedAppOf } from "../actions/site-app.action";
import { SHOW_ME_KEY } from "../services/site-coaches.service";
import {
  serveSiteDownload,
  shownDownloadKeys,
  sweepSiteDownloads,
} from "../actions/site-downloads.action";
import {
  fetchLinkPicture,
  fromOembed,
  linkNet,
  oembedUrl,
  ogImage,
  pictureMime,
} from "../actions/site-links.action";
import { branchKeysOf, liveData, publicKey } from "../actions/site-v2.action";
import { declareStaff, publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * The wave 3f backend (canvas EditorEmbedBlocks, EditorApp, SiteTrialInstant): website PDFs
 * (registered, served only from a visible download section, purged when unused), the picture of
 * a video or post copied by the server under its guard (never hotlinked, reused for the same
 * link), the public view now carrying pictures, files and the promoted app, the editor's branch
 * keys and branded app, and a trial's coach on the live data only with their own yes.
 * platform/files is stubbed (its own tests cover the purposes); the network is a fake hop.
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
  slug: string;
}

async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  await declareStaff(w.tenantId);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  return { ...w, slug: academy!.slug, host: `${academy!.slug}.sites.academorix.test` };
}

/** files: every registered file is clean; removals and stored copies are recorded. */
const removed: string[] = [];
const stored: { purpose: string; mime: string; bytes: number }[] = [];
function fileStore(): void {
  vi.spyOn(files, "attachFiles").mockResolvedValue({ files: [] } as never);
  vi.spyOn(files, "fileInfo").mockImplementation((async (req: { fileIds: string[] }) => ({
    files: req.fileIds
      .filter((id) => !removed.includes(id))
      .map((id) => ({ id, status: "clean", purpose: "site_download", sizeBytes: 182_000 })),
  })) as never);
  vi.spyOn(files, "siteImageFiles").mockImplementation((async (req: { fileIds: string[] }) => ({
    files: req.fileIds.map((fileId) => ({
      fileId,
      status: "clean",
      variants: ["480", "960", "1600"],
      width: 1280,
      height: 720,
    })),
  })) as never);
  vi.spyOn(files, "ownedFileUrl").mockImplementation((async (req: { fileId: string }) => {
    if (removed.includes(req.fileId)) throw Object.assign(new Error("gone"), { code: "not_found" });
    return { url: `https://bucket.test/${req.fileId}?sig=x`, expiresAt: new Date().toISOString() };
  }) as never);
  vi.spyOn(files, "removeOwnedFiles").mockImplementation((async (req: { fileIds?: string[] }) => {
    removed.push(...(req.fileIds ?? []));
    return { removed: req.fileIds?.length ?? 0 };
  }) as never);
  vi.spyOn(files, "storeGenerated").mockImplementation((async (req: {
    purpose: string;
    mime: string;
    base64: string;
  }) => {
    stored.push({
      purpose: req.purpose,
      mime: req.mime,
      bytes: Buffer.from(req.base64, "base64").length,
    });
    return { file: { id: newPublicId("file") } };
  }) as never);
}

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

/** The internet, as far as these tests go: oEmbed answers and pictures; every GET is counted. */
const asked: string[] = [];
const internet = new Map<string, HopAnswer>();
const answer = (body: string | Buffer, contentType: string): HopAnswer => ({
  status: 200,
  location: null,
  contentType,
  body: Buffer.isBuffer(body) ? body : Buffer.from(body),
});

beforeEach(() => {
  fileStore();
  asked.length = 0;
  linkNet.hop = async (url) => {
    asked.push(url);
    return (
      internet.get(url) ?? { status: 404, location: null, contentType: "", body: Buffer.alloc(0) }
    );
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  linkNet.hop = undefined;
});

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

async function publish(w: World, d: SiteDocumentV2) {
  const v = await marketing.siteEditorV2({ authData: w.owner });
  const saved = await marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: d },
    { authData: w.owner },
  );
  return publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: w.owner });
}

const save = async (w: World, d: SiteDocumentV2) => {
  const v = await marketing.siteEditorV2({ authData: w.owner });
  return marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: d },
    { authData: w.owner },
  );
};

const registerPdf = (w: World, name = "winter-camp-timetable.pdf") =>
  marketing.registerSiteDownload(
    { idempotencyKey: idem(), fileId: newPublicId("file"), name },
    { authData: w.owner },
  );

let A: World;
let B: World;
beforeAll(async () => {
  A = await world("sblka");
  B = await world("sblkb");
});

describe("website downloads", () => {
  it("an editor registers a PDF; the name is checked; the list shows it ready", async () => {
    const dl = await registerPdf(A);
    expect(dl).toMatchObject({ name: "winter-camp-timetable.pdf", bytes: 182_000, state: "ready" });
    expect(dl.key).toMatch(/^dl_[A-Za-z0-9_-]{16}$/);
    expect(await code(registerPdf(A, "timetable.exe"))).toBe("invalid_argument");
    expect(await code(registerPdf(A, "../x.pdf"))).toBe("invalid_argument");
    const { downloads } = await marketing.listSiteDownloads({ authData: A.owner });
    expect(downloads.map((d) => d.key)).toContain(dl.key);
    // Isolation: B lists none of A's.
    const other = await marketing.listSiteDownloads({ authData: B.owner });
    expect(other.downloads.map((d) => d.key)).not.toContain(dl.key);
  });

  it("the list says when a PDF was added, and when and by whom it was taken off the website", async () => {
    const dl = await registerPdf(A, "price-list.pdf");
    expect(dl.addedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(dl).toMatchObject({ removedAt: null, removedByName: null });
    const section = (label?: Record<string, string>): SiteSectionV2 => ({
      id: "pl",
      kind: "download",
      title: { en: "Price list" },
      ...(label ? { label } : {}),
      file: { key: dl.key, name: "price-list.pdf" },
    });
    // A file only registered is never "removed".
    const row = async () =>
      (await marketing.listSiteDownloads({ authData: A.owner })).downloads.find(
        (d) => d.key === dl.key,
      )!;
    await save(A, doc([{ id: "intro", kind: "text", body: { en: "Hello" } }]));
    expect((await row()).removedAt).toBeNull();
    // Named in a draft, then dropped by the next save: removed, with the day it happened.
    await save(A, doc([section({ en: "Download the price list" })]));
    expect((await row()).removedAt).toBeNull();
    await save(A, doc([{ id: "intro", kind: "text", body: { en: "Hello" } }]));
    const gone = await row();
    expect(gone.removedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(gone.removed).toBe(false);
    // Named again: back in use.
    await save(A, doc([section()]));
    expect((await row()).removedAt).toBeNull();
    // Another academy's list never shows it.
    expect(
      (await marketing.listSiteDownloads({ authData: B.owner })).downloads.map((d) => d.key),
    ).not.toContain(dl.key);
  });

  it("another academy's file never serves on this site, whatever its draft names", async () => {
    const theirs = await registerPdf(A);
    await publish(
      B,
      doc([
        {
          id: "pdf",
          kind: "download",
          title: { en: "Timetable" },
          file: { key: theirs.key, name: "timetable.pdf" },
        },
      ]),
    );
    expect((await serveSiteDownload({ host: B.host, key: theirs.key })).status).toBe("not_found");
    const site = (await publicSite(B.host, true))!.site as PublicSiteDocument;
    expect((site.pages[0]!.sections[0] as PublicDownloadSection).file).toBeNull();
  });

  it("served only from a visible download section of the live site; not_found otherwise", async () => {
    const shown = await registerPdf(A);
    const hidden = await registerPdf(A, "hidden.pdf");
    await publish(
      A,
      doc([
        {
          id: "pdf",
          kind: "download",
          title: { en: "Winter camp timetable" },
          file: { key: shown.key, name: "winter-camp-timetable.pdf" },
        },
        {
          id: "secret",
          kind: "download",
          hidden: true,
          title: { en: "Hidden" },
          file: { key: hidden.key, name: "hidden.pdf" },
        },
      ]),
    );
    const r = await serveSiteDownload({ host: A.host, key: shown.key });
    expect(r).toMatchObject({ status: "redirect", name: "winter-camp-timetable.pdf" });
    for (const q of [
      { host: A.host, key: hidden.key },
      { host: A.host, key: "dl_doesnotexist0000" },
      { host: B.host, key: shown.key },
      { host: "nobody.sites.academorix.test", key: shown.key },
      { host: A.host, key: "img_notadownload000" },
    ])
      expect((await serveSiteDownload(q)).status, JSON.stringify(q)).toBe("not_found");
    // The public document carries the file with its size; a visitor sees nothing of the hidden one.
    const site = (await publicSite(A.host, true))!.site as PublicSiteDocument;
    const s = site.pages[0]!.sections as PublicDownloadSection[];
    expect(s).toHaveLength(1);
    expect(s[0]!.file).toEqual({
      key: shown.key,
      name: "winter-camp-timetable.pdf",
      bytes: 182_000,
    });
    expect(JSON.stringify(site)).not.toContain(hidden.key);
  });

  it("follows the site's visibility: a closed site's file is the same miss; unlocked opens it", async () => {
    const shown = await registerPdf(A, "visibility-check.pdf");
    await publish(
      A,
      doc([
        {
          id: "pdf",
          kind: "download",
          title: { en: "Timetable" },
          file: { key: shown.key, name: "visibility-check.pdf" },
        },
      ]),
    );
    const set = (
      input: Omit<Parameters<typeof marketing.saveSiteVisibility>[0], "idempotencyKey">,
    ) => marketing.saveSiteVisibility({ idempotencyKey: idem(), ...input }, { authData: A.owner });
    expect((await serveSiteDownload({ host: A.host, key: shown.key })).status).toBe("redirect");
    try {
      await set({ mode: "coming_soon" });
      expect((await serveSiteDownload({ host: A.host, key: shown.key })).status).toBe("not_found");
      await set({ mode: "password", password: "Download-preview-2026" });
      expect((await serveSiteDownload({ host: A.host, key: shown.key })).status).toBe("not_found");
      const r = await marketing.siteAccess({ host: A.host, password: "Download-preview-2026" });
      expect(
        (await serveSiteDownload({ host: A.host, key: shown.key, access: r.token })).status,
      ).toBe("redirect");
    } finally {
      await set({ mode: "live" });
    }
  });

  it("the button's words reach the public section; none leaves it out", async () => {
    const a = await registerPdf(A, "words-a.pdf");
    const b = await registerPdf(A, "words-b.pdf");
    await publish(
      A,
      doc([
        {
          id: "w1",
          kind: "download",
          title: { en: "One" },
          label: { en: "Download the timetable", ar: "حمّلوا الجدول" },
          file: { key: a.key, name: "words-a.pdf" },
        },
        {
          id: "w2",
          kind: "download",
          title: { en: "Two" },
          file: { key: b.key, name: "words-b.pdf" },
        },
      ]),
    );
    const site = (await publicSite(A.host, true))!.site as PublicSiteDocument;
    const s = site.pages[0]!.sections as PublicDownloadSection[];
    expect(s[0]!.label).toEqual({ en: "Download the timetable", ar: "حمّلوا الجدول" });
    expect("label" in s[1]!).toBe(false);
    // Over the limit is refused at save.
    expect(
      await code(
        save(
          A,
          doc([
            {
              id: "w3",
              kind: "download",
              title: { en: "Three" },
              label: { en: "x".repeat(41) },
              file: { key: a.key, name: "words-a.pdf" },
            },
          ]),
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("the shown keys follow the safety re-check (pure)", () => {
    const keys = shownDownloadKeys(
      doc([
        {
          id: "a1",
          kind: "download",
          title: { en: "A" },
          file: { key: "dl_aaaaaaaaaaaa", name: "a.pdf" },
        },
        { id: "b1", kind: "download", title: { en: "B" }, file: { key: "bad", name: "b.pdf" } },
      ]),
    );
    expect([...keys.keys()]).toEqual(["dl_aaaaaaaaaaaa"]);
  });

  it("a PDF no document uses is deleted 30 days later", async () => {
    const lonely = await registerPdf(B, "old.pdf");
    const now = new Date();
    expect(await sweepSiteDownloads(B.tenantId, now)).toBe(0);
    const later = new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000);
    expect(await sweepSiteDownloads(B.tenantId, later)).toBeGreaterThanOrEqual(1);
    const { downloads } = await marketing.listSiteDownloads({ authData: B.owner });
    expect(downloads.find((d) => d.key === lonely.key)).toMatchObject({ removed: true });
  });
});

describe("the picture of a video or post (pure)", () => {
  it("reads oEmbed, og:image and the picture's own bytes", () => {
    expect(oembedUrl("https://youtu.be/dQw4w9WgXcQ")).toBe(
      "https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ",
    );
    expect(oembedUrl("https://vimeo.com/123456789")).toContain("https://vimeo.com/api/oembed.json");
    expect(oembedUrl("https://videos.example/1")).toBeNull();
    expect(
      fromOembed('{"title":"Winter camp","thumbnail_url":"https://i.ytimg.com/vi/x/hq.jpg"}'),
    ).toEqual({ picture: "https://i.ytimg.com/vi/x/hq.jpg", title: "Winter camp" });
    expect(fromOembed('{"thumbnail_url":"http://10.0.0.1/x.jpg"}').picture).toBeNull();
    expect(fromOembed("not json")).toEqual({ picture: null, title: null });
    expect(
      ogImage(
        '<head><meta content="https://scontent.cdninstagram.com/p.jpg?a=1&amp;b=2" property="og:image"></head>',
        "https://www.instagram.com/p/abc/",
      ),
    ).toBe("https://scontent.cdninstagram.com/p.jpg?a=1&b=2");
    expect(
      ogImage('<meta property="og:image" content="https://127.0.0.1/x.jpg">', "https://x.com/"),
    ).toBeNull();
    expect(pictureMime(JPEG)).toBe("image/jpeg");
    expect(pictureMime(Buffer.from("<svg></svg>"))).toBeNull();
  });

  it("fetches through the guard only: embed code and private addresses never leave", async () => {
    expect(await fetchLinkPicture("video", "<iframe src=x>")).toEqual({
      ok: false,
      reason: "bad_link",
    });
    internet.set(
      oembedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")!,
      answer('{"thumbnail_url":"https://192.168.1.10/hq.jpg"}', "application/json"),
    );
    // A private picture address is dropped; YouTube's own still is the fallback.
    internet.set("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg", answer(JPEG, "image/jpeg"));
    const r = await fetchLinkPicture("video", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(r).toMatchObject({ ok: true, mime: "image/jpeg", service: "youtube" });
    expect(asked.some((u) => u.includes("192.168"))).toBe(false);
  });
});

describe("copying a link's picture", () => {
  it("copies once into the site's pictures under the editor's declaration, reused after", async () => {
    const link = "https://vimeo.com/123456789";
    internet.set(
      oembedUrl(link)!,
      answer(
        '{"title":"Winter camp 2025 in two minutes","thumbnail_url":"https://i.vimeocdn.com/1.jpg"}',
        "application/json",
      ),
    );
    internet.set("https://i.vimeocdn.com/1.jpg", answer(JPEG, "image/jpeg"));
    const first = await marketing.copyLinkPicture(
      { idempotencyKey: idem(), kind: "video", url: link, people: "none" },
      { authData: A.owner },
    );
    expect(first).toMatchObject({ service: "vimeo", title: "Winter camp 2025 in two minutes" });
    expect(first.image).toMatchObject({ people: "none", state: "ready" });
    expect(stored).toContainEqual({
      purpose: "site_image",
      mime: "image/jpeg",
      bytes: JPEG.length,
    });
    const gets = asked.length;
    const again = await marketing.copyLinkPicture(
      { idempotencyKey: idem(), kind: "video", url: link, people: "staff" },
      { authData: A.owner },
    );
    expect(again.image.key).toBe(first.image.key);
    expect(again.image.people).toBe("staff");
    expect(asked.length).toBe(gets);
    // B pasting the same link gets its own copy: nothing of A's is reused.
    const theirs = await marketing.copyLinkPicture(
      { idempotencyKey: idem(), kind: "video", url: link, people: "none" },
      { authData: B.owner },
    );
    expect(theirs.image.key).not.toBe(first.image.key);
  });

  it("refuses embed code and a link without a picture", async () => {
    expect(
      await code(
        marketing.copyLinkPicture(
          { idempotencyKey: idem(), kind: "video", url: "<iframe></iframe>", people: "none" },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        marketing.copyLinkPicture(
          {
            idempotencyKey: idem(),
            kind: "social",
            url: "https://www.instagram.com/p/Nopicture1/",
            people: "none",
          },
          { authData: A.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("the copied picture shows on the live site with its block", async () => {
    const link = "https://www.youtube.com/watch?v=aaaaaaaaaaa";
    internet.set("https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg", answer(JPEG, "image/jpeg"));
    const { image } = await marketing.copyLinkPicture(
      { idempotencyKey: idem(), kind: "video", url: link, people: "none" },
      { authData: B.owner },
    );
    await publish(
      B,
      doc([
        {
          id: "film",
          kind: "video",
          title: { en: "Our week" },
          url: link,
          image: { key: image.key, alt: { en: "Relay race on the pitch" }, people: "none" },
        },
      ]),
    );
    const site = (await publicSite(B.host, true))!.site as PublicSiteDocument;
    const v = site.pages[0]!.sections[0] as PublicVideoSection;
    expect(v).toMatchObject({ kind: "video", service: "youtube", url: link });
    expect(v.image).toMatchObject({ key: image.key, width: 1280, height: 720 });
  });
});

describe("the app the site promotes", () => {
  it("no add-on: the Academorix app with the academy chosen; the editor says none", async () => {
    await publish(A, doc([{ id: "getapp", kind: "app", title: { en: "Get the app" } }]));
    const site = (await publicSite(A.host, true))!.site as PublicSiteDocument;
    expect(site.app).toMatchObject({ which: "academorix", name: "Academorix", academy: A.slug });
    const v = await marketing.siteEditorV2({ authData: A.owner });
    expect(v.brandedApp.status).toBe("none");
  });

  it("a running add-on and a live listing: the academy's own app; in review keeps Academorix", async () => {
    await tenancy.startAddOn({
      tenantId: B.tenantId,
      addOn: "branded_app",
      source: "operator",
      by: newPublicId("user"),
    });
    expect((await brandedAppOf(B.tenantId)).status).toBe("in_review");
    await marketing.setSiteBrandedApp({
      tenantId: B.tenantId,
      status: "live",
      name: "Falcons",
      appStoreId: "6740112358",
      playPackage: "com.falcons.family",
    });
    await publish(B, doc([{ id: "getapp", kind: "app", title: { en: "Get the app" } }]));
    const site = (await publicSite(B.host, true))!.site as PublicSiteDocument;
    expect(site.app).toMatchObject({
      which: "own",
      name: "Falcons",
      appStoreId: "6740112358",
      playPackage: "com.falcons.family",
      academy: null,
    });
    const v = await marketing.siteEditorV2({ authData: B.owner });
    expect(v.brandedApp).toMatchObject({ status: "live", name: "Falcons" });
    expect(v.brandedApp.since).not.toBeNull();
    // A live listing without both ids is refused.
    expect(
      await code(
        marketing.setSiteBrandedApp({ tenantId: B.tenantId, status: "live", name: "Falcons" }),
      ),
    ).toBe("invalid_argument");
  });
});

describe("the app section's switches and the add-on that ended", () => {
  const app = (extra: Partial<SiteSectionV2> = {}): SiteSectionV2 =>
    ({ id: "getapp", kind: "app", title: { en: "Get the app" }, ...extra }) as SiteSectionV2;

  it("a badge or the QR code must stay on; the switches reach the public section", async () => {
    expect(
      await code(save(A, doc([app({ appStore: false, googlePlay: false, qr: false } as never)]))),
    ).toBe("ok");
    const v = await marketing.siteEditorV2({ authData: A.owner });
    expect(
      await code(
        marketing.publishSiteV2(
          { idempotencyKey: idem(), version: v.version },
          { authData: A.owner },
        ),
      ),
    ).toBe("failed_precondition");
    await publish(A, doc([app({ googlePlay: false, qr: false } as never)]));
    const site = (await publicSite(A.host, true))!.site as PublicSiteDocument;
    const shown = site.pages[0]!.sections[0]!;
    // As the academy set them: a switch it never touched is on by the site's own default.
    expect(shown).toMatchObject({ googlePlay: false, qr: false });
    expect(shown).not.toHaveProperty("appStore");
  });

  it("a title is required to publish an app section", async () => {
    await save(A, doc([{ id: "getapp", kind: "app" }]));
    const v = await marketing.siteEditorV2({ authData: A.owner });
    expect(
      await code(
        marketing.publishSiteV2(
          { idempotencyKey: idem(), version: v.version },
          { authData: A.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("an add-on that stopped after its app was live is ended: the site promotes Academorix, the editor says so", async () => {
    // B ran the add-on with a live listing (the test above); stop it.
    expect((await brandedAppOf(B.tenantId)).status).toBe("live");
    await tenancy.endAddOn({ tenantId: B.tenantId, addOn: "branded_app" });
    const ended = await brandedAppOf(B.tenantId);
    expect(ended).toMatchObject({ status: "ended", name: "Falcons", since: null });
    expect(ended.endedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const v = await marketing.siteEditorV2({ authData: B.owner });
    expect(v.brandedApp).toMatchObject({ status: "ended", name: "Falcons" });
    await publish(B, doc([app()]));
    const site = (await publicSite(B.host, true))!.site as PublicSiteDocument;
    expect(site.app).toMatchObject({ which: "academorix", name: "Academorix" });
    expect(JSON.stringify(site)).not.toContain("com.falcons.family");
  });

  it("an add-on that never reached a live app is simply not taken once it ends", async () => {
    const C = await world("sblkc");
    await tenancy.startAddOn({
      tenantId: C.tenantId,
      addOn: "branded_app",
      source: "operator",
      by: newPublicId("user"),
    });
    expect((await brandedAppOf(C.tenantId)).status).toBe("in_review");
    await tenancy.endAddOn({ tenantId: C.tenantId, addOn: "branded_app" });
    expect(await brandedAppOf(C.tenantId)).toMatchObject({ status: "none", endedAt: null });
  });
});

describe("the editor's branch keys", () => {
  it("the live site's branches with the keys their live items carry (pure)", () => {
    const d = doc([
      {
        id: "where",
        kind: "branches",
        items: [
          { ref: "scp_aaaaaaaa", label: { en: "Marina" } },
          { ref: "scp_bbbbbbbb", label: { en: "Downtown" } },
        ],
      },
      {
        id: "gone",
        kind: "branches",
        hidden: true,
        items: [{ ref: "scp_cccccccc", label: { en: "X" } }],
      },
    ]);
    expect(branchKeysOf(d, "salt")).toEqual([
      { ref: "scp_aaaaaaaa", key: publicKey("salt", "scp_aaaaaaaa"), label: { en: "Marina" } },
      { ref: "scp_bbbbbbbb", key: publicKey("salt", "scp_bbbbbbbb"), label: { en: "Downtown" } },
    ]);
    expect(branchKeysOf(d, null)).toEqual([]);
    expect(branchKeysOf(null, "salt")).toEqual([]);
  });
});

describe("a trial's coach on the live data", () => {
  const trialRef = "evt_aaaaaaaaaaaa";
  const coachRef = "stf_cccccccccccc";
  const trials = (): SiteDocumentV2 =>
    doc([
      { id: "try", kind: "trials", items: [{ ref: trialRef, label: { en: "Boys football" } }] },
    ]);

  function owners(showsMe: boolean): void {
    vi.spyOn(scheduling, "siteTrials").mockResolvedValue({
      trials: [
        {
          ref: trialRef,
          startsAt: "2026-11-23T12:30:00.000Z",
          endsAt: "2026-11-23T13:30:00.000Z",
          bookable: true,
        },
      ],
    } as never);
    vi.spyOn(scheduling, "siteTrialTeams").mockResolvedValue({
      trials: [{ ref: trialRef, teamRef: "tea_tttttttttttt", coachRef }],
    } as never);
    vi.spyOn(tenancy, "siteTeamPlaces").mockResolvedValue({ teams: [] } as never);
    vi.spyOn(tenancy, "siteStaff").mockResolvedValue({
      staff: [
        { ref: coachRef, userId: "usr_uuuuuuuuuuuu", firstName: "Omar", sports: ["football"] },
      ],
    } as never);
    vi.spyOn(tenancy, "siteStaffPhotos").mockResolvedValue({ staffIds: [coachRef] } as never);
    vi.spyOn(iam, "activeStaff").mockImplementation((async (req: { userIds: string[] }) => ({
      userIds: req.userIds,
    })) as never);
    vi.spyOn(settings, "effectiveInternal").mockResolvedValue({
      entries: [{ key: SHOW_ME_KEY, value: showsMe }],
    } as never);
  }

  it("the coach's first name and official photo, only with their own yes", async () => {
    owners(true);
    const yes = await liveData(A.tenantId, trials(), "salt", "Asia/Dubai");
    const item = yes.sections[0]!.items[0]!;
    expect(item.coach).toMatchObject({
      key: publicKey("salt", coachRef),
      label: { en: "Omar" },
      description: null,
      photo: { key: `stf_${publicKey("salt", coachRef)}` },
    });
    expect(JSON.stringify(yes)).not.toMatch(/stf_c{6}|usr_|tea_/);
    vi.restoreAllMocks();
    fileStore();
    owners(false);
    const no = await liveData(A.tenantId, trials(), "salt", "Asia/Dubai");
    expect(no.sections[0]!.items[0]!.coach).toBeNull();
  });

  it("a failing coach read leaves the coach out, never the trial", async () => {
    owners(true);
    vi.spyOn(tenancy, "siteStaff").mockRejectedValue(new Error("down"));
    const r = await liveData(A.tenantId, trials(), "salt", "Asia/Dubai");
    expect(r.sections[0]!.items).toHaveLength(1);
    expect(r.sections[0]!.items[0]!.coach).toBeNull();
  });
});

describe("an open day's place and a form's branch and programmes (boards EditorSectionOpenDay, EditorSectionForm)", () => {
  const place = (w: World) => ({ ref: w.branch.id, label: { en: "Downtown Sports Park" } });
  const sections = (w: World): SiteSectionV2[] => [
    {
      id: "open",
      kind: "openday",
      date: "2099-01-01",
      startTime: "10:00",
      endTime: "13:00",
      title: { en: "Come and try a session" },
      branch: place(w),
      cta: { label: { en: "Book a place" }, href: "/trial" },
    },
    {
      id: "form",
      kind: "form",
      variant: "trial",
      title: { en: "Book a trial" },
      intro: { en: "Tell us about your child." },
      doneText: { en: "We will be in touch." },
      branch: place(w),
      programmes: [{ ref: w.u10.id, label: { en: "Boys under 10" } }],
    },
  ];

  it("saves the records the caller may choose and refuses another academy's", async () => {
    const ok = await save(A, doc(sections(A)));
    expect(ok.version).toBeGreaterThan(0);
    expect(await code(save(A, doc(sections(B))))).toBe("permission_denied");
  });

  it("the live data carries the form's branch and programmes as per-site keys, never refs", async () => {
    vi.spyOn(tenancy, "siteBranches").mockResolvedValue({
      branches: [{ ref: A.branch.id, sports: ["football"], location: { lat: 25.1, lng: 55.2 } }],
    } as never);
    vi.spyOn(tenancy, "siteTeams").mockResolvedValue({
      teams: [{ ref: A.u10.id, minAge: 8, maxAge: 10, fee: null, availability: null }],
    } as never);
    vi.spyOn(tenancy, "siteTeamPlaces").mockResolvedValue({
      teams: [{ ref: A.u10.id, sports: ["football"], branchRef: A.branch.id }],
    } as never);
    const live = await liveData(A.tenantId, doc(sections(A)), "salt", "Asia/Dubai");
    expect(live.forms).toEqual([
      {
        sectionId: "form",
        branch: expect.objectContaining({
          key: publicKey("salt", A.branch.id),
          label: { en: "Downtown Sports Park" },
          sports: ["football"],
        }),
        programmes: [
          expect.objectContaining({
            key: publicKey("salt", A.u10.id),
            label: { en: "Boys under 10" },
            minAge: 8,
            maxAge: 10,
            branch: publicKey("salt", A.branch.id),
          }),
        ],
      },
    ]);
    expect(JSON.stringify(live)).not.toMatch(/scp_|tea_/);
    // A form that names nothing carries nothing (all branches, every programme the site shows).
    const bare = doc([{ id: "form", kind: "form", variant: "trial" }]);
    expect((await liveData(A.tenantId, bare, "salt", "Asia/Dubai")).forms).toBeUndefined();
  });
});

describe("isolation", () => {
  it("B's rows never answer in A's tenant (RLS)", async () => {
    await registerPdf(B, "b-only.pdf");
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ name: string }[]>(`SELECT name FROM site_downloads`),
    );
    expect(rows.map((r) => r.name)).not.toContain("b-only.pdf");
  });
});
