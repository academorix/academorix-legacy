import { randomUUID } from "node:crypto";

import {
  safePublicSiteView,
  type SiteDocumentV2,
  type SiteImage,
  type SiteSectionV2,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { files, iam, marketing, people, safety, settings, tenancy } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { getOrm } from "../../../database/orm";
import { coachPhotoKey, SHOW_ME_KEY } from "../services/site-coaches";
import {
  answersFrom,
  ATHLETE_LIST_CAP,
  consentsFor,
  onSiteConsentChanged,
  recheckAthlete,
  serveSiteImage,
  shareImageProblems,
  shownImageKeys,
  siteImageLookup,
  sweepSiteImages,
  unregisteredSiteImages,
} from "../actions/site-images";
import { declareStaff, publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * Website pictures (sites revamp, content contract §2): registration as an editor, the photo
 * rule (every tagged athlete needs people's photo answer AND a Consent Centre Photo yes AND a
 * Consent Centre Marketing yes; one without hides the picture), the public path's single `not_found` for every miss, a withdrawal
 * deleting the picture at once, the 30-day purge of unused pictures, and tenant isolation.
 * platform/files is stubbed here (its own tests cover the purpose); people and safety are
 * stubbed with the answers each case needs.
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

/** What people and safety answer: athletes listed with photo consent, and Consent Centre answers. */
const answers = {
  listed: new Map<string, { photoConsent: boolean; status: string }>(),
  /** The Consent Centre's Photo answers. */
  centre: new Map<string, boolean>(),
  /** The Consent Centre's Marketing answers (the public website needs this one too). */
  marketing: new Map<string, boolean>(),
};

function owners(): void {
  vi.spyOn(people, "athleteFacts").mockImplementation((async () => ({
    athletes: [...answers.listed].map(([athleteId, f]) => ({ athleteId, ...f })),
  })) as never);
  vi.spyOn(safety, "mediaConsents").mockImplementation((async () => ({
    decisions: [
      ...[...answers.centre].map(([athleteId, granted]) => ({ athleteId, kind: "photo", granted })),
      ...[...answers.marketing].map(([athleteId, granted]) => ({
        athleteId,
        kind: "marketing",
        granted,
      })),
    ].map((d) => ({ ...d, at: new Date().toISOString() })),
  })) as never);
}

/** files: every registered picture is clean with its widths; removals are recorded. */
const removed: string[] = [];
function fileStore(): void {
  vi.spyOn(files, "attachFiles").mockResolvedValue({ files: [] } as never);
  vi.spyOn(files, "siteImageFiles").mockImplementation((async (req: { fileIds: string[] }) => ({
    files: req.fileIds
      .filter((id) => !removed.includes(id))
      .map((fileId) => ({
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
  }) => {
    if (removed.includes(req.fileId)) throw Object.assign(new Error("gone"), { code: "not_found" });
    return {
      url: `https://bucket.test/${req.fileId}/v/${req.variant}?sig=x`,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    };
  }) as never);
  vi.spyOn(files, "removeOwnedFiles").mockImplementation((async (req: { fileIds?: string[] }) => {
    removed.push(...(req.fileIds ?? []));
    return { removed: req.fileIds?.length ?? 0 };
  }) as never);
}

beforeEach(() => {
  owners();
  fileStore();
});
afterEach(() => vi.restoreAllMocks());

async function register(w: World, who: SiteImage["people"], athletes: string[] = []) {
  const fileId = newPublicId("file");
  const img = await marketing.registerSiteImage(
    { idempotencyKey: idem(), fileId, people: who, ...(athletes.length ? { athletes } : {}) },
    { authData: w.owner },
  );
  return { ...img, fileId };
}

const picture = (key: string, who: SiteImage["people"], athletes?: string[]): SiteImage => ({
  key,
  alt: { en: "Players warming up on the pitch at sunset" },
  people: who,
  ...(athletes ? { athletes } : {}),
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
  await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: w.owner });
}

let A: World;
let B: World;
beforeAll(async () => {
  A = await world("simga");
  B = await world("simgb");
});

describe("the photo rule (pure)", () => {
  it("needs people's answer AND explicit Consent Centre Photo and Marketing yeses; a no or no decision hides", () => {
    const [yes, noCentre, undecided, archived, unknown, noMarketing, noMarketingYet] = [
      "a",
      "b",
      "c",
      "d",
      "e",
      "f",
      "g",
    ].map((s) => `ath_${s.repeat(12)}`) as [string, string, string, string, string, string, string];
    const r = answersFrom(
      [yes, noCentre, undecided, archived, unknown, noMarketing, noMarketingYet],
      [
        { athleteId: yes, photoConsent: true, status: "active" },
        { athleteId: noCentre, photoConsent: true, status: "active" },
        { athleteId: undecided, photoConsent: true, status: "active" },
        { athleteId: archived, photoConsent: true, status: "archived" },
        { athleteId: noMarketing, photoConsent: true, status: "active" },
        { athleteId: noMarketingYet, photoConsent: true, status: "active" },
      ],
      [
        { athleteId: yes, kind: "photo", granted: true, at: "2026-11-01T00:00:00Z" },
        { athleteId: yes, kind: "marketing", granted: true, at: "2026-11-01T00:00:00Z" },
        { athleteId: noCentre, kind: "photo", granted: true, at: "2026-11-01T00:00:00Z" },
        { athleteId: noCentre, kind: "photo", granted: false, at: "2026-11-02T00:00:00Z" },
        { athleteId: noCentre, kind: "marketing", granted: true, at: "2026-11-01T00:00:00Z" },
        { athleteId: undecided, kind: "video", granted: true, at: "2026-11-01T00:00:00Z" },
        { athleteId: archived, kind: "photo", granted: true, at: "2026-11-01T00:00:00Z" },
        { athleteId: archived, kind: "marketing", granted: true, at: "2026-11-01T00:00:00Z" },
        // Photo yes alone is not enough for the public website: an explicit Marketing no hides
        // (and counts as an explicit no), a missing Marketing decision only hides.
        { athleteId: noMarketing, kind: "photo", granted: true, at: "2026-11-01T00:00:00Z" },
        { athleteId: noMarketing, kind: "marketing", granted: true, at: "2026-11-01T00:00:00Z" },
        { athleteId: noMarketing, kind: "marketing", granted: false, at: "2026-11-02T00:00:00Z" },
        { athleteId: noMarketingYet, kind: "photo", granted: true, at: "2026-11-01T00:00:00Z" },
      ],
    );
    expect(r.get(yes)).toMatchObject({ allowed: true, centreNo: false });
    expect(r.get(noCentre)).toMatchObject({ allowed: false, centreNo: true });
    expect(r.get(undecided)).toMatchObject({ allowed: false, centreNo: false });
    expect(r.get(archived)).toMatchObject({ allowed: false, archived: true });
    expect(r.get(unknown)).toMatchObject({ allowed: false, unknown: true });
    expect(r.get(noMarketing)).toMatchObject({ allowed: false, centreNo: true });
    expect(r.get(noMarketingYet)).toMatchObject({ allowed: false, centreNo: false });
  });
});

describe("the share image publish check (pure)", () => {
  const K = (n: number) => `img_${String(n).padStart(10, "0")}`;
  const shareDoc = (site: string | null, page?: string): SiteDocumentV2 =>
    ({
      schema: 2,
      pages: [
        { id: "home", path: "/", title: { en: "Home" }, sections: [], seo: { ogImageKey: page } },
      ],
      seo: { ogImageKey: site },
    }) as unknown as SiteDocumentV2;
  const known = new Map<string, { people: "none" | "staff" | "athletes"; removed: boolean }>([
    [K(1), { people: "none", removed: false }],
    [K(2), { people: "staff", removed: false }],
    [K(3), { people: "athletes", removed: false }],
    [K(4), { people: "none", removed: true }],
  ]);

  it("lets a registered picture of nobody through, and nothing set through too", () => {
    expect(shareImageProblems(shareDoc(K(1), K(1)), known)).toEqual([]);
    expect(shareImageProblems(shareDoc(null), known)).toEqual([]);
  });

  it("refuses staff or children in it, with a plain reason naming where", () => {
    expect(shareImageProblems(shareDoc(K(2)), known)).toEqual([
      "seo.ogImageKey: the share picture must show nobody (no staff, no children)",
    ]);
    expect(shareImageProblems(shareDoc(null, K(3)), known)).toEqual([
      "pages[0].seo.ogImageKey: the share picture must show nobody (no staff, no children)",
    ]);
  });

  it("refuses a picture this site never had or that was removed", () => {
    expect(shareImageProblems(shareDoc(K(9)), known)[0]).toContain("not one of this website's");
    expect(shareImageProblems(shareDoc(K(4)), known)[0]).toContain("not one of this website's");
  });

  it("a document that declares the same picture as people widens it, never narrows it", () => {
    const d = shareDoc(K(1));
    (d as unknown as { pages: { sections: unknown[] }[] }).pages[0]!.sections = [
      { kind: "text", image: { key: K(1), alt: {}, people: "staff" } },
    ];
    expect(shareImageProblems(d, known)).toHaveLength(1);
  });
});

describe("registering pictures", () => {
  it("an editor registers a picture; who is in it is checked against the roster", async () => {
    const [kid] = A.u10.athletes as [string];
    answers.listed.set(kid, { photoConsent: true, status: "active" });
    const img = await register(A, "athletes", [kid]);
    expect(img.key).toMatch(/^img_[A-Za-z0-9_-]{16}$/);
    expect(img).toMatchObject({ people: "athletes", athletes: [kid], state: "ready", width: 1600 });
    // "Checked at save": no Consent Centre yes for this child yet, so 0 of 1 may be shown.
    expect(img.consent).toEqual({ shown: 0, tagged: 1 });
    // Untagged children, a stranger's child, a tag on a staff picture: refused.
    for (const bad of [
      { people: "athletes" as const, athletes: [] },
      { people: "athletes" as const, athletes: [newPublicId("athlete")] },
      { people: "staff" as const, athletes: [kid] },
    ])
      expect(
        await code(
          marketing.registerSiteImage(
            { idempotencyKey: idem(), fileId: newPublicId("file"), ...bad },
            { authData: A.owner },
          ),
        ),
      ).toBe("invalid_argument");
    // A coach without site.content.edit can't.
    expect(
      await code(
        marketing.registerSiteImage(
          { idempotencyKey: idem(), fileId: newPublicId("file"), people: "none" },
          { authData: A.coach },
        ),
      ),
    ).toBe("permission_denied");
    const list = await marketing.listSiteImages({ authData: A.owner });
    expect(list.images.map((i) => i.key)).toContain(img.key);
    expect(list.images.find((i) => i.key === img.key)!.consent).toEqual({ shown: 0, tagged: 1 });
    // A picture with no athletes has no consent line.
    expect((await register(A, "none")).consent).toBeNull();
  });

  it("isolation: B never sees, changes or links A's pictures; RLS fails closed", async () => {
    const img = await register(A, "none");
    expect(
      (await marketing.listSiteImages({ authData: B.owner })).images.map((i) => i.key),
    ).not.toContain(img.key);
    expect(
      await code(
        marketing.updateSiteImage(
          { idempotencyKey: idem(), key: img.key, people: "staff" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(marketing.siteImagePreviewUrl({ key: img.key, w: "480" }, { authData: B.owner })),
    ).toBe("not_found");
    const orm = await getOrm();
    for (const t of ["site_images", "site_image_consents"]) {
      const rows = await withGlobal(orm, (em) =>
        em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`),
      );
      expect(rows[0]!.n, t).toBe(0);
    }
    // A's key in B's document is not B's picture.
    expect(
      await unregisteredSiteImages(B.tenantId, doc([gallery([picture(img.key, "none")])])),
    ).toEqual([img.key]);
  });
});

const gallery = (items: SiteImage[], hidden = false): SiteSectionV2 =>
  ({
    id: hidden ? "gallery-hidden" : "gallery",
    kind: "gallery",
    items,
    ...(hidden ? { hidden } : {}),
  }) as SiteSectionV2;

describe("the public picture path", () => {
  let staffKey: string;
  let teamKey: string;
  let hiddenKey: string;
  let strayKey: string;
  let kids: [string, string];

  beforeAll(async () => {
    owners();
    fileStore();
    kids = [A.u12.athletes[0]!, A.u12.athletes[1]!];
    for (const k of kids) answers.listed.set(k, { photoConsent: true, status: "active" });
    // One of the two athletes has a Consent Centre yes, the other has no decision.
    answers.centre.set(kids[0], true);
    answers.marketing.set(kids[0], true);
    staffKey = (await register(A, "staff")).key;
    teamKey = (await register(A, "athletes", kids)).key;
    hiddenKey = (await register(A, "none")).key;
    strayKey = (await register(A, "none")).key;
    await publish(
      A,
      doc([
        {
          id: "hero",
          kind: "hero",
          title: { en: "Play more" },
          background: "photo",
          image: picture(staffKey, "staff"),
        } as SiteSectionV2,
        gallery([picture(staffKey, "staff"), picture(teamKey, "athletes", kids)]),
        gallery([picture(hiddenKey, "none")], true),
      ]),
    );
    vi.restoreAllMocks();
  });

  it("one athlete without consent hides the picture; everyone consenting shows it", async () => {
    const live = await marketing.resolveSite({ host: A.host, accept: "v2" });
    expect(JSON.stringify(live)).not.toMatch(/ath_/);
    // The lookup the live view uses: the staff picture passes, the team picture does not.
    const pub = (
      await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute<{ published: SiteDocumentV2 }[]>(
          `SELECT published FROM site_documents WHERE tenant_id = ?::uuid`,
          [fromPublicId("tenant", A.tenantId)],
        ),
      )
    )[0]!.published;
    const lookup = await siteImageLookup(A.tenantId, pub);
    const view = safePublicSiteView(pub, lookup)!.view;
    const g = view.pages[0]!.sections.find((s) => s.kind === "gallery") as unknown as {
      items: { key: string; width: number; height: number }[];
    };
    expect(g.items.map((i) => i.key)).toEqual([staffKey]);
    expect(g.items[0]).toMatchObject({ width: 1600, height: 1067 });
    expect(JSON.stringify(view)).not.toMatch(/ath_|athletes/);
    expect(await serveSiteImage({ host: A.host, key: teamKey, w: "960" })).toEqual({
      status: "not_found",
    });
    expect(await serveSiteImage({ host: A.host, key: staffKey, w: "960" })).toMatchObject({
      status: "redirect",
      url: expect.stringContaining("/v/960"),
    });
    // The second athlete's family says yes in the Consent Centre: the picture shows.
    answers.centre.set(kids[1], true);
    answers.marketing.set(kids[1], true);
    await recheckAthlete(A.tenantId, kids[1], "granted");
    expect(await serveSiteImage({ host: A.host, key: teamKey, w: "480" })).toMatchObject({
      status: "redirect",
    });
    expect((await consentsFor(A.tenantId, kids)).get(kids[1])).toBe(true);
  });

  it("follows the site's visibility: closed is the same miss; unlocked is private, never cached", async () => {
    const set = (
      input: Omit<Parameters<typeof marketing.saveSiteVisibility>[0], "idempotencyKey">,
    ) => marketing.saveSiteVisibility({ idempotencyKey: idem(), ...input }, { authData: A.owner });
    try {
      for (const mode of ["coming_soon", "maintenance"] as const) {
        await set(
          mode === "maintenance"
            ? { mode, maintenanceUntil: new Date(Date.now() + 3_600_000).toISOString() }
            : { mode },
        );
        expect(await serveSiteImage({ host: A.host, key: staffKey, w: "960" }), mode).toEqual({
          status: "not_found",
        });
      }
      await set({ mode: "password", password: "Picture-preview-2026" });
      expect(await serveSiteImage({ host: A.host, key: staffKey, w: "960" })).toEqual({
        status: "not_found",
      });
      expect(
        await serveSiteImage({ host: A.host, key: staffKey, w: "960", access: "1.forged" }),
      ).toEqual({ status: "not_found" });
      const r = await marketing.siteAccess({ host: A.host, password: "Picture-preview-2026" });
      expect(r.outcome).toBe("ok");
      // The visitor's own access value opens it, as a private answer (no shared cache keeps it).
      expect(
        await serveSiteImage({ host: A.host, key: staffKey, w: "960", access: r.token }),
      ).toMatchObject({ status: "redirect", audience: "private" });
      // The value opens this academy's site only.
      expect(
        await serveSiteImage({ host: B.host, key: staffKey, w: "960", access: r.token }),
      ).toEqual({ status: "not_found" });
    } finally {
      await set({ mode: "live" });
    }
    const live = await serveSiteImage({ host: A.host, key: staffKey, w: "960" });
    expect(live).toMatchObject({ status: "redirect" });
    expect(live).not.toHaveProperty("audience");
  });

  it("not_found for every miss", async () => {
    const misses = [
      { host: "nobody.sites.academorix.test", key: staffKey, w: "960" },
      { host: "", key: staffKey, w: "960" },
      { host: A.host, key: "img_short", w: "960" },
      { host: A.host, key: "../etc/passwd", w: "960" },
      { host: A.host, key: staffKey, w: "800" },
      { host: A.host, key: staffKey, w: "" },
      { host: A.host, key: staffKey, w: "0960" },
      // On a hidden section, on no page at all, another academy's site, a staff photo key, unknown.
      { host: A.host, key: hiddenKey, w: "960" },
      { host: A.host, key: strayKey, w: "960" },
      { host: B.host, key: staffKey, w: "960" },
      { host: A.host, key: "stf_abcdefghijkl", w: "960" },
      { host: A.host, key: "img_abcdefghijklmnop", w: "960" },
    ];
    for (const q of misses)
      expect(await serveSiteImage(q), JSON.stringify(q)).toEqual({ status: "not_found" });
  });

  it("never wider than the public document: a picture in a dropped section is not_found", async () => {
    const droppedKey = (await register(B, "none")).key;
    const keptKey = (await register(B, "none")).key;
    const about = {
      id: "about",
      kind: "text",
      body: { en: "About the academy" },
      image: picture(droppedKey, "none"),
    } as SiteSectionV2;
    await publish(B, doc([about, gallery([picture(keptKey, "none")])]));
    expect(await serveSiteImage({ host: B.host, key: droppedKey, w: "960" })).toMatchObject({
      status: "redirect",
    });
    // The stored copy no longer passes today's safety rules (F4): /sites/resolve drops the
    // section, and the picture path follows the same projection.
    const unsafe = doc([
      { ...about, body: "not text per language" } as unknown as SiteSectionV2,
      gallery([picture(keptKey, "none")]),
    ]);
    expect(safePublicSiteView(unsafe)!.dropped).toEqual(["section 0.0"]);
    await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.execute(`UPDATE site_documents SET published = ?::jsonb WHERE tenant_id = ?::uuid`, [
        JSON.stringify(unsafe),
        fromPublicId("tenant", B.tenantId),
      ]),
    );
    expect([...shownImageKeys(unsafe)]).toEqual([keptKey]);
    expect(await serveSiteImage({ host: B.host, key: droppedKey, w: "960" })).toEqual({
      status: "not_found",
    });
    expect(await serveSiteImage({ host: B.host, key: keptKey, w: "960" })).toMatchObject({
      status: "redirect",
    });
  });

  it("a withdrawal hides the picture at once and deletes it", async () => {
    // Allowed now (previous case), then the family says no in the Consent Centre.
    answers.centre.set(kids[0], false);
    const r = await onSiteConsentChanged({
      version: 1,
      dedupeKey: idem(),
      tenantId: A.tenantId,
      athleteId: kids[0],
      kind: "photo",
      granted: false,
      occurredAt: new Date().toISOString(),
    });
    expect(r.removed).toBe(1);
    expect(files.removeOwnedFiles).toHaveBeenCalled();
    expect(await serveSiteImage({ host: A.host, key: teamKey, w: "960" })).toEqual({
      status: "not_found",
    });
    const list = await marketing.listSiteImages({ authData: A.owner });
    expect(list.images.find((i) => i.key === teamKey)).toMatchObject({ removed: "withdrawn" });
    // Untouched: the staff picture.
    expect(await serveSiteImage({ host: A.host, key: staffKey, w: "1600" })).toMatchObject({
      status: "redirect",
    });
  });

  it("an athlete who never said yes is only hidden, never deleted", async () => {
    const [kid] = [A.u12.athletes[2]!];
    answers.listed.set(kid, { photoConsent: false, status: "active" });
    answers.centre.delete(kid);
    const img = await register(A, "athletes", [kid]);
    const r = await recheckAthlete(A.tenantId, kid, "withdrawn");
    expect(r.removed).toBe(0);
    const list = await marketing.listSiteImages({ authData: A.owner });
    expect(list.images.find((i) => i.key === img.key)).toMatchObject({ removed: null });
  });

  it("an athlete people does not list is hidden, never deleted, even one who was allowed (SI18)", async () => {
    const kid = A.u12.athletes[3]!;
    answers.listed.set(kid, { photoConsent: true, status: "active" });
    answers.centre.set(kid, true);
    answers.marketing.set(kid, true);
    const img = await register(A, "athletes", [kid]);
    // Allowed now; then the list people answers no longer holds them (it stops at its cap, or they went).
    await recheckAthlete(A.tenantId, kid, "granted");
    answers.listed.delete(kid);
    answers.centre.delete(kid);
    answers.marketing.delete(kid);
    expect((await recheckAthlete(A.tenantId, kid, "withdrawn")).removed).toBe(0);
    expect((await sweepSiteImages(A.tenantId)).withdrawn).toBe(0);
    const list = await marketing.listSiteImages({ authData: A.owner });
    expect(list.images.find((i) => i.key === img.key)).toMatchObject({ removed: null });
    // An explicit no in the Consent Centre does delete, and a failed delete is retried while it stands.
    answers.centre.set(kid, false);
    vi.spyOn(files, "removeOwnedFiles").mockRejectedValueOnce(new Error("bucket unavailable"));
    await expect(sweepSiteImages(A.tenantId)).rejects.toThrow();
    expect(
      (await marketing.listSiteImages({ authData: A.owner })).images.find((i) => i.key === img.key),
    ).toMatchObject({ removed: null });
    expect((await sweepSiteImages(A.tenantId)).withdrawn).toBe(1);
    expect(
      (await marketing.listSiteImages({ authData: A.owner })).images.find((i) => i.key === img.key),
    ).toMatchObject({ removed: "withdrawn" });
  });

  it("a pass over a list that is at its cap deletes nobody", async () => {
    const kid = A.u10.athletes[0]!;
    answers.listed.set(kid, { photoConsent: true, status: "archived" });
    answers.centre.set(kid, false);
    const img = await register(A, "athletes", [kid]);
    for (let i = 0; i < ATHLETE_LIST_CAP; i++)
      answers.listed.set(`ath_fill${String(i).padStart(7, "0")}`, {
        photoConsent: true,
        status: "active",
      });
    try {
      expect((await sweepSiteImages(A.tenantId)).withdrawn).toBe(0);
      expect(
        (await marketing.listSiteImages({ authData: A.owner })).images.find(
          (i) => i.key === img.key,
        ),
      ).toMatchObject({ removed: null });
    } finally {
      for (const k of answers.listed.keys()) if (k.startsWith("ath_fill")) answers.listed.delete(k);
    }
    // Back under the cap, the same explicit no deletes.
    expect((await sweepSiteImages(A.tenantId)).withdrawn).toBeGreaterThanOrEqual(1);
    expect(
      (await marketing.listSiteImages({ authData: A.owner })).images.find((i) => i.key === img.key),
    ).toMatchObject({ removed: "withdrawn" });
  });

  it("pictures no document uses are deleted 30 days later", async () => {
    const t0 = new Date();
    await sweepSiteImages(A.tenantId, t0);
    expect(
      (await marketing.listSiteImages({ authData: A.owner })).images.find(
        (i) => i.key === strayKey,
      ),
    ).toMatchObject({ removed: null });
    const r = await sweepSiteImages(A.tenantId, new Date(t0.getTime() + 31 * 86_400_000));
    expect(r.unused).toBeGreaterThanOrEqual(1);
    const after = (await marketing.listSiteImages({ authData: A.owner })).images;
    expect(after.find((i) => i.key === strayKey)).toMatchObject({ removed: "unused" });
    // Still on the published site: kept.
    expect(after.find((i) => i.key === staffKey)).toMatchObject({ removed: null });
    expect(after.find((i) => i.key === hiddenKey)).toMatchObject({ removed: null });
  });
});

describe("the Consent Centre Marketing answer (CD-22)", () => {
  const changed = (athleteId: string, kind: string, granted: boolean) =>
    onSiteConsentChanged({
      version: 1,
      dedupeKey: idem(),
      tenantId: A.tenantId,
      athleteId,
      kind,
      granted,
      occurredAt: new Date().toISOString(),
    });

  it("Photo yes alone keeps a child off the public site; Marketing yes shows; an explicit Marketing no deletes", async () => {
    const kid = A.u10.athletes[2]!;
    answers.listed.set(kid, { photoConsent: true, status: "active" });
    answers.centre.set(kid, true);
    answers.marketing.delete(kid);
    const img = await register(A, "athletes", [kid]);
    await publish(A, doc([gallery([picture(img.key, "athletes", [kid])])]));
    // Photo yes, Marketing never answered: hidden, not deleted.
    expect((await consentsFor(A.tenantId, [kid])).get(kid)).toBe(false);
    expect(await serveSiteImage({ host: A.host, key: img.key, w: "480" })).toEqual({
      status: "not_found",
    });
    expect(
      (await marketing.listSiteImages({ authData: A.owner })).images.find((i) => i.key === img.key),
    ).toMatchObject({ removed: null });
    // The family says yes to Marketing: the picture shows.
    answers.marketing.set(kid, true);
    expect((await changed(kid, "marketing", true)).removed).toBe(0);
    expect(await serveSiteImage({ host: A.host, key: img.key, w: "480" })).toMatchObject({
      status: "redirect",
    });
    // A later Marketing withdrawal is an explicit no: hidden at once and deleted.
    answers.marketing.set(kid, false);
    expect((await changed(kid, "marketing", false)).removed).toBe(1);
    expect(await serveSiteImage({ host: A.host, key: img.key, w: "480" })).toEqual({
      status: "not_found",
    });
    expect(
      (await marketing.listSiteImages({ authData: A.owner })).images.find((i) => i.key === img.key),
    ).toMatchObject({ removed: "withdrawn" });
  });

  it("a read that began before a withdrawal never overwrites it (compare-and-set on the read's time)", async () => {
    const kid = A.u10.athletes[3]!;
    answers.listed.set(kid, { photoConsent: true, status: "active" });
    answers.centre.set(kid, true);
    answers.marketing.set(kid, true);
    await register(A, "athletes", [kid]);
    const orm = await getOrm();
    const row = () =>
      withTenant(orm, { tenantID: A.tenantId }, (em) =>
        em.execute<{ allowed: boolean }[]>(
          `SELECT allowed FROM site_image_consents WHERE tenant_id = ?::uuid AND athlete_id = ?`,
          [fromPublicId("tenant", A.tenantId), kid],
        ),
      );
    // Registering kept an answer: forget it so the next view reads people and safety afresh.
    await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute(`DELETE FROM site_image_consents WHERE tenant_id = ?::uuid AND athlete_id = ?`, [
        fromPublicId("tenant", A.tenantId),
        kid,
      ]),
    );
    // This view's read sees the child as allowed, then stalls inside people.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.spyOn(people, "athleteFacts").mockImplementationOnce((async () => {
      const seen = { athletes: [{ athleteId: kid, photoConsent: true, status: "active" }] };
      await gate;
      return seen;
    }) as never);
    const inflight = consentsFor(A.tenantId, [kid]);
    await vi.waitFor(() => expect(people.athleteFacts).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 10));
    // The family withdraws while that read is in flight; the event handler finishes first.
    answers.centre.set(kid, false);
    await changed(kid, "photo", false);
    expect((await row())[0]).toMatchObject({ allowed: false });
    release();
    // The stale read's answer is not trusted and not kept: the withdrawal stands.
    expect((await inflight).get(kid)).toBe(false);
    expect((await row())[0]).toMatchObject({ allowed: false });
    expect((await consentsFor(A.tenantId, [kid])).get(kid)).toBe(false);
  });
});

describe("pictures a waiting publish still needs", () => {
  it("are not purged while a scheduled snapshot names them, and are once it is gone", async () => {
    const used = (await register(A, "none")).key;
    const orm = await getOrm();
    const scheduleId = "sch_hr17test0001";
    await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_publish_schedules
           (tenant_id, id, status, run_at, document, draft_version, set_by)
         VALUES (?::uuid, ?, 'scheduled', now() + interval '60 days', ?::jsonb, 1, ?::uuid)`,
        [
          fromPublicId("tenant", A.tenantId),
          scheduleId,
          JSON.stringify(doc([gallery([picture(used, "none")])])),
          randomUUID(),
        ],
      ),
    );
    const listed = async () =>
      (await marketing.listSiteImages({ authData: A.owner })).images.find((i) => i.key === used);
    const t0 = new Date();
    // The draft and the published document do not name it; the waiting publish does: 31 days on, kept.
    await sweepSiteImages(A.tenantId, t0);
    await sweepSiteImages(A.tenantId, new Date(t0.getTime() + 31 * 86_400_000));
    expect(await listed()).toMatchObject({ removed: null });
    // The schedule is cancelled and its time has passed (it can no longer come back): unused, so
    // its 30 days start and then run out.
    await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE site_publish_schedules SET status = 'cancelled', run_at = now() - interval '1 day'
          WHERE tenant_id = ?::uuid AND id = ?`,
        [fromPublicId("tenant", A.tenantId), scheduleId],
      ),
    );
    await sweepSiteImages(A.tenantId, new Date(t0.getTime() + 31 * 86_400_000));
    expect(await listed()).toMatchObject({ removed: null });
    await sweepSiteImages(A.tenantId, new Date(t0.getTime() + 62 * 86_400_000));
    expect(await listed()).toMatchObject({ removed: "unused" });
  });
});

describe("a coach's official photo on the public picture path", () => {
  const REF = "stf_coachHana0001";
  let C: World;
  let salt: string;
  let shows = true;

  /** tenancy, settings and iam as they answer for one coach with an approved photo. */
  function coachWorld(): void {
    vi.spyOn(tenancy, "siteStaffChoicesAllowed").mockResolvedValue({ allowed: [REF] } as never);
    vi.spyOn(tenancy, "siteStaff").mockResolvedValue({
      staff: [{ ref: REF, userId: "usr_coachHana0001", firstName: "Hana", sports: ["football"] }],
    } as never);
    vi.spyOn(tenancy, "siteStaffPhotos").mockResolvedValue({ staffIds: [REF] } as never);
    vi.spyOn(tenancy, "siteStaffPhotoUrl").mockImplementation((async (r: { size: string }) => ({
      url: `https://bucket.test/staff/${r.size}?sig=x`,
    })) as never);
    vi.spyOn(settings, "effectiveInternal").mockImplementation((async () => ({
      entries: [{ key: SHOW_ME_KEY, value: shows }],
    })) as never);
    vi.spyOn(iam, "activeStaff").mockImplementation((async (req: { userIds: string[] }) => ({
      userIds: req.userIds,
    })) as never);
  }

  beforeAll(async () => {
    C = await world("simgc");
    // The Coaches section goes live only with the academy's staff declaration.
    await declareStaff(C.tenantId);
    coachWorld();
    await publish(
      C,
      doc([
        {
          id: "team",
          kind: "coaches",
          title: { en: "Coaches" },
          items: [{ ref: REF, label: { en: "Coach Hana" } }],
        } as unknown as SiteSectionV2,
      ]),
    );
    salt = (
      await withTenant(await getOrm(), { tenantID: C.tenantId }, (em) =>
        em.execute<{ data_salt: string }[]>(
          `SELECT data_salt FROM site_documents WHERE tenant_id = ?::uuid`,
          [fromPublicId("tenant", C.tenantId)],
        ),
      )
    )[0]!.data_salt;
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    shows = true;
    coachWorld();
  });

  it("an approved photo of a shown coach redirects to its signed copy", async () => {
    const key = coachPhotoKey(salt, REF);
    expect(await serveSiteImage({ host: C.host, key, w: "480" })).toEqual({
      status: "redirect",
      url: "https://bucket.test/staff/256?sig=x",
    });
    expect(await serveSiteImage({ host: C.host, key, w: "960" })).toEqual({
      status: "redirect",
      url: "https://bucket.test/staff/1024?sig=x",
    });
  });

  it("not_found once the coach says no, for another salt's key, or on another academy's site", async () => {
    const key = coachPhotoKey(salt, REF);
    expect(await serveSiteImage({ host: A.host, key, w: "480" })).toEqual({
      status: "not_found",
    });
    expect(
      await serveSiteImage({ host: C.host, key: coachPhotoKey("other", REF), w: "480" }),
    ).toEqual({ status: "not_found" });
    shows = false;
    expect(await serveSiteImage({ host: C.host, key, w: "480" })).toEqual({
      status: "not_found",
    });
  });

  it("a failing photo service is a miss, never a broken answer", async () => {
    vi.spyOn(tenancy, "siteStaffPhotoUrl").mockRejectedValue(new Error("down"));
    expect(await serveSiteImage({ host: C.host, key: coachPhotoKey(salt, REF), w: "480" })).toEqual(
      { status: "not_found" },
    );
  });
});
