import {
  defineStories,
  errorCodeOf,
  mergePlatformReleases,
  mergePlatformStories,
  RELEASE_NOTES,
  welcomeOverride,
  whatsNewDue,
  type PlatformTour,
} from "@academorix/domain";
import { CONSOLE_ROLE_KEYS } from "@academorix/iam";
import { beforeAll, describe, expect, it } from "vitest";
import { assistant } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { operatorWithCapabilities } from "../../../../../../platform/support/src/contracts/testing/test-world";
import { changedFields, checkPlatformGuide, overlayTours } from "../actions/guides-platform";
import { PLATFORM_TOURS_SEED } from "../../assistant/generated/platform-tours-seed";

/*
 * Platform tours: the pure rules (what an operator may save, how the code seed and the stored rows
 * lay over each other) and the endpoints (every signed-in person reads the tours, a switched-off
 * one with no words; only an operator with `platform_config` and a fresh second factor changes
 * them; a reset gives the code tour back).
 */

const REASON = "Tours editor test, rewording a slide";
const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return `${err.code}/${errorCodeOf(err.details) ?? "-"}`;
  }
};

const seeded = (id: string): PlatformTour =>
  structuredClone(PLATFORM_TOURS_SEED.find((t) => t.id === id)!);

describe("checkPlatformGuide", () => {
  it("accepts every code tour (the seed is a valid record)", () => {
    for (const t of PLATFORM_TOURS_SEED) expect(checkPlatformGuide(t).id).toBe(t.id);
  });

  it("refuses a picture that is not in the brand set, a URL and an unknown spotlight", () => {
    const t = seeded("console.overview");
    t.slides[0]!.picture = "https://example.com/slide.png";
    expect(() => checkPlatformGuide(t)).toThrow(/brand set/);
    const s = seeded("console.overview");
    s.slides[0]!.spotlight = "no.such.anchor";
    expect(() => checkPlatformGuide(s)).toThrow(/anchor/);
    const ok = seeded("console.overview");
    ok.slides[0]!.spotlight = "header.search";
    expect(checkPlatformGuide(ok).slides[0]!.spotlight).toBe("header.search");
  });

  it("refuses a role the app does not have and a slide with no Arabic words", () => {
    const t = seeded("mobile.coach.today");
    t.audience = ["owner"];
    expect(() => checkPlatformGuide(t)).toThrow(/not a mobile role/);
    const u = seeded("console.overview");
    delete (u.slides[0]!.text as Record<string, unknown>).ar;
    expect(() => checkPlatformGuide(u)).toThrow(/Arabic/);
  });

  it("keeps only the known fields", () => {
    const t = { ...seeded("console.overview"), extra: "x" } as PlatformTour;
    (t.slides[0] as unknown as Record<string, unknown>).html = "<b>x</b>";
    const out = checkPlatformGuide(t) as unknown as Record<string, unknown>;
    expect(out.extra).toBeUndefined();
    expect((out.slides as Record<string, unknown>[])[0]!.html).toBeUndefined();
  });
});

describe("overlayTours and changedFields", () => {
  it("lays a stored row over its code tour and adds a tour the code lacks", () => {
    const edited = { ...seeded("console.overview"), enabled: false };
    const extra = { ...seeded("console.overview"), id: "console.extra" };
    const at = new Date("2026-11-19T10:00:00Z");
    const all = overlayTours(PLATFORM_TOURS_SEED, [
      { tour: edited, updatedAt: at },
      { tour: extra, updatedAt: at },
    ]);
    expect(all).toHaveLength(PLATFORM_TOURS_SEED.length + 1);
    expect(all.find((t) => t.id === "console.overview")).toMatchObject({
      stored: true,
      enabled: false,
    });
    expect(all.find((t) => t.id === "console.people")).toMatchObject({
      stored: false,
      updatedAt: null,
    });
    expect(all.find((t) => t.id === "console.extra")?.stored).toBe(true);
  });

  it("names the fields that changed, never their values", () => {
    const a = seeded("console.overview");
    const b = { ...a, enabled: false, order: 99 };
    expect(changedFields(a, b)).toEqual(["order", "enabled"]);
    expect(changedFields(null, b)).toEqual(["created"]);
  });
});

describe("platform tour endpoints", () => {
  let W: OpsWorld;
  let editor: AuthData;
  let stale: AuthData;
  let reader: AuthData;

  beforeAll(async () => {
    W = await opsWorld("tours");
    editor = await operatorWithCapabilities(["platform_config"], { name: "Tessa Tours" });
    stale = await operatorWithCapabilities(["platform_config"], {
      fresh: false,
      name: "Stella Stale",
    });
    reader = await operatorWithCapabilities(["support"], { name: "Rita Reader" });
  });

  it("every operator reads the list; members do not", async () => {
    const r = await assistant.operatorPlatformGuides({ authData: reader });
    expect(r.canEdit).toBe(false);
    expect(r.tours.length).toBeGreaterThanOrEqual(PLATFORM_TOURS_SEED.length);
    expect(await outcome(assistant.operatorPlatformGuides({ authData: W.owner }))).toMatch(
      /^not_found/,
    );
  });

  it("a write needs platform_config and a fresh second factor", async () => {
    const tour = { ...seeded("console.people"), enabled: false };
    const req = { idempotencyKey: idem(), id: tour.id, tour, reason: REASON };
    expect(await outcome(assistant.savePlatformGuide(req, { authData: reader }))).toMatch(
      /^not_found/,
    );
    expect(await outcome(assistant.savePlatformGuide(req, { authData: stale }))).toBe(
      "permission_denied/operator_step_up_required",
    );
    expect(
      await outcome(assistant.savePlatformGuide({ ...req, reason: "short" }, { authData: editor })),
    ).toBe("invalid_argument/operator_reason_must_be_characters");
  });

  it("saves a tour, serves it to the academy's people while it is on, and a reset gives the code tour back", async () => {
    const tour = seeded("console.people");
    tour.slides[1]!.text.en.title = "Families, together";
    tour.slides[1]!.picture = "welcome-family";
    const saved = await assistant.savePlatformGuide(
      { idempotencyKey: idem(), id: tour.id, tour, reason: REASON },
      { authData: editor },
    );
    expect(saved).toMatchObject({ id: "console.people", stored: true });
    expect(saved.slides[1]!.text.en.title).toBe("Families, together");

    const served = await assistant.platformGuides({ app: "console" }, { authData: W.owner });
    expect(served.tours.find((t) => t.id === "console.people")?.slides[1]!.picture).toBe(
      "welcome-family",
    );
    // Mobile never sees a console tour.
    expect(
      (await assistant.platformGuides({ app: "mobile" }, { authData: W.owner })).tours,
    ).not.toContainEqual(expect.objectContaining({ id: "console.people" }));

    // Off = served switched off with no words (they may be a draft); the apps hide the tour.
    await assistant.savePlatformGuide(
      { idempotencyKey: idem(), id: tour.id, tour: { ...tour, enabled: false }, reason: REASON },
      { authData: editor },
    );
    expect(
      (await assistant.platformGuides({ app: "console" }, { authData: W.owner })).tours.find(
        (t) => t.id === "console.people",
      ),
    ).toMatchObject({ id: "console.people", enabled: false, slides: [] });

    const reset = await assistant.resetPlatformGuide(
      { idempotencyKey: idem(), id: tour.id, reason: REASON },
      { authData: editor },
    );
    expect(reset.tour).toMatchObject({ id: "console.people", stored: false });
    const list = await assistant.operatorPlatformGuides({ authData: reader });
    expect(list.tours.find((t) => t.id === "console.people")).toMatchObject({ stored: false });
    expect(
      await outcome(
        assistant.resetPlatformGuide(
          { idempotencyKey: idem(), id: tour.id, reason: REASON },
          { authData: editor },
        ),
      ),
    ).toBe("not_found/assistant_platform_guide_not_found");
  });

  it("Off reaches the apps: a switched-off story, What's new release and welcome tour are hidden", async () => {
    const people = seeded("console.people");
    const release = structuredClone(
      PLATFORM_TOURS_SEED.find((t) => t.kind === "whats_new" && t.app === "console")!,
    );
    const welcome = seeded("welcome.console");
    for (const t of [people, release, welcome])
      await assistant.savePlatformGuide(
        { idempotencyKey: idem(), id: t.id, tour: { ...t, enabled: false }, reason: REASON },
        { authData: editor },
      );

    const served = await assistant.platformGuides({ app: "console" }, { authData: W.owner });
    for (const id of [people.id, release.id, welcome.id])
      expect(served.tours.find((t) => t.id === id)).toMatchObject({
        id,
        enabled: false,
        slides: [],
      });

    // The console's merge: the code story is there without a record and gone with the Off one.
    const opts = {
      roleOrder: CONSOLE_ROLE_KEYS,
      routes: { [people.surface]: "/people" },
      knownRoute: () => true,
      locale: "en",
      app: "console" as const,
    };
    const code = mergePlatformStories(defineStories([], opts), [seeded("console.people")], opts);
    expect(code.get("console.people")).toBeDefined();
    expect(mergePlatformStories(code, served.tours, opts).get("console.people")).toBeUndefined();

    // What's new: the release keeps no console highlights, so it is no longer due.
    expect(whatsNewDue("console", {}, null, RELEASE_NOTES)?.release).toBe(release.release!.number);
    const notes = mergePlatformReleases(RELEASE_NOTES, served.tours, {
      app: "console",
      locale: "en",
    });
    expect(notes.find((n) => n.release === release.release!.number)?.items.console).toEqual([]);
    expect(whatsNewDue("console", {}, null, notes)?.release).not.toBe(release.release!.number);

    // The welcome tour is switched off.
    expect(welcomeOverride(served.tours, { app: "console", locale: "en" })?.enabled).toBe(false);

    // A mobile read never carries the console's records.
    const mobile = await assistant.platformGuides({ app: "mobile" }, { authData: W.owner });
    expect(mobile.tours.some((t) => t.app !== "mobile")).toBe(false);

    for (const t of [people, release, welcome])
      await assistant.resetPlatformGuide(
        { idempotencyKey: idem(), id: t.id, reason: REASON },
        { authData: editor },
      );
  });

  it("refuses a tour whose id differs from the address or whose picture is not a brand illustration", async () => {
    const tour = seeded("console.teams");
    expect(
      await outcome(
        assistant.savePlatformGuide(
          { idempotencyKey: idem(), id: "console.other", tour, reason: REASON },
          { authData: editor },
        ),
      ),
    ).toBe("invalid_argument/assistant_platform_guide_invalid");
    tour.slides[0]!.picture = "not-an-illustration";
    expect(
      await outcome(
        assistant.savePlatformGuide(
          { idempotencyKey: idem(), id: tour.id, tour, reason: REASON },
          { authData: editor },
        ),
      ),
    ).toBe("invalid_argument/assistant_platform_guide_invalid");
  });

  it("the seed stores the code tours that have no row yet, once", async () => {
    const first = await assistant.seedPlatformGuides(
      { idempotencyKey: idem(), reason: REASON },
      { authData: editor },
    );
    expect(first.total).toBe(PLATFORM_TOURS_SEED.length);
    const again = await assistant.seedPlatformGuides(
      { idempotencyKey: idem(), reason: REASON },
      { authData: editor },
    );
    expect(again.added).toBe(0);
    const served = await assistant.platformGuides({ app: "mobile" }, { authData: W.owner });
    expect(served.tours.length).toBeGreaterThan(0);
    // Put the table back so other files see the empty store.
    for (const t of PLATFORM_TOURS_SEED)
      await assistant.resetPlatformGuide(
        { idempotencyKey: idem(), id: t.id, reason: REASON },
        { authData: editor },
      );
  });
});

/*
 * The three tour writes are Ops-only (ACA-2654, declared "operator" in
 * .generated/write-permissions.json): operatorToWrite asks the roster first (an operator
 * outside a support session holding platform_config), so no academy role reaches them. An academy
 * owner, admin or custom role is answered not_found by each write, with a fresh second factor and
 * with or without an active academy, and nothing is stored; the operator passes all three.
 */
describe("platform tour writes: an operator with platform_config, never an academy's staff", () => {
  let staff: { who: string; authData: AuthData }[];
  let operator: AuthData;

  const tourToSave = (): PlatformTour => {
    const base = PLATFORM_TOURS_SEED.find((t) => t.id === "console.people");
    if (!base) throw new Error("the code seed has no console.people tour");
    return { ...structuredClone(base), enabled: false };
  };

  beforeAll(async () => {
    const w = await opsWorld("tours-staff");
    const fresh: Pick<AuthData, "secondFactor" | "secondFactorAt"> = {
      secondFactor: "totp",
      secondFactorAt: new Date().toISOString(),
    };
    const admin = authAs({
      tenantID: w.tenantId,
      grants: [grant("admin", w.rootPath)],
      name: "Ada Admin",
    });
    const custom = authAs({
      tenantID: w.tenantId,
      grants: [grant("tours-editor", w.rootPath)],
      name: "Cora Custom",
    });
    staff = [
      { who: "academy owner", authData: { ...w.owner, ...fresh } },
      { who: "academy admin", authData: { ...admin, ...fresh } },
      { who: "custom academy role", authData: { ...custom, ...fresh } },
      { who: "owner with no active academy", authData: { ...w.owner, ...fresh, tenantID: null } },
    ];
    operator = await operatorWithCapabilities(["platform_config"], { name: "Petra Platform" });
  });

  it("an academy owner, admin or custom role is answered not_found by save, reset and seed", async () => {
    const tour = tourToSave();
    for (const s of staff) {
      expect(
        await outcome(
          assistant.savePlatformGuide(
            { idempotencyKey: idem(), id: tour.id, tour, reason: REASON },
            { authData: s.authData },
          ),
        ),
        `${s.who}: save`,
      ).toMatch(/^not_found\//);
      expect(
        await outcome(
          assistant.resetPlatformGuide(
            { idempotencyKey: idem(), id: tour.id, reason: REASON },
            { authData: s.authData },
          ),
        ),
        `${s.who}: reset`,
      ).toMatch(/^not_found\//);
      expect(
        await outcome(
          assistant.seedPlatformGuides(
            { idempotencyKey: idem(), reason: REASON },
            { authData: s.authData },
          ),
        ),
        `${s.who}: seed`,
      ).toMatch(/^not_found\//);
    }
    const list = await assistant.operatorPlatformGuides({ authData: operator });
    expect(list.tours.find((t) => t.id === tour.id)).toMatchObject({ stored: false });
  });

  it("the operator holding platform_config saves, resets and seeds", async () => {
    const tour = tourToSave();
    const saved = await assistant.savePlatformGuide(
      { idempotencyKey: idem(), id: tour.id, tour, reason: REASON },
      { authData: operator },
    );
    expect(saved).toMatchObject({ id: tour.id, stored: true, enabled: false });
    const reset = await assistant.resetPlatformGuide(
      { idempotencyKey: idem(), id: tour.id, reason: REASON },
      { authData: operator },
    );
    expect(reset.tour).toMatchObject({ id: tour.id, stored: false });
    const stored = await assistant.seedPlatformGuides(
      { idempotencyKey: idem(), reason: REASON },
      { authData: operator },
    );
    expect(stored.total).toBe(PLATFORM_TOURS_SEED.length);
    // Put the table back so other files see the empty store.
    for (const t of PLATFORM_TOURS_SEED)
      await assistant.resetPlatformGuide(
        { idempotencyKey: idem(), id: t.id, reason: REASON },
        { authData: operator },
      );
  });
});
