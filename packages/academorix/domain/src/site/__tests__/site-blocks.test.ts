import { describe, expect, it } from "vitest";

import { emptySite } from "../site";
import {
  ACADEMORIX_APP,
  SITE_BLOCK_LIMITS,
  isSiteDay,
  isSiteDownloadName,
  mapService,
  openDayPast,
  siteAppOn,
  siteAppSectionOn,
  sitePromotedApp,
  socialService,
  type PublicDownloadSection,
  type PublicMapSection,
  type PublicOpenDaySection,
  type PublicPartnersSection,
  type PublicSocialSection,
  type PublicVideoSection,
  type SiteBrandedApp,
} from "../site-blocks";
import type { SiteImage } from "../site-image";
import {
  SITE_V2_LIMITS,
  publicSiteView,
  safePublicSiteView,
  openDayState,
  siteChanges,
  siteDownloadsOf,
  siteImagesOf,
  sitePublishProblems,
  siteSafetyProblems,
  upgradeSite,
  type SiteDocumentV2,
  type SiteSectionV2,
} from "../site-v2";

/*
 * The wave 3f section kinds (canvas EditorLibrary, EditorEmbedBlocks, EditorApp, SiteEvents,
 * SiteAbout, SiteGetApp): link blocks that are links only (never embed code), their copied
 * pictures under the photo rule, downloads only once the service vouches for the file, the open
 * day, partners whose logos show nobody, a form placed as a section, and the app the site promotes.
 */

const picture = (n: number, over: Partial<SiteImage> = {}): SiteImage => ({
  key: `img_${String(n).padStart(10, "0")}`,
  alt: { en: `Camp relay race on the pitch, frame ${n}` },
  people: "none",
  ...over,
});

const blocks = (): SiteSectionV2[] => [
  {
    id: "film",
    kind: "video",
    title: { en: "Winter camp 2025 in two minutes" },
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    image: picture(1),
  },
  {
    id: "post",
    kind: "social",
    title: { en: "From our Instagram" },
    caption: { en: "Our under 12s after the final." },
    url: "https://www.instagram.com/p/Cabc123_x/",
    image: picture(2, { people: "staff" }),
  },
  {
    id: "pdf",
    kind: "download",
    title: { en: "Winter camp timetable" },
    file: { key: "dl_0000000001", name: "winter-camp-timetable.pdf" },
  },
  {
    id: "where",
    kind: "map",
    title: { en: "Find us" },
    place: { en: "Downtown Sports Park, north gate" },
    url: "https://maps.apple.com/?q=Downtown+Sports+Park",
  },
  {
    id: "open",
    kind: "openday",
    date: "2026-12-05",
    title: { en: "Try every sport in one morning" },
    body: { en: "09:00 to 13:00 at Downtown Sports Park." },
    cta: { label: { en: "Get directions" }, href: "https://maps.apple.com/?q=Downtown" },
    secondary: { label: { en: "See the plan for the day" }, href: "/" },
  },
  {
    id: "partners",
    kind: "partners",
    title: { en: "Who checks our work" },
    items: [
      { name: { en: "Gulf Coaching Standards" }, group: "accreditation", logo: picture(3) },
      { name: { en: "Marina Community Trust" }, href: "https://trust.example/" },
    ],
  },
  { id: "trial", kind: "form", variant: "trial", title: { en: "Book a free trial" } },
  { id: "getapp", kind: "app", title: { en: "Get the Elite app" } },
];

function doc(sections: SiteSectionV2[] = blocks()): SiteDocumentV2 {
  const d = upgradeSite(emptySite("Elite Sports Academy"));
  d.pages[0]!.sections = [...d.pages[0]!.sections, ...sections];
  return d;
}

const one = <T>(d: SiteDocumentV2, id: string) =>
  publicView(d).pages[0]!.sections.find((s) => s.id === id) as T | undefined;

const ALL_IMAGES = () => ({ width: 1600, height: 900 });
const publicView = (d: SiteDocumentV2) =>
  publicSiteView(d, ALL_IMAGES, { downloads: () => ({ bytes: 182_000 }) });

describe("new kinds: save and publish checks", () => {
  it("a complete document with every new kind publishes", () => {
    expect(sitePublishProblems(doc())).toEqual([]);
  });

  it("embed code is refused with what to paste instead", () => {
    const d = doc([
      {
        id: "film",
        kind: "video",
        url: '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>',
      },
      { id: "post", kind: "social", url: "<blockquote>post</blockquote>" },
      { id: "where", kind: "map", url: "<iframe src=maps>" },
    ]);
    expect(siteSafetyProblems(d)).toEqual([
      "pages[0].sections[1].url: That looks like embed code. Paste the video's own link instead.",
      "pages[0].sections[2].url: That looks like embed code. Paste the link instead.",
      "pages[0].sections[3].url: That looks like embed code. Paste the link instead.",
    ]);
  });

  it("only the services each block accepts", () => {
    const d = doc([
      { id: "film", kind: "video", url: "https://videos.example/watch/1" },
      { id: "post", kind: "social", url: "https://www.instagram.com/elitesports/" },
      { id: "where", kind: "map", url: "https://maps.example/q=park" },
    ]);
    expect(siteSafetyProblems(d)).toEqual([
      "pages[0].sections[1].url: Paste a YouTube or Vimeo link.",
      "pages[0].sections[2].url: Paste the link to one post.",
      "pages[0].sections[3].url: Paste a Google Maps, Apple Maps or OpenStreetMap link.",
    ]);
  });

  it("half-typed blocks save; publishing needs the link, the PDF, the day and the variant", () => {
    const d = doc([
      { id: "film", kind: "video", url: "" },
      { id: "pdf", kind: "download", title: { en: "" } },
      { id: "open", kind: "openday", date: "", title: { en: "" } },
      { id: "partners", kind: "partners", items: [] },
    ]);
    expect(siteSafetyProblems(d)).toEqual([]);
    expect(sitePublishProblems(d)).toEqual([
      "pages[0].sections[1].url: add a link",
      "pages[0].sections[2].title: write it in en",
      "pages[0].sections[2].file: choose a PDF",
      "pages[0].sections[3].date: choose the day",
      "pages[0].sections[3].title: write it in en",
      "pages[0].sections[4].items: add an item",
    ]);
  });

  it("refuses a malformed file, a day that doesn't exist, an unknown form and a bad switch", () => {
    const d = doc([
      {
        id: "pdf",
        kind: "download",
        title: { en: "Timetable" },
        file: { key: "fil_x", name: "a.exe" },
      },
      { id: "open", kind: "openday", date: "2026-02-30", title: { en: "Open day" } },
      { id: "form", kind: "form", variant: "newsletter" as never },
    ]);
    d.appBanner = { phones: "yes" as never, banner: true } as never;
    expect(siteSafetyProblems(d)).toEqual([
      "appBanner.phones: must be yes or no",
      "appBanner.banner: not a place the app is offered",
      "pages[0].sections[1].file.key: not a file of this website",
      "pages[0].sections[1].file.name: a file name ending .pdf",
      "pages[0].sections[2].date: choose a real day",
      "pages[0].sections[3].variant: choose one of trial, register, enquiry",
    ]);
  });

  it("a logo must declare that it shows no people; a partner link is https only", () => {
    const d = doc([
      {
        id: "partners",
        kind: "partners",
        items: [
          { name: { en: "Safe Hands UAE" }, logo: picture(3, { people: "staff" }) },
          { name: { en: "Marina Cup" }, href: "http://cup.example/" },
          { name: { en: "x".repeat(61) }, group: "sponsor" as never },
        ],
      },
    ]);
    expect(siteSafetyProblems(d)).toEqual([
      "pages[0].sections[1].items[0].logo.people: a logo must show no people",
      "pages[0].sections[1].items[1].href: must be an https:// address",
      "pages[0].sections[1].items[2].name: longer than 60 characters",
      "pages[0].sections[1].items[2].group: choose one of accreditation, partner",
    ]);
  });

  it("a copied picture of athletes must tag them, like any picture", () => {
    const d = doc([
      {
        id: "film",
        kind: "video",
        url: "https://youtu.be/dQw4w9WgXcQ",
        image: picture(1, { people: "athletes" }),
      },
    ]);
    expect(siteSafetyProblems(d)).toEqual([
      "pages[0].sections[1].image.athletes: tag every athlete in the picture",
    ]);
  });

  it("a picture's description is at most 120 characters (A4)", () => {
    expect(SITE_V2_LIMITS.imageAlt).toBe(120);
    const d = doc([
      {
        id: "film",
        kind: "video",
        url: "https://vimeo.com/123456789",
        image: picture(1, { alt: { en: "x".repeat(121) } }),
      },
    ]);
    expect(siteSafetyProblems(d)).toEqual([
      "pages[0].sections[1].image.alt: longer than 120 characters",
    ]);
  });
});

describe("new kinds: the public view", () => {
  it("a video leaves with its link, its service and its picture", () => {
    expect(one<PublicVideoSection>(doc(), "film")).toEqual({
      id: "film",
      kind: "video",
      title: { en: "Winter camp 2025 in two minutes" },
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      service: "youtube",
      image: {
        key: "img_0000000001",
        alt: { en: "Camp relay race on the pitch, frame 1" },
        width: 1600,
        height: 900,
      },
    });
  });

  it("a post and a map name their service; who is in the picture never leaves", () => {
    const post = one<PublicSocialSection>(doc(), "post")!;
    expect(post.service).toBe("instagram");
    expect(JSON.stringify(post)).not.toMatch(/people|athletes/);
    expect(one<PublicMapSection>(doc(), "where")).toMatchObject({
      service: "apple",
      url: "https://maps.apple.com/?q=Downtown+Sports+Park",
    });
  });

  it("a link block whose link no longer passes is dropped", () => {
    const d = doc([
      { id: "film", kind: "video", url: "https://videos.example/1" },
      { id: "post", kind: "social", url: "" },
      { id: "where", kind: "map", url: "<iframe>" },
    ]);
    expect(publicSiteView(d).pages[0]!.sections.map((s) => s.id)).toEqual(["p0s0"]);
  });

  it("a download leaves with its size only once the service vouches for the file", () => {
    expect(one<PublicDownloadSection>(doc(), "pdf")!.file).toEqual({
      key: "dl_0000000001",
      name: "winter-camp-timetable.pdf",
      bytes: 182_000,
    });
    const closed = publicSiteView(doc()).pages[0]!.sections.find((s) => s.id === "pdf");
    expect((closed as PublicDownloadSection).file).toBeNull();
  });

  it("a picture the lookup doesn't vouch for stays behind; the block still shows", () => {
    const v = publicSiteView(doc(), () => null).pages[0]!.sections.find((s) => s.id === "film");
    expect(v).toMatchObject({ kind: "video", service: "youtube" });
    expect((v as PublicVideoSection).image).toBeUndefined();
  });

  it("partners: a logo only when it shows nobody and is vouched for; the name always", () => {
    const d = doc();
    const p = d.pages[0]!.sections.find((s) => s.id === "partners")!;
    if (p.kind !== "partners") throw new Error("kind");
    p.items.push({
      name: { en: "Northside Physio Clinic" },
      logo: picture(4, { people: "staff" }),
    });
    const v = publicSiteView(d, ALL_IMAGES).pages[0]!.sections.find(
      (s) => s.id === "partners",
    ) as PublicPartnersSection;
    expect(v.items).toEqual([
      {
        name: { en: "Gulf Coaching Standards" },
        group: "accreditation",
        logo: {
          key: "img_0000000003",
          alt: { en: "Camp relay race on the pitch, frame 3" },
          width: 1600,
          height: 900,
        },
      },
      { name: { en: "Marina Community Trust" }, href: "https://trust.example/" },
      { name: { en: "Northside Physio Clinic" } },
    ]);
  });

  it("the open day, the form and the app section leave as typed; unknown keys never do", () => {
    const d = doc();
    (
      d.pages[0]!.sections.find((s) => s.id === "trial") as unknown as Record<string, unknown>
    ).secret = "x";
    const v = publicView(d).pages[0]!.sections;
    expect(v.find((s) => s.id === "open")).toEqual({
      id: "open",
      kind: "openday",
      date: "2026-12-05",
      title: { en: "Try every sport in one morning" },
      body: { en: "09:00 to 13:00 at Downtown Sports Park." },
      cta: { label: { en: "Get directions" }, href: "https://maps.apple.com/?q=Downtown" },
      secondary: { label: { en: "See the plan for the day" }, href: "/" },
    });
    expect(v.find((s) => s.id === "trial")).toEqual({
      id: "trial",
      kind: "form",
      variant: "trial",
      title: { en: "Book a free trial" },
    });
    expect(v.find((s) => s.id === "getapp")).toEqual({
      id: "getapp",
      kind: "app",
      title: { en: "Get the Elite app" },
    });
  });

  it("the copied pictures and logos are pictures of the document; downloads are listed apart", () => {
    expect(siteImagesOf(doc()).map((i) => i.key)).toEqual([
      "img_0000000001",
      "img_0000000002",
      "img_0000000003",
    ]);
    const d = doc();
    d.pages[0]!.sections.find((s) => s.id === "pdf")!.hidden = true;
    expect(siteDownloadsOf(d).map((f) => f.key)).toEqual(["dl_0000000001"]);
    expect(siteDownloadsOf(d, { shown: true })).toEqual([]);
  });

  it("the safety re-check drops a stored block that fails today's rules", () => {
    const d = doc();
    (d.pages[0]!.sections.find((s) => s.id === "film") as { url: string }).url =
      "<script>alert(1)</script>";
    const r = safePublicSiteView(d, ALL_IMAGES)!;
    expect(r.dropped).toEqual(["section 0.1"]);
    expect(r.view.pages[0]!.sections.some((s) => s.id === "film")).toBe(false);
  });
});

describe("the open day, the form and the offers note as their boards draw them", () => {
  const branch = {
    ref: "scp_abcdef12",
    label: { en: "Downtown Sports Park" },
    address: { en: "North gate" },
  };
  const open = (
    over: Partial<Extract<SiteSectionV2, { kind: "openday" }>> = {},
  ): SiteSectionV2 => ({
    id: "open",
    kind: "openday",
    date: "2026-12-05",
    title: { en: "Come and try a session" },
    ...over,
  });

  it("an open day takes times, a place that is a branch, a button and a show window", () => {
    const d = doc([
      open({
        startTime: "10:00",
        endTime: "13:00",
        branch,
        cta: { label: { en: "Book a place" }, href: "/trial" },
        showFrom: "2026-11-20T06:00:00.000Z",
        showUntil: "2026-12-05T09:00:00.000Z",
      }),
    ]);
    expect(siteSafetyProblems(d)).toEqual([]);
    const bad = doc([
      open({
        startTime: "25:00",
        endTime: "09:00",
        branch: { ref: "nope", label: {} },
        showFrom: "tomorrow",
      }),
      open({ id: "open2", startTime: "12:00", endTime: "11:00" }),
      open({
        id: "open3",
        showFrom: "2026-12-05T09:00:00.000Z",
        showUntil: "2026-12-05T08:00:00.000Z",
      }),
      open({ id: "open4", title: { en: "x".repeat(SITE_BLOCK_LIMITS.openDayTitle + 1) } }),
    ]);
    const problems = siteSafetyProblems(bad);
    expect(problems.join("\n")).toMatch(/startTime: a time like 10:00/);
    expect(problems.join("\n")).toMatch(/branch: not a record/);
    expect(problems.join("\n")).toMatch(/showFrom: not a date and time/);
    expect(problems.join("\n")).toMatch(
      /open2|sections\[2\]\.endTime: the end must be after the start/,
    );
    expect(problems.join("\n")).toMatch(/showUntil: the end must be after the start/);
    expect(problems.join("\n")).toMatch(/longer than 80 characters/);
  });

  it("the public open day says the place's words, never the branch record, and only inside its window", () => {
    const d = doc([
      open({ branch, showFrom: "2026-11-20T06:00:00.000Z", showUntil: "2026-12-05T09:00:00.000Z" }),
    ]);
    const at = (iso: string) =>
      publicSiteView(d, undefined, { now: iso }).pages[0]!.sections.find((s) => s.id === "open");
    expect(at("2026-11-19T00:00:00.000Z")).toBeUndefined(); // scheduled
    const live = at("2026-12-01T00:00:00.000Z") as unknown as PublicOpenDaySection;
    expect(live.place).toEqual({
      label: { en: "Downtown Sports Park" },
      address: { en: "North gate" },
    });
    expect(JSON.stringify(live)).not.toMatch(/scp_|branch/);
    expect(at("2026-12-05T09:00:00.000Z")).toBeUndefined(); // ended
    // The editor's preview shows it whatever the dates say.
    expect(
      publicSiteView(d, undefined, {
        now: "2026-11-19T00:00:00.000Z",
        announcementAlways: true,
      }).pages[0]!.sections.find((s) => s.id === "open"),
    ).toBeDefined();
  });

  it("openDayState: scheduled, live, ended (Dubai day when no end)", () => {
    const s = { date: "2026-12-05", showFrom: null, showUntil: null };
    expect(openDayState(s, "2026-12-04T19:59:00.000Z")).toBe("live"); // with no show window it is live until its day is over
    expect(openDayState(s, "2026-12-05T19:59:00.000Z")).toBe("live"); // Dec 5 23:59 Dubai
    expect(openDayState(s, "2026-12-05T20:00:00.000Z")).toBe("ended"); // Dec 6 00:00 Dubai
    expect(
      openDayState({ ...s, showFrom: "2026-12-01T00:00:00.000Z" }, "2026-11-30T00:00:00.000Z"),
    ).toBe("scheduled");
  });

  it("a form section names its branch and programmes, and an empty programme list is refused", () => {
    const form = (over: object = {}): SiteSectionV2 =>
      ({
        id: "trial",
        kind: "form",
        variant: "trial",
        intro: { en: "Tell us about your child." },
        doneText: { en: "We will be in touch." },
        ...over,
      }) as SiteSectionV2;
    expect(
      siteSafetyProblems(
        doc([form({ branch, programmes: [{ ref: "tea_abcdef12", label: { en: "Under 10" } }] })]),
      ),
    ).toEqual([]);
    expect(siteSafetyProblems(doc([form({ programmes: [] })])).join("\n")).toMatch(
      /tick at least one programme/,
    );
    expect(
      siteSafetyProblems(doc([form({ programmes: [{ ref: "scp_abcdef12", label: {} }] })])).join(
        "\n",
      ),
    ).toMatch(/programmes/);
    expect(
      siteSafetyProblems(
        doc([form({ intro: { en: "x".repeat(SITE_BLOCK_LIMITS.formWords + 1) } })]),
      ).join("\n"),
    ).toMatch(/longer than 300/);
    // The public form carries its words and kind, never the branch or the programmes.
    const pub = publicSiteView(
      doc([form({ branch, programmes: [{ ref: "tea_abcdef12", label: { en: "Under 10" } }] })]),
    ).pages[0]!.sections.find((x) => x.id === "trial");
    expect(pub).toMatchObject({
      kind: "form",
      variant: "trial",
      doneText: { en: "We will be in touch." },
    });
    expect(JSON.stringify(pub)).not.toMatch(/tea_|scp_|programmes|branch/);
  });

  it("a fees section's offers note is the academy's text, limited and public", () => {
    const fees = (note: string): SiteSectionV2 => ({
      id: "fees",
      kind: "fees",
      title: { en: "Fees" },
      items: [],
      offersNote: { en: note },
    });
    expect(siteSafetyProblems(doc([fees("Offers do not combine.")]))).toEqual([]);
    expect(
      siteSafetyProblems(doc([fees("x".repeat(SITE_V2_LIMITS.offersNote + 1))])).join("\n"),
    ).toMatch(/offersNote/);
  });
});

describe("the app the site promotes", () => {
  const live: SiteBrandedApp = {
    status: "live",
    name: "Elite Sports",
    appStoreId: "6740112358",
    playPackage: "com.elitesports.family",
    since: "2026-09-01T00:00:00.000Z",
    endedAt: null,
  };

  it("the academy's own app once live in both stores", () => {
    expect(sitePromotedApp(live, {}, "elite")).toEqual({
      which: "own",
      name: "Elite Sports",
      appStoreId: "6740112358",
      playPackage: "com.elitesports.family",
      academy: null,
      phones: true,
      done: true,
      page: true,
    });
  });

  it("in review or not taken: the Academorix app with the academy chosen", () => {
    for (const a of [{ ...live, status: "in_review" as const }, null])
      expect(sitePromotedApp(a, { appBanner: { phones: false } }, "dunes")).toEqual({
        which: "academorix",
        name: ACADEMORIX_APP.name,
        appStoreId: ACADEMORIX_APP.appStoreId,
        playPackage: ACADEMORIX_APP.playPackage,
        academy: "dunes",
        phones: false,
        done: true,
        page: true,
      });
  });

  it("each place is on unless switched off; the public view carries the app as passed", () => {
    expect(siteAppOn({}, "phones")).toBe(true);
    expect(siteAppOn({ appBanner: { done: false } }, "done")).toBe(false);
    const app = sitePromotedApp(null, {}, "elite");
    expect(publicSiteView(doc(), undefined, { app }).app).toEqual(app);
    expect(publicSiteView(doc()).app).toBeUndefined();
  });

  it("the switches are a setting of the Publish dialog", () => {
    const before = doc();
    const after = { ...doc(), appBanner: { phones: false } };
    expect(siteChanges(before, after).settings).toEqual(["appBanner"]);
  });
});

describe("wave 3j: download words, app switches, partner icons, a post that is gone, ended app", () => {
  it("a download's button words leave with it and are limited to 40 characters", () => {
    const d = doc([
      {
        id: "pdf",
        kind: "download",
        title: { en: "Winter camp timetable" },
        label: { en: "Download the timetable" },
        file: { key: "dl_0000000001", name: "winter-camp-timetable.pdf" },
      },
    ]);
    expect(one<PublicDownloadSection>(d, "pdf")?.label).toEqual({ en: "Download the timetable" });
    const long = doc([
      {
        id: "pdf",
        kind: "download",
        title: { en: "x" },
        label: { en: "y".repeat(SITE_BLOCK_LIMITS.downloadLabel + 1) },
      },
    ]);
    expect(siteSafetyProblems(long).join("\n")).toMatch(/label: longer than 40/);
  });

  it("the app section: a title is required to publish, a badge or the QR code must stay on", () => {
    const app = (over: Record<string, unknown>) =>
      doc([{ id: "getapp", kind: "app", title: { en: "Get the app" }, ...over } as SiteSectionV2]);
    expect(sitePublishProblems(app({}))).toEqual([]);
    expect(sitePublishProblems(app({ appStore: false, googlePlay: false }))).toEqual([]);
    expect(sitePublishProblems(app({ appStore: false, googlePlay: false, qr: false }))).toEqual([
      "pages[0].sections[1]: turn on a badge or the QR code, families need a way to get the app",
    ]);
    // Half-typed work still saves.
    expect(
      siteSafetyProblems(app({ title: undefined, appStore: false, googlePlay: false, qr: false })),
    ).toEqual([]);
    expect(
      sitePublishProblems(doc([{ id: "getapp", kind: "app" } as SiteSectionV2])).join("\n"),
    ).toMatch(/title: write it/);
    expect(siteSafetyProblems(app({ qr: "no" })).join("\n")).toMatch(/qr: on or off/);
  });

  it("the app section's switches are on unless off, and leave as the academy set them", () => {
    expect(siteAppSectionOn({}, "qr")).toBe(true);
    expect(siteAppSectionOn({ qr: false }, "qr")).toBe(false);
    const d = doc([
      { id: "getapp", kind: "app", title: { en: "Get the app" }, qr: false, googlePlay: true },
    ]);
    expect(
      one<{ qr?: boolean; googlePlay?: boolean; appStore?: boolean }>(d, "getapp"),
    ).toMatchObject({
      qr: false,
      googlePlay: true,
    });
  });

  it("a partner's icon is a pictogram of the brand set and leaves; anything else is refused", () => {
    const partners = (icon: unknown) =>
      doc([
        {
          id: "partners",
          kind: "partners",
          items: [{ name: { en: "Gulf Coaching Standards" }, icon }],
        } as SiteSectionV2,
      ]);
    expect(siteSafetyProblems(partners("coach"))).toEqual([]);
    expect(one<PublicPartnersSection>(partners("coach"), "partners")?.items[0]?.icon).toBe("coach");
    expect(siteSafetyProblems(partners("skull")).join("\n")).toMatch(/icon: choose a pictogram/);
    expect(one<PublicPartnersSection>(partners("skull"), "partners")?.items[0]).not.toHaveProperty(
      "icon",
    );
  });

  it("a social card says the post is gone only for a link marketing's check flagged", () => {
    const d = doc();
    const url = "https://www.instagram.com/p/Cabc123_x/";
    const gone = publicSiteView(d, ALL_IMAGES, { socialGone: new Set([url]) });
    expect((gone.pages[0]!.sections.find((s) => s.id === "post") as PublicSocialSection).gone).toBe(
      true,
    );
    expect(
      (gone.pages[0]!.sections.find((s) => s.id === "post") as PublicSocialSection).title,
    ).toEqual({ en: "From our Instagram" });
    expect(one<PublicSocialSection>(d, "post")).not.toHaveProperty("gone");
    const other = publicSiteView(d, ALL_IMAGES, {
      socialGone: new Set(["https://www.instagram.com/p/other/"]),
    });
    expect(other.pages[0]!.sections.find((s) => s.id === "post")).not.toHaveProperty("gone");
  });

  it("an ended app add-on is not promoted: the Academorix app with the academy chosen", () => {
    const ended: SiteBrandedApp = {
      status: "ended",
      name: "Elite Sports",
      appStoreId: "6740112358",
      playPackage: "com.elitesports.family",
      since: null,
      endedAt: "2026-11-01T00:00:00.000Z",
    };
    expect(sitePromotedApp(ended, {}, "elite")).toMatchObject({
      which: "academorix",
      name: ACADEMORIX_APP.name,
      academy: "elite",
    });
  });
});

describe("helpers", () => {
  it("days, open day past, file names and services", () => {
    expect(isSiteDay("2026-12-05")).toBe(true);
    expect(isSiteDay("2026-13-01")).toBe(false);
    expect(openDayPast("2026-12-05", "2026-12-05")).toBe(false);
    expect(openDayPast("2026-12-05", "2026-12-06")).toBe(true);
    expect(isSiteDownloadName("Winter camp (2025).pdf")).toBe(true);
    expect(isSiteDownloadName("جدول المخيم.pdf")).toBe(true);
    expect(isSiteDownloadName("../etc/passwd.pdf")).toBe(false);
    expect(isSiteDownloadName("timetable.docx")).toBe(false);
    expect(socialService("https://x.com/elite/status/1")).toBe("x");
    expect(socialService("http://x.com/elite/status/1")).toBeNull();
    expect(mapService("https://maps.app.goo.gl/abc")).toBe("google");
    expect(mapService("https://www.openstreetmap.org/#map=15/25.2/55.3")).toBe("osm");
  });
});
