import { newPublicId, withTenant } from "@academorix/db";
import {
  errorCodeOf,
  FAMILY_CONSENT_KIND,
  SEASON_REEL_CONSENT_TEXT_VERSION,
} from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { notifications, safety, tenancy, video_analysis } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import { giveFamilyConsent } from "../../../../care/safety/src/__tests__/test-world";
import {
  daily,
  seedSeasonMarks,
} from "../../../../academorix/attendance/src/modules/attendance/actions/season-test-world";
import { VideoMatchRow } from "../database/entities/entities";
import {
  HighlightPersonRow,
  HighlightReelRow,
} from "../modules/highlights/functions/highlight-entities.function";
import { getOrm } from "../database/orm";
import {
  runSeasonReelRetention,
  SEASON_REEL_NOTIFICATION,
} from "../modules/video_analysis/functions/season-reel";
import {
  SeasonReelConsentRow,
  SeasonReelRow,
} from "../modules/video_analysis/functions/season-reel-entities";
import { onSeasonReelConsentChanged } from "../modules/video_analysis/functions/season-reel-internal";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

/*
 * L-C1 (ACA-1452): the season in review reel, Encore test (HIGH: children's records and video).
 * The video world: P3 and P4 have guardians G3 and G4 who gave video + video_analysis consent; P2
 * is an adult who decides for themself; P0's guardian gave no video consent. Here P3 has 13
 * attended sessions this season, P4 only 4, P2 12.
 *
 * Pinned: off by default (nothing made); families only (another guardian, a coach, the owner, a
 * child for themself and another academy get not_found); only a guardian or the adult decides,
 * against the current words; too few sessions or no season refused; the reel holds the child's
 * own records and a picture with no name; video only from approved reels while the child and
 * everyone visible consent (re-checked on every read, an unconsented child's reel never shown);
 * the notification names no child; withdrawal deletes at once and is recorded once; the family
 * consent withdrawn deletes, hides a ready reel on every read and refuses agree and make until it
 * is back; retention after the
 * season; replays change nothing.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

/** The stable code from the shared catalogue a refusal carries in its details. */
const stableCode = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e instanceof Error && "details" in e ? errorCodeOf(e.details) : undefined) ?? String(e);
  }
};

const DAY = 86_400_000;
const isoDay = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

let w: VideoWorld;
let B: VideoWorld;
let minor: AuthData;
let u10: { id: string; path: string };

const state = (who: AuthData, athleteId: string) =>
  video_analysis.seasonReel({ athleteId }, { authData: who });
const agree = (who: AuthData, athleteId: string, textVersion = SEASON_REEL_CONSENT_TEXT_VERSION) =>
  video_analysis.agreeSeasonReel(
    { idempotencyKey: idem(), athleteId, textVersion },
    { authData: who },
  );
const withdraw = (who: AuthData, athleteId: string, key = idem()) =>
  video_analysis.withdrawSeasonReel({ idempotencyKey: key, athleteId }, { authData: who });

const rows = async (tenantId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, async (em) => ({
    reels: await em.find(SeasonReelRow, {}),
    decisions: await em.find(SeasonReelConsentRow, {}, { orderBy: { decidedAt: "asc" } }),
  }));

/** An approved highlight reel of `featured` with `visible` left in it (as an approval leaves it). */
async function approvedHighlight(featured: string, visible: string[]): Promise<string> {
  const reelId = newPublicId("highlightReel");
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    const matchId = newPublicId("videoMatch");
    em.create(VideoMatchRow, {
      id: matchId,
      tenantId: w.tenantId,
      fixtureId: w.fixtureId,
      teamId: u10.id,
      sportKey: "football",
      teamSide: "home",
      startsAt: new Date(Date.now() - 5 * DAY),
      status: "approved",
      videoState: "kept",
      fileId: null,
      objectKey: null,
      durationS: 3600,
      pitchLengthM: null,
      pitchWidthM: null,
      uploadedAt: new Date(Date.now() - 5 * DAY),
      retentionUntil: null,
      createdBy: w.coach.userID,
      createdAt: new Date(Date.now() - 5 * DAY),
      approvedBy: w.coach.userID,
      approvedAt: new Date(Date.now() - 4 * DAY),
    });
    em.create(HighlightReelRow, {
      id: reelId,
      tenantId: w.tenantId,
      matchId,
      athleteId: featured,
      trackId: "t2",
      status: "approved",
      runner: "fake",
      reelFileId: newPublicId("file"),
      clipCount: 3,
      durationMs: 30_000,
      blurredTracks: 4,
      version: 1,
      errorCode: null,
      createdBy: w.coach.userID,
      createdAt: new Date(Date.now() - 4 * DAY),
      decidedBy: w.coach.userID,
      decidedAt: new Date(Date.now() - 3 * DAY),
      retentionUntil: new Date(Date.now() + 90 * DAY),
    });
    em.create(HighlightPersonRow, {
      id: newPublicId("highlightPerson"),
      tenantId: w.tenantId,
      reelId,
      athleteId: featured,
      role: "featured",
    });
    for (const v of visible)
      em.create(HighlightPersonRow, {
        id: newPublicId("highlightPerson"),
        tenantId: w.tenantId,
        reelId,
        athleteId: v,
        role: "visible",
      });
    await em.flush();
  });
  return reelId;
}

beforeAll(async () => {
  w = await videoWorld("sreel");
  B = await videoWorld("sreelb");
  u10 = { id: w.u10.id, path: w.u10.path };
  for (const x of [w, B])
    await tenancy.saveSeason(
      { name: "Autumn 2026", status: "active", startsOn: isoDay(-60), endsOn: isoDay(60) },
      { authData: x.owner },
    );
  await seedSeasonMarks(w.tenantId, u10, w.p[3] ?? "", [
    ...daily(12, "present", 1),
    ...daily(1, "late", 15),
    ...daily(1, "absent", 16),
  ]);
  await seedSeasonMarks(w.tenantId, u10, w.p[4] ?? "", daily(4, "present", 1));
  await seedSeasonMarks(w.tenantId, u10, w.p[2] ?? "", daily(12, "present", 1));
  // P1 signs in themself at nine: a child with their own login.
  minor = authAs({ tenantID: w.tenantId, grants: [grant("athlete", w.u10.path)], name: "P1" });
  await safety.syncAthlete(
    {
      athleteId: w.p[1] ?? "",
      scopePath: w.u10.path,
      firstName: "P1",
      lastName: "U10Boys",
      dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
      athleteUserId: minor.userID,
      guardians: [],
      teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
    },
    { authData: w.owner },
  );
});

afterAll(async () => {
  for (const x of [w, B])
    for (const k of ["video.seasonReel", "video.highlights"])
      await setTenantFlag(x.tenantId, k, null);
});

describe("off by default", () => {
  it("every endpoint is not_found and nothing is made or recorded", async () => {
    expect(await code(state(w.g3, w.p[3] ?? ""))).toBe("not_found");
    expect(await code(agree(w.g3, w.p[3] ?? ""))).toBe("not_found");
    expect(await code(withdraw(w.g3, w.p[3] ?? ""))).toBe("not_found");
    expect(await rows(w.tenantId)).toEqual({ reels: [], decisions: [] });
  });
});

describe("with the flag on", () => {
  let highlightId = "";
  let unconsentedId = "";

  beforeAll(async () => {
    await setTenantFlag(w.tenantId, "video.seasonReel", true);
    await setTenantFlag(B.tenantId, "video.seasonReel", true);
    await setTenantFlag(w.tenantId, "video.highlights", true);
    // P3's reel, with P4 left visible (both consent), and P3's reel with P0 visible (no consent).
    highlightId = await approvedHighlight(w.p[3] ?? "", [w.p[4] ?? ""]);
    unconsentedId = await approvedHighlight(w.p[3] ?? "", [w.p[0] ?? ""]);
  });

  it("the guardian sees the season so far: eligible, not agreed, no reel", async () => {
    const s = await state(w.g3, w.p[3] ?? "");
    expect(s).toMatchObject({
      athleteId: w.p[3],
      firstName: "P3",
      eligible: true,
      sessions: { attended: 13, needed: 0, minimum: 12 },
      consent: { agreed: false, agreedAt: null, agreedByName: null, askAgain: false },
      canDecide: true,
      canShare: false,
      reel: null,
    });
    expect(s.season?.name).toBe("Autumn 2026");
  });

  it("families only: another guardian, a coach, the owner, a child for themself and another academy get not_found", async () => {
    for (const who of [w.g4, w.guardian, w.coach, w.owner])
      expect(await code(state(who, w.p[3] ?? ""))).toBe("not_found");
    expect(await code(state(minor, w.p[1] ?? ""))).toBe("not_found");
    expect(await code(agree(minor, w.p[1] ?? ""))).toBe("not_found");
    expect(await code(state(B.g3, w.p[3] ?? ""))).toBe("not_found");
    expect(await code(agree(B.g3, w.p[3] ?? ""))).toBe("not_found");
    expect(await code(state(w.g3, "ath_not_an_id"))).toBe("not_found");
  });

  it("an agreement must name the words the guardian read; nothing is recorded otherwise", async () => {
    expect(await code(agree(w.g3, w.p[3] ?? "", "2020-01-01.1"))).toBe("failed_precondition");
    expect((await rows(w.tenantId)).decisions).toEqual([]);
  });

  it("too few sessions: refused, the family is told how many are still needed", async () => {
    expect(await code(agree(w.g4, w.p[4] ?? ""))).toBe("failed_precondition");
    const s = await state(w.g4, w.p[4] ?? "");
    expect(s).toMatchObject({ eligible: false, sessions: { attended: 4, needed: 8 } });
    expect((await rows(w.tenantId)).decisions).toEqual([]);
  });

  it("the guardian agrees: recorded with who, their name, when and the words; the reel is made", async () => {
    const key = idem();
    const s = await video_analysis.agreeSeasonReel(
      {
        idempotencyKey: key,
        athleteId: w.p[3] ?? "",
        textVersion: SEASON_REEL_CONSENT_TEXT_VERSION,
      },
      { authData: w.g3 },
    );
    expect(s.consent).toMatchObject({ agreed: true, agreedByName: "G3", agreedByYou: true });
    expect(s.reel?.status).toBe("ready");
    expect(s.canShare).toBe(true);
    const r = await rows(w.tenantId);
    expect(r.decisions).toHaveLength(1);
    expect(r.decisions[0]).toMatchObject({
      decision: "agreed",
      deciderRole: "guardian",
      decidedByName: "G3",
      textVersion: SEASON_REEL_CONSENT_TEXT_VERSION,
    });
    expect(String(r.decisions[0]?.decidedBy)).toBe(w.g3.userID);
    // a replay of the same request records nothing more and makes nothing more
    await video_analysis.agreeSeasonReel(
      {
        idempotencyKey: key,
        athleteId: w.p[3] ?? "",
        textVersion: SEASON_REEL_CONSENT_TEXT_VERSION,
      },
      { authData: w.g3 },
    );
    const again = await rows(w.tenantId);
    expect(again.decisions).toHaveLength(1);
    expect(again.reels).toHaveLength(1);
  });

  it("the reel is the child's own records; the picture carries numbers only", async () => {
    const s = await state(w.g3, w.p[3] ?? "");
    const c = s.reel?.content;
    expect(c?.sessions.attended).toBe(13);
    expect(c?.sessions.total).toBe(14);
    expect(c?.sessions.byProgram).toEqual([{ label: "U10 Boys", count: 13 }]);
    expect(c?.seasonName).toBe("Autumn 2026");
    expect(c?.picture).toEqual({
      academyName: c?.academyName,
      seasonName: "Autumn 2026",
      sessions: 13,
      medals: 0,
    });
    const picture = JSON.stringify(c?.picture);
    for (const forbidden of ["P3", "P4", "U10", "ath_", "G3"])
      expect(picture).not.toContain(forbidden);
  });

  it("video only from approved reels while everyone in them consents: an unconsented child's reel is never shown", async () => {
    const ids = (await state(w.g3, w.p[3] ?? "")).reel?.content?.highlights.map((h) => h.reelId);
    expect(ids).toContain(highlightId);
    expect(ids).not.toContain(unconsentedId);
    const text = JSON.stringify(await state(w.g3, w.p[3] ?? ""));
    expect(text).not.toContain(w.p[0] ?? "-");
    expect(text).not.toContain(w.p[4] ?? "-");
  });

  it("re-checked on every read: P4's guardian withdraws video consent and P3's highlight disappears", async () => {
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[4] ?? "", kind: "video", granted: false },
      { authData: w.g4 },
    );
    try {
      const ids = (await state(w.g3, w.p[3] ?? "")).reel?.content?.highlights.map((h) => h.reelId);
      expect(ids ?? []).not.toContain(highlightId);
    } finally {
      await safety.setConsent(
        { idempotencyKey: idem(), athleteId: w.p[4] ?? "", kind: "video", granted: true },
        { authData: w.g4 },
      );
    }
  });

  it("highlights switched off: the reel still shows, without any video", async () => {
    await setTenantFlag(w.tenantId, "video.highlights", false);
    try {
      const s = await state(w.g3, w.p[3] ?? "");
      expect(s.reel?.status).toBe("ready");
      expect(s.reel?.content?.highlights).toEqual([]);
    } finally {
      await setTenantFlag(w.tenantId, "video.highlights", true);
    }
  });

  it("the notification says a reel is ready and names no child", async () => {
    const inbox = await notifications.notifications({ category: "progress" }, { authData: w.g3 });
    const note = inbox.items.find((n) => n.title === SEASON_REEL_NOTIFICATION.title);
    expect(note).toBeDefined();
    const text = `${note?.title ?? ""} ${note?.body ?? ""}`;
    for (const name of ["P0", "P1", "P2", "P3", "P4", "U10Boys", "13"])
      expect(text).not.toContain(name);
  });

  it("an adult athlete decides for themself", async () => {
    const s = await agree(w.adult, w.p[2] ?? "");
    expect(s.consent).toMatchObject({ agreed: true, agreedByYou: true });
    expect(s.reel?.status).toBe("ready");
    const d = (await rows(w.tenantId)).decisions.find((x) => String(x.athleteId) === w.p[2]);
    expect(d?.deciderRole).toBe("adult_self");
  });

  it("making again needs the agreement; a guardian can make it again", async () => {
    expect(
      await code(
        video_analysis.remakeSeasonReel(
          { idempotencyKey: idem(), athleteId: w.p[4] ?? "" },
          { authData: w.g4 },
        ),
      ),
    ).toBe("failed_precondition");
    const s = await video_analysis.remakeSeasonReel(
      { idempotencyKey: idem(), athleteId: w.p[3] ?? "" },
      { authData: w.g3 },
    );
    expect(s.reel?.status).toBe("ready");
  });

  it("the consent record is append-only: an update is refused by the database", async () => {
    await expect(
      withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.nativeUpdate(SeasonReelConsentRow, { athleteId: w.p[3] ?? "" }, { decidedByName: "X" }),
      ),
    ).rejects.toThrow();
  });

  it("withdrawing deletes the reel at once, is recorded once, and no reel shows until agreed again", async () => {
    const key = idem();
    const s = await withdraw(w.g3, w.p[3] ?? "", key);
    expect(s.consent.agreed).toBe(false);
    expect(s.reel).toBeNull();
    await withdraw(w.g3, w.p[3] ?? "", key);
    await withdraw(w.g3, w.p[3] ?? "");
    const r = await rows(w.tenantId);
    expect(r.reels.filter((x) => String(x.athleteId) === w.p[3])).toEqual([]);
    expect(
      r.decisions.filter((x) => String(x.athleteId) === w.p[3]).map((x) => x.decision),
    ).toEqual(["agreed", "withdrawn"]);
    expect(
      await code(
        video_analysis.remakeSeasonReel(
          { idempotencyKey: idem(), athleteId: w.p[3] ?? "" },
          { authData: w.g3 },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("the academy's family consent withdrawn deletes the child's reels", async () => {
    await agree(w.g3, w.p[3] ?? "");
    expect(
      await onSeasonReelConsentChanged({
        version: 1,
        tenantId: w.tenantId,
        athleteId: w.p[3] ?? "",
        kind: FAMILY_CONSENT_KIND,
        granted: false,
        occurredAt: new Date().toISOString(),
        dedupeKey: `test:${idem()}`,
      }),
    ).toEqual({ deleted: 1 });
    // a grant, or another kind, changes nothing
    expect(
      await onSeasonReelConsentChanged({
        version: 1,
        tenantId: w.tenantId,
        athleteId: w.p[2] ?? "",
        kind: "photo",
        granted: false,
        occurredAt: new Date().toISOString(),
        dedupeKey: `test:${idem()}`,
      }),
    ).toEqual({ deleted: 0 });
  });

  it("the family consent withdrawn refuses a new reel while the agreement stands; given back, a reel is made", async () => {
    const remake = () =>
      video_analysis.remakeSeasonReel(
        { idempotencyKey: idem(), athleteId: w.p[3] ?? "" },
        { authData: w.g3 },
      );
    await safety.withdrawFamilyConsent(
      { idempotencyKey: idem(), channel: "mobile" },
      { authData: w.g3 },
    );
    try {
      await onSeasonReelConsentChanged({
        version: 1,
        tenantId: w.tenantId,
        athleteId: w.p[3] ?? "",
        kind: FAMILY_CONSENT_KIND,
        granted: false,
        occurredAt: new Date().toISOString(),
        dedupeKey: `test:${idem()}`,
      });
      const before = (await rows(w.tenantId)).decisions.filter(
        (x) => String(x.athleteId) === w.p[3],
      );
      // the reel agreement still reads "agreed": only the family consent is gone
      expect(before.at(-1)?.decision).toBe("agreed");
      expect(await code(remake())).toBe("failed_precondition");
      expect(await stableCode(remake())).toBe("video_season_reel_needs_family_consent");
      expect(await code(agree(w.g3, w.p[3] ?? ""))).toBe("failed_precondition");
      expect(await stableCode(agree(w.g3, w.p[3] ?? ""))).toBe(
        "video_season_reel_needs_family_consent",
      );
      const after = await rows(w.tenantId);
      expect(after.reels.filter((x) => String(x.athleteId) === w.p[3])).toEqual([]);
      expect(after.decisions.filter((x) => String(x.athleteId) === w.p[3])).toHaveLength(
        before.length,
      );
      expect((await state(w.g3, w.p[3] ?? "")).reel).toBeNull();
    } finally {
      await giveFamilyConsent(w.g3);
    }
    expect((await remake()).reel?.status).toBe("ready");
  });

  it("a ready reel is hidden on every read while the family consent is withdrawn, before any deletion", async () => {
    const remake = () =>
      video_analysis.remakeSeasonReel(
        { idempotencyKey: idem(), athleteId: w.p[3] ?? "" },
        { authData: w.g3 },
      );
    const ready = await remake();
    expect(ready.reel?.status).toBe("ready");
    expect(ready.canShare).toBe(true);
    // The consent goes; the deletion handler is not run here, so only the read re-check hides it.
    await safety.withdrawFamilyConsent(
      { idempotencyKey: idem(), channel: "mobile" },
      { authData: w.g3 },
    );
    try {
      const hidden = await state(w.g3, w.p[3] ?? "");
      expect(hidden.reel).toBeNull();
      expect(hidden.canShare).toBe(false);
      expect(JSON.stringify(hidden)).not.toContain(String(ready.reel?.id));
    } finally {
      await giveFamilyConsent(w.g3);
    }
    // Given back, a reel is there to see again (made again if the deletion reached the first).
    expect((await remake()).reel?.status).toBe("ready");
    expect((await state(w.g3, w.p[3] ?? "")).reel?.status).toBe("ready");
  });

  it("retention: a reel 60 days past its season's end is deleted", async () => {
    const before = (await rows(w.tenantId)).reels.length;
    expect(before).toBeGreaterThan(0);
    await runSeasonReelRetention(new Date(Date.now() + 200 * DAY));
    expect((await rows(w.tenantId)).reels).toEqual([]);
  });

  it("another academy's guardian of their own P3 sees only their own academy's records", async () => {
    const s = await state(B.g3, B.p[3] ?? "");
    expect(s.consent.agreed).toBe(false);
    expect(s.sessions.attended).toBe(0);
    expect(s.reel).toBeNull();
  });
});
