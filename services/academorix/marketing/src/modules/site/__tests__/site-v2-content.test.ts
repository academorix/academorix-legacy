import { newPublicId } from "@academorix/db";
import type { SiteDocumentV2, SiteLiveData, SiteSectionV2 } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, scheduling, tenancy } from "~encore/clients";

import { idem } from "#lib/testing";
import { clearStaff } from "../../../../../../care/safety/src/__tests__/testing";
import {
  dayFromNow,
  opsWorld,
  type OpsWorld,
} from "../../../../../scheduling/src/__tests__/test-world";
import { choosableDraft } from "../actions/site-preview.action";
import { liveData } from "../actions/site-v2.action";
import { declareStaff, publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * The site content contract, part 1 (sites revamp, 14 Nov): programmes, timetable and trials
 * carry their programme's sport keys and the public key of its branch (null for a branch the
 * academy did not choose for the site); trials their programme's ages; keys stay the same for one
 * published version. The new kinds (pictures, reviews, coaches) are checked on save and publish,
 * and nothing internal (who is in a picture, who recorded a permission, the staff chosen) leaves.
 */

const SENTINEL = "ZZSENTINELzz";
const TZ = "Asia/Dubai";
const INTERNAL_ID = /\b(?:ten|ath|per|usr|fil|gdn|stf|tea|scp|pln|evt|ser|sea|win)_[A-Za-z0-9]{6,}/;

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
  trial: string;
  marina: string;
}

/** Downtown (chosen for the site in most documents) holds U10; Marina holds nothing. */
async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  // The head coach takes the sessions below, so safety's vetting gate (row 2.56) must clear them.
  await clearStaff([w.staff.head], { authData: w.owner });
  await declareStaff(w.tenantId);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  await tenancy.saveTeam(
    {
      teamId: w.u10.id,
      name: `U10 ${SENTINEL}`,
      sportKey: "football",
      ageGroup: `U10 ${SENTINEL}`,
      level: "development",
      capacity: 12,
      status: "active",
      seasonId: null,
      ageRule: { cutoff: "2026-09-01", minAge: 8, maxAge: 10 },
      registrationWindow: null,
      plan: null,
      coaches: [],
    },
    { authData: w.owner },
  );
  const marina = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: w.rootScopeId, name: "Marina" },
    { authData: w.owner },
  );
  // A branch is on the site once tenancy holds its profile (a note is enough here).
  for (const b of [w.branch.id, marina.id])
    await tenancy.saveBranchNotes(
      { idempotencyKey: idem(), branchId: b, notes: `Gate code ${SENTINEL}` },
      { authData: w.owner },
    );
  const trial = (
    await scheduling.createSessions(
      {
        idempotencyKey: idem(),
        teamId: w.u10.id,
        kind: "trial",
        title: `Trial ${SENTINEL}`,
        notes: `Villa 12 ${SENTINEL}`,
        startLocal: `${dayFromNow(6)}T17:00`,
        durationMinutes: 60,
        resourceIds: [w.resources.pitch1],
        coachStaffIds: [w.staff.head],
        recurrence: null,
        skipBreaks: false,
        rsvp: {
          required: false,
          opensDaysBefore: 7,
          closesHoursBefore: 2,
          reminderHoursBefore: 24,
        },
        acknowledgeWarnings: true,
      },
      { authData: w.owner },
    )
  ).eventIds[0]!;
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id: trial, bookable: true, capacity: 10 },
    { authData: w.owner },
  );
  return {
    ...w,
    host: `${academy!.slug}.sites.academorix.test`,
    trial,
    marina: marina.id,
  };
}

const liveSections = (w: World, branches: string[] | null, hidden = false): SiteSectionV2[] => [
  { id: "progs", kind: "programmes", items: [{ ref: w.u10.id, label: { en: "Mini Falcons" } }] },
  { id: "week", kind: "schedule", items: [{ ref: w.u10.id, label: { en: "Mini Falcons" } }] },
  { id: "trials", kind: "trials", items: [{ ref: w.trial, label: { en: "Free trial" } }] },
  ...(branches
    ? [
        {
          id: "where",
          kind: "branches",
          ...(hidden ? { hidden: true } : {}),
          items: branches.map((ref, i) => ({ ref, label: { en: `Branch ${i + 1}` } })),
        } as SiteSectionV2,
      ]
    : []),
];

const doc = (sections: SiteSectionV2[]): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home" },
      sections: [
        { id: "hero", kind: "hero", title: { en: "Train like a falcon" }, background: "pattern" },
        ...sections,
      ],
    },
  ],
  seo: {},
});

const items = (data: SiteLiveData, id: string) =>
  data.sections.find((s) => s.sectionId === id)?.items ?? [];

let A: World;

beforeAll(async () => {
  A = await world("svc");
});

describe("live items: sport and branch keys (content contract §1)", () => {
  it("programmes, timetable and trials carry the sport and the chosen branch's own key", async () => {
    const data = await liveData(
      A.tenantId,
      doc(liveSections(A, [A.branch.id, A.marina])),
      "salt-one",
      TZ,
    );
    const [downtown, marina] = items(data, "where");
    expect(downtown?.key).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(marina?.key).not.toBe(downtown?.key);
    for (const id of ["progs", "week", "trials"]) {
      expect(items(data, id)).toHaveLength(1);
      expect(items(data, id)[0], id).toMatchObject({ sports: ["football"], branch: downtown!.key });
    }
    // Trials: the programme's ages, never a count.
    expect(items(data, "trials")[0]).toMatchObject({ minAge: 8, maxAge: 10, bookable: true });
    const json = JSON.stringify(data);
    expect(json).not.toContain(SENTINEL);
    expect(json).not.toMatch(INTERNAL_ID);
    expect(json).not.toContain("Downtown");
  });

  it("a branch not chosen for the site is null, and so is one on a hidden section", async () => {
    for (const sections of [
      liveSections(A, null),
      liveSections(A, [A.marina]),
      liveSections(A, [A.branch.id], true),
    ]) {
      const data = await liveData(A.tenantId, doc(sections), "salt-one", TZ);
      for (const id of ["progs", "week", "trials"]) {
        expect(items(data, id)[0], id).toMatchObject({ sports: ["football"] });
        expect(items(data, id)[0]?.branch, id).toBeNull();
      }
    }
    // A hidden section's data never leaves at all.
    const hidden = await liveData(A.tenantId, doc(liveSections(A, [A.branch.id], true)), "s", TZ);
    expect(hidden.sections.map((s) => s.sectionId)).not.toContain("where");
  });

  it("keys are the same for one published version, and change with its salt", async () => {
    const d = doc(liveSections(A, [A.branch.id]));
    const one = await liveData(A.tenantId, d, "salt-one", TZ);
    const again = await liveData(A.tenantId, d, "salt-one", TZ);
    const other = await liveData(A.tenantId, d, "salt-two", TZ);
    const keys = (x: SiteLiveData) => x.sections.flatMap((s) => s.items.map((i) => i.key));
    const branches = (x: SiteLiveData) =>
      x.sections.flatMap((s) => s.items.map((i) => i.branch ?? null));
    expect(keys(again)).toEqual(keys(one));
    expect(branches(again)).toEqual(branches(one));
    expect(keys(other)).not.toEqual(keys(one));
    expect(items(other, "progs")[0]?.branch).toBe(items(other, "where")[0]?.key);
  });

  it("published: /sites/data carries the same keys on every read of the version", async () => {
    const v = await marketing.siteEditorV2({ authData: A.owner });
    await marketing.saveSiteV2(
      {
        idempotencyKey: idem(),
        version: v.version,
        draft: doc(liveSections(A, [A.branch.id])),
      },
      { authData: A.owner },
    );
    await publishSiteV2({ idempotencyKey: idem(), version: v.version + 1 }, { authData: A.owner });
    const first = await marketing.siteData({ host: A.host });
    const second = await marketing.siteData({ host: A.host });
    expect(items(second, "progs")[0]?.branch).toBe(items(first, "where")[0]?.key);
    expect(items(first, "trials")[0]).toMatchObject({
      sports: ["football"],
      branch: items(first, "where")[0]?.key,
      minAge: 8,
      maxAge: 10,
    });
    expect(second).toEqual(first);
  });
});

describe("pictures, reviews and coaches (content contract §2 to §4)", () => {
  const picture = (key: string, people: "none" | "staff" | "athletes", athletes?: string[]) => ({
    key,
    alt: { en: "Children passing a ball on a sunny pitch" },
    people,
    ...(athletes ? { athletes } : {}),
  });

  const content = (w: World & { coachRef?: string }, permission: boolean): SiteSectionV2[] =>
    [
      {
        id: "photo",
        kind: "hero",
        title: { en: "Train with us" },
        background: "photo",
        image: picture("img_heroPicture01", "athletes", [newPublicId("athlete")]),
      },
      {
        id: "story",
        kind: "text",
        body: { en: "Founded by former players." },
        image: picture("img_textPicture01", "staff"),
        imageSide: "end",
      },
      {
        id: "pics",
        kind: "gallery",
        title: { en: "Our season" },
        items: [
          picture("img_galleryPic001", "none"),
          picture("img_galleryPic002", "athletes", [newPublicId("athlete")]),
        ],
      },
      {
        id: "words",
        kind: "quotes",
        title: { en: "What parents say" },
        items: [
          {
            quote: { en: "The coaches know every child by name." },
            role: { en: "Parent of a U10 player" },
            ...(permission
              ? {
                  permission: {
                    recordedBy: w.owner.userID,
                    recordedAt: "2026-11-14T10:00:00.000Z",
                  },
                }
              : {}),
          },
        ],
      },
      {
        id: "team",
        kind: "coaches",
        title: { en: "Meet the coaches" },
        items: w.coachRef
          ? [{ ref: w.coachRef, label: { en: "Karim" }, description: { en: "Head coach" } }]
          : [],
      },
    ] as SiteSectionV2[];

  it("a picture of athletes must tag them on every save", async () => {
    const W = await world("svd");
    const v = await marketing.siteEditorV2({ authData: W.owner });
    const untagged = content(W, true);
    (untagged[2] as { items: unknown[] }).items.push(picture("img_galleryPic003", "athletes"));
    const refused = await marketing
      .saveSiteV2(
        { idempotencyKey: idem(), version: v.version, draft: doc(untagged) },
        { authData: W.owner },
      )
      .then(
        () => null,
        (e: { code?: string; message?: string }) => e,
      );
    expect(refused?.code).toBe("invalid_argument");
    expect(refused?.message).toContain("tag every athlete in the picture");
    // Tagged, the same document saves (half-typed work is fine).
    const saved = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: doc(content(W, false)) },
      { authData: W.owner },
    );
    expect(saved.version).toBe(v.version + 1);
  });

  it("a review saves without its permission but never publishes without it", async () => {
    const W = await world("sve");
    const v = await marketing.siteEditorV2({ authData: W.owner });
    const saved = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: doc(content(W, false)) },
      { authData: W.owner },
    );
    expect(
      await code(
        publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: W.owner }),
      ),
    ).toBe("failed_precondition");
  });

  it("publishes; the public view carries no tag, permission or staff choice", async () => {
    const W = await world("svf");
    // A real staff record (opsWorld's coaches live in scheduling only).
    const { staffId } = await tenancy.saveStaff(
      { userId: newPublicId("user"), name: `Karim ${SENTINEL}`, title: "Coach", email: null },
      { authData: W.owner },
    );
    const v = await marketing.siteEditorV2({ authData: W.owner });
    const saved = await marketing.saveSiteV2(
      {
        idempotencyKey: idem(),
        version: v.version,
        draft: doc(content({ ...W, coachRef: staffId }, true)),
      },
      { authData: W.owner },
    );
    await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: W.owner });
    const r = await marketing.resolveSite({ host: W.host, accept: "v2" });
    const json = JSON.stringify(r.site);
    expect(json).not.toMatch(INTERNAL_ID);
    for (const banned of ["people", "athletes", "permission", "recordedBy", "Karim", "Head coach"])
      expect(json, banned).not.toContain(banned);
    const sections = r.site!.pages[0]!.sections as unknown as Record<string, unknown>[];
    const by = (id: string) => sections.find((s) => s.id === id)!;
    // The review leaves as its words and role only.
    expect(by("words").items).toEqual([
      {
        quote: { en: "The coaches know every child by name." },
        role: { en: "Parent of a U10 player" },
      },
    ]);
    expect(by("story").imageSide).toBe("end");
    expect(by("team")).toEqual({ id: "team", kind: "coaches", title: { en: "Meet the coaches" } });
    // Coaches come from /sites/data, and only with the coach's own yes: nobody said yes here.
    const data = await marketing.siteData({ host: W.host });
    expect(data.sections.find((s) => s.sectionId === "team")).toEqual({
      sectionId: "team",
      kind: "coaches",
      items: [],
    });
  });

  it("preview: coaches the member may choose stay in the draft, any other is dropped", async () => {
    const W = await world("svg");
    const { staffId } = await tenancy.saveStaff(
      { userId: newPublicId("user"), name: "Lina Coach", title: "Coach", email: null },
      { authData: W.owner },
    );
    const draft = doc([
      {
        id: "team",
        kind: "coaches",
        items: [
          { ref: staffId, label: { en: "Lina" } },
          { ref: newPublicId("staff"), label: { en: "Nobody" } },
          { ref: A.staff.head, label: { en: "Another academy" } },
        ],
      } as SiteSectionV2,
    ]);
    const chosen = await choosableDraft(draft, W.owner);
    const team = chosen.pages[0]!.sections.find((s) => s.id === "team") as { items: unknown[] };
    expect(team.items).toEqual([{ ref: staffId, label: { en: "Lina" } }]);
  });
});
