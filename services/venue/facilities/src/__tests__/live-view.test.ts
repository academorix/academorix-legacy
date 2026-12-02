// Academorix file contract:
// Purpose: proves the coach live view (ACA-2833) on the server: every endpoint answers not_found while any of the
// three switches is off; only a coach of the session's team may watch (a guardian, an owner or admin without a coach
// grant, a branch manager, another team's coach and a support session are all told the camera does not exist, and
// no session at all is unauthenticated); a camera opens only while its session is armed by the consent gate, and a
// child without consent checking in ends the view at the next renewal and drops it from the recorder's poll; a venue
// ticket opens one connection and only at that academy's recorder; the recorder's feed is SRT or RTMPS, never WHIP.
// Boundary: no network, no camera, no picture: the box's calls are made here with its credential header; the remote
// way is the fake provider (zero bytes of video).
// Runtime: encore test (facilities, with scheduling, attendance, safety, config)
// Governing contract: apps/academorix/docs/src/internal/adr/0081-coach-live-view.md, apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md §7

import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { attendance, config, facilities, safety } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import {
  giveFamilyConsent,
  syncU10IntoSafety,
} from "../../../../care/safety/src/__tests__/test-world";
import { EventRow } from "../../../../academorix/scheduling/src/database/entities/entities";
import { getOrm as schedulingOrm } from "../../../../academorix/scheduling/src/database/orm";
import {
  opsWorld,
  soonSession,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import { LiveViewRow } from "../database/entities/entities";
import { fakeLive } from "../modules/venues/functions/live-provider-registry";
import { getOrm } from "../database/orm";
import { tidyLiveViews } from "../modules/venues/functions/recorder-retention";
import { freshPairingAllowance } from "../modules/venues/functions/test-world";

const spy = vi.spyOn(auditRecorded, "publish");
afterEach(() => spy.mockClear());
const audited = () => spy.mock.calls.map(([e]) => e);

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const setTenantFlag = (tenantId: string, key: string, value: boolean) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );
/** A global override; null clears it (the platform default: the kill switch off). */
const setGlobalFlag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (e instanceof Error && "code" in e && typeof e.code === "string") return e.code;
    return String(e);
  }
}

/** The error's message (a hold word is in it), or "ok". */
async function message(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** The session's own operator acting for `a` inside a support grant. */
const supportSession = (a: AuthData): AuthData => ({
  ...a,
  actingFor: {
    operatorUserID: newPublicId("user"),
    operatorName: "Sam Support",
    grantID: newPublicId("supportGrant"),
    grantScope: "academy",
    sessionID: newPublicId("impersonationSession"),
    special: false,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  },
});

const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);
const MIN = 60_000;
const VENUE_URL = "https://192.168.1.20:8443/live";

/** Pair a recorder at the world's venue, add one camera on pitch 1 and report it online with a picture. */
async function cameraWorld(w: OpsWorld, deviceKey: string) {
  const c = await facilities.createRecorderCode(
    { venueId: w.resources.venue, idempotencyKey: idem() },
    { authData: w.owner },
  );
  const p = await facilities.pairRecorder({
    code: c.code,
    name: "Equipment room",
    softwareVersion: "1.1.0",
  });
  await facilities.recorderReport({ credential: p.credential, found: [{ deviceKey }] });
  const list = await facilities.venueCameras({ venueId: w.resources.venue }, { authData: w.owner });
  const found = list.recorders.find((r) => r.id === p.recorderId)?.found[0];
  const added = await facilities.addRecorderCameras(
    {
      recorderId: p.recorderId,
      idempotencyKey: idem(),
      cameras: [{ foundId: found?.id ?? "", name: "Pitch 1 north", spaceId: w.resources.pitch1 }],
    },
    { authData: w.owner },
  );
  const cameraId = added.cameras[0]?.id ?? "";
  return { credential: p.credential, recorderId: p.recorderId, cameraId };
}

/** A U10 session on pitch 1 that is running now (made for later, then moved to have started 5 minutes ago). */
async function runningSession(w: OpsWorld): Promise<string> {
  const id = await soonSession(w, 3, { resourceIds: [w.resources.pitch1] });
  await withTenant(await schedulingOrm(), { tenantID: w.tenantId }, (em) =>
    em.nativeUpdate(EventRow, { id }, { startsAt: new Date(Date.now() - 5 * MIN) }),
  );
  return id;
}

describe("coach live view: switched off", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld();
  }, 120_000);
  // Put the platform kill switch back (no global override), so the next file starts from the default.
  afterAll(() => setGlobalFlag("venue.cameras.available", null));

  it("every endpoint answers not_found while the live view switch is off, even with cameras on", async () => {
    await setGlobalFlag("venue.cameras.available", true);
    await setTenantFlag(w.tenantId, "venue.cameras", true);
    const as = { authData: w.coach };
    expect(await code(facilities.liveViewCameras(as))).toBe("not_found");
    expect(
      await code(facilities.openLiveView({ cameraId: "vcm_x", idempotencyKey: idem() }, as)),
    ).toBe("not_found");
    expect(
      await code(facilities.renewLiveView({ viewId: "vlv_x", idempotencyKey: idem() }, as)),
    ).toBe("not_found");
    expect(
      await code(facilities.endLiveView({ viewId: "vlv_x", idempotencyKey: idem() }, as)),
    ).toBe("not_found");
  });

  it("the academy's live view switch alone is not enough: the cameras switches must be on too", async () => {
    await setTenantFlag(w.tenantId, "venue.cameras", false);
    await setTenantFlag(w.tenantId, "venue.cameras.liveView", true);
    expect(await code(facilities.liveViewCameras({ authData: w.coach }))).toBe("not_found");
  });
});

describe("coach live view: switched on", () => {
  let w: OpsWorld;
  let other: OpsWorld;
  let cam: { credential: string; recorderId: string; cameraId: string };
  let otherCam: { credential: string; recorderId: string; cameraId: string };
  let session: string;
  let branchManager: AuthData;
  let u12Coach: AuthData;

  const report = (credential: string, cameraId: string) =>
    facilities.recorderReport({
      credential,
      cameras: [{ cameraId, picture: true }],
      venueLive: { url: VENUE_URL },
    });
  const open = (who: AuthData, cameraId = cam.cameraId) =>
    facilities.openLiveView({ cameraId, idempotencyKey: idem() }, { authData: who });
  const mark = (athleteId: string) =>
    attendance.markAthlete(
      {
        eventId: session,
        idempotencyKey: idem(),
        athleteId,
        status: "present",
        method: "manual",
        note: null,
      },
      { authData: w.headCoach },
    );

  beforeAll(async () => {
    w = await opsWorld();
    other = await opsWorld();
    await setGlobalFlag("venue.cameras.available", true);
    for (const t of [w.tenantId, other.tenantId]) {
      await setTenantFlag(t, "venue.cameras", true);
      await setTenantFlag(t, "venue.cameras.liveView", true);
    }
    branchManager = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", w.branch.path)],
      name: "Branch Manager",
    });
    u12Coach = authAs({
      tenantID: w.tenantId,
      grants: [grant("coach", w.u12.path)],
      name: "U12 Coach",
    });
    // Its own pairing allowance: the recorder and camera files before it may have spent the test network's.
    await freshPairingAllowance();
    cam = await cameraWorld(w, KEY_A);
    otherCam = await cameraWorld(other, KEY_B);
    // Safety knows U10 and its guardians (the ops world's links). Athlete 0's guardian agrees to
    // filming (and the first-use family consent); athlete 1 has none.
    await syncU10IntoSafety(w);
    await giveFamilyConsent(w.guardian);
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.u10.athletes[0] ?? "", kind: "video", granted: true },
      { authData: w.guardian },
    );
    await report(cam.credential, cam.cameraId);
    await report(otherCam.credential, otherCam.cameraId);
  }, 240_000);
  // Put the platform kill switch back (no global override), so the next file starts from the default.
  afterAll(() => setGlobalFlag("venue.cameras.available", null));

  it("no session in front of the camera: even its team's coach is told it does not exist", async () => {
    expect(await code(open(w.coach))).toBe("not_found");
    expect((await facilities.liveViewCameras({ authData: w.coach })).cameras).toEqual([]);
  });

  describe("with a session running", () => {
    beforeAll(async () => {
      session = await runningSession(w);
      await report(cam.credential, cam.cameraId);
    }, 120_000);

    it("recording switched off: the camera is listed for its coach, held, and does not open", async () => {
      const list = await facilities.liveViewCameras({ authData: w.coach });
      expect(list.cameras).toEqual([
        expect.objectContaining({
          cameraId: cam.cameraId,
          sessionId: session,
          open: false,
          hold: "recording_off",
          ways: [],
        }),
      ]);
      expect(await message(open(w.coach))).toContain("recording_off");
    });

    it("consent gate: recording on but nobody checked in holds (unknown is never yes)", async () => {
      await facilities.setSessionRecording(
        { eventId: session, idempotencyKey: idem(), on: true },
        { authData: w.owner },
      );
      expect(await message(open(w.coach))).toContain("nobody_checked_in");
    });

    describe("armed: every checked-in athlete has a filming consent", () => {
      let viewId: string;
      let headView: string;
      let ticket: string;

      beforeAll(async () => {
        await mark(w.u10.athletes[0] ?? "");
        await report(cam.credential, cam.cameraId);
      }, 60_000);

      it("who may watch: family, public, owner / admin through '*', branch manager, another team's coach and support are refused", async () => {
        for (const who of [w.guardian, w.owner, branchManager, u12Coach, w.frontDesk]) {
          expect(await code(open(who))).toBe("not_found");
          expect(await code(facilities.liveViewCameras({ authData: who }))).toBe("not_found");
        }
        expect(await code(open(supportSession(w.coach)))).toBe("not_found");
        // No session at all: there is no public way to watch.
        expect(await code(facilities.liveViewCameras())).toBe("unauthenticated");
        expect(
          await code(facilities.openLiveView({ cameraId: cam.cameraId, idempotencyKey: idem() })),
        ).toBe("unauthenticated");
        // Another academy's coach is told the camera does not exist.
        expect(await code(open(other.coach))).toBe("not_found");
      });

      it("the team's coach opens it: venue way first with a one-time ticket, remote second, for two minutes", async () => {
        const v = await open(w.coach);
        viewId = v.viewId;
        expect(v.viewId).toMatch(/^vlv_/);
        expect(v.sessionId).toBe(session);
        expect(v.renewAfterSeconds).toBe(60);
        expect(Date.parse(v.validUntil) - Date.now()).toBeLessThanOrEqual(2 * MIN);
        expect(v.ways.map((x) => x.way)).toEqual(["venue", "remote"]);
        const venue = v.ways[0];
        expect(venue?.url).toBe(`${VENUE_URL}/${cam.cameraId}/whep`);
        expect(venue?.ticket).toMatch(/^lvt_[A-Za-z0-9_-]{43}$/);
        ticket = venue?.ticket ?? "";
        expect(v.ways[1]?.url).toMatch(/^https:\/\/live\.invalid\//);
        expect(v.ways[1]?.ticket).toBeNull();
        // The head coach of the team may watch too.
        headView = (await open(w.headCoach)).viewId;
        expect(headView).toMatch(/^vlv_/);
        // The audit names the view and the ways; never the ticket or a person.
        const line = audited().find((e) => e.action === "camera.live_view_opened");
        expect(line?.changes).toEqual([
          { field: "viewId", after: viewId, class: "internal" },
          { field: "ways", after: "venue,remote", class: "internal" },
        ]);
        expect(JSON.stringify(audited())).not.toContain(ticket);
        // Only the ticket's SHA-256 is stored.
        const row = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
          em.findOne(LiveViewRow, { id: viewId }),
        );
        expect(row?.ticketHash).toMatch(/^[0-9a-f]{64}$/);
        expect(JSON.stringify(row)).not.toContain(ticket);
      });

      it("the coach's list says it can be watched", async () => {
        const list = await facilities.liveViewCameras({ authData: w.coach });
        expect(list.cameras).toEqual([
          expect.objectContaining({ cameraId: cam.cameraId, open: true, hold: null }),
        ]);
      });

      it("a ticket opens one connection, and only at this academy's recorder", async () => {
        expect(
          await facilities.recorderLiveCheck({ credential: otherCam.credential, ticket }),
        ).toEqual({ allowed: false, cameraId: null, viewId: null, validUntil: null });
        const yes = await facilities.recorderLiveCheck({ credential: cam.credential, ticket });
        expect(yes).toMatchObject({ allowed: true, cameraId: cam.cameraId, viewId });
        expect(
          (await facilities.recorderLiveCheck({ credential: cam.credential, ticket })).allowed,
        ).toBe(false);
        expect(
          (await facilities.recorderLiveCheck({ credential: cam.credential, ticket: "lvt_short" }))
            .allowed,
        ).toBe(false);
        expect(await code(facilities.recorderLiveCheck({ credential: "rec_forged", ticket }))).toBe(
          "unauthenticated",
        );
      });

      it("the recorder's poll lists the open views and an SRT feed for the remote way", async () => {
        const r = await report(cam.credential, cam.cameraId);
        expect(r.live.views.map((x) => x.viewId)).toContain(viewId);
        expect(r.live.feeds).toEqual([
          expect.objectContaining({ cameraId: cam.cameraId, protocol: "srt" }),
        ]);
        expect(r.live.feeds[0]?.url).toMatch(/^srt:\/\//);
      });

      it("no WHIP ingest: a provider answering with WHIP gives the recorder no feed at all", async () => {
        fakeLive.ingestProtocol = "whip";
        try {
          const r = await report(cam.credential, cam.cameraId);
          expect(r.live.feeds).toEqual([]);
          expect(JSON.stringify(r)).not.toContain("webRTC/publish");
        } finally {
          fakeLive.ingestProtocol = "srt";
        }
      });

      it("a renewal gives two more minutes and a fresh ticket", async () => {
        const v = await facilities.renewLiveView(
          { viewId, idempotencyKey: idem() },
          { authData: w.coach },
        );
        expect(v.viewId).toBe(viewId);
        expect(v.ways[0]?.ticket).not.toBe(ticket);
        // Another person can't renew or end someone else's view.
        expect(
          await code(
            facilities.renewLiveView({ viewId, idempotencyKey: idem() }, { authData: w.headCoach }),
          ),
        ).toBe("not_found");
      });

      it("the head coach closes the player: the view ends once, and the recorder stops listing it", async () => {
        expect(
          await facilities.endLiveView(
            { viewId: headView, idempotencyKey: idem() },
            { authData: w.headCoach },
          ),
        ).toEqual({ viewId: headView, ended: true });
        expect(
          await facilities.endLiveView(
            { viewId: headView, idempotencyKey: idem() },
            { authData: w.headCoach },
          ),
        ).toEqual({ viewId: headView, ended: false });
        const r = await report(cam.credential, cam.cameraId);
        expect(r.live.views.map((x) => x.viewId)).not.toContain(headView);
      });

      it("consent gate: a child without consent checks in, the poll drops the view and the renewal ends it", async () => {
        await mark(w.u10.athletes[1] ?? "");
        const r = await report(cam.credential, cam.cameraId);
        expect(r.live.views.map((x) => x.viewId)).not.toContain(viewId);
        expect(r.live.feeds).toEqual([]);
        expect(
          await message(
            facilities.renewLiveView({ viewId, idempotencyKey: idem() }, { authData: w.coach }),
          ),
        ).toContain("ended");
        expect(await message(open(w.coach))).toContain("consent_missing");
        const ended = audited().find((e) => e.action === "camera.live_view_ended");
        expect(ended?.changes).toEqual([
          { field: "viewId", after: viewId, class: "internal" },
          { field: "endReason", after: "consent_missing", class: "internal" },
        ]);
      });
    });
  });

  it("another academy's coach sees none of this academy's cameras", async () => {
    const list = await facilities.liveViewCameras({ authData: other.coach });
    expect(list.cameras.map((c) => c.cameraId)).not.toContain(cam.cameraId);
  });

  it("an unwrapped read of the live view tables returns no rows (RLS fails closed)", async () => {
    for (const table of ["camera_live_views", "camera_live_inputs"]) {
      const unwrapped = await withGlobal(await getOrm(), (em) =>
        em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`),
      );
      expect([table, unwrapped[0]?.n]).toEqual([table, "0"]);
    }
  });

  it("retention: a view past its grant is marked expired, its row goes after 30 days", async () => {
    const now = new Date(Date.now() + 10 * MIN);
    await tidyLiveViews(w.tenantId, now, new Date(now.getTime() - 30 * 86_400_000));
    const stillOpen = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(LiveViewRow, { endedAt: null }),
    );
    expect(stillOpen).toEqual([]);
    const later = new Date(Date.now() + 31 * 86_400_000);
    await tidyLiveViews(w.tenantId, later, new Date(later.getTime() - 30 * 86_400_000));
    const left = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.count(LiveViewRow, {}),
    );
    expect(left).toBe(0);
  });
});
