// Academorix file contract:
// Purpose: proves cameras that stream themselves (ACA-2830, Cameras 1) end to end on the server: both switches off
// answer not_found; only cameras.manage starts one, shows its key (once) or makes a new one; a key request is never
// answered twice and never lands in the audit; "Add the camera" waits for the first picture; the consent gate arms a
// camera only for a booked session with recording on when every checked-in athlete may be filmed, and stops it at once
// when a consent goes or an athlete without one checks in (the input is switched off); concurrent runs never leave the
// provider recording behind the rows (an arm whose answer fails is switched off, or its stop owed to the next step),
// a burst of urgent runs larger than the gate's pool never wedges it (the arm's marker has its own pool), and a removed
// camera is never retired unstopped; a phone pairs once with a code, records only the session a coach
// pressed Record for, and is cut off when removed; drafts expire, recordings go after 30 days, erasure deletes every
// input; another academy sees and reaches nothing (tenant isolation).
// Boundary: no network, no camera, no phone: the provider is the fake (`fakeStreams`), the phone's calls are made here
// with its credential header.
// Runtime: encore test (facilities, with scheduling, attendance, safety, people, config)
// Governing contract: apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md (section 8, cameras that stream
// themselves)

import { withGlobal, withTenant } from "@academorix/db";
import type { RecordingGateDecision } from "@academorix/domain";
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
import {
  StreamArmIntentRow,
  StreamInputRow,
  StreamRetiredRow,
  StreamWindowRow,
  VenueCameraRow,
} from "../database/entities/entities";
import { onTenantErasure } from "../modules/facilities/listeners/erasure.listener";
import { getOrm } from "../database/orm";
import { onConsentForCameras } from "../modules/venues/functions/stream-events";
import { applyGateStep, regateAcademy } from "../modules/venues/functions/stream-gate";
import { fakeStreams } from "../modules/venues/functions/stream-provider-registry";
import { streamRetentionFor } from "../modules/venues/functions/stream-retention";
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

/** The stable code an error carries in its details (`withCode`), else its gRPC-style code. */
async function stable(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    const details = e instanceof Error && "details" in e ? e.details : null;
    const fields =
      details && typeof details === "object" && "fields" in details && Array.isArray(details.fields)
        ? details.fields
        : [];
    for (const f of fields)
      if (f && typeof f === "object" && "message" in f && typeof f.message === "string")
        return f.message;
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
}

const inputOf = async (tenantId: string, cameraId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOneOrFail(StreamInputRow, { cameraId }, { refresh: true }),
  );

/**
 * A U10 session in `spaceId` that is running now. The gate arms a camera only inside its session
 * (`sessionForCamera`: start <= now < end), and `soonSession(w, 1)` starts at a whole minute up to 60 s ahead, so a
 * gate run right after it finds no session and holds. Scheduling refuses a start in the past, so it is made for
 * later and moved to have started 5 minutes ago (the coach live view's `runningSession`).
 */
async function runningSession(w: OpsWorld, spaceId: string): Promise<string> {
  const id = await soonSession(w, 3, { resourceIds: [spaceId] });
  await withTenant(await schedulingOrm(), { tenantID: w.tenantId }, (em) =>
    em.nativeUpdate(EventRow, { id }, { startsAt: new Date(Date.now() - 5 * 60_000) }),
  );
  return id;
}

describe("cameras that stream themselves: switched off", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld();
    // The platform kill switch as it ships (no global override): test files share one database and
    // run one after another, so an earlier camera file may have left it on.
    await setGlobalFlag("venue.cameras.available", null);
  }, 120_000);

  it("every endpoint answers not_found while the switches are off (the default everywhere)", async () => {
    const as = { authData: w.owner };
    expect(
      await code(
        facilities.createStreamCamera(
          {
            venueId: w.resources.venue,
            idempotencyKey: idem(),
            name: "Court",
            spaceId: w.resources.pitch1,
          },
          as,
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        facilities.createPhoneCode({ venueId: w.resources.venue, idempotencyKey: idem() }, as),
      ),
    ).toBe("not_found");
    expect(await code(facilities.camerasOverview(as))).toBe("not_found");
  });

  it("the academy switch alone is not enough: the platform kill switch is off", async () => {
    await setTenantFlag(w.tenantId, "venue.cameras", true);
    expect(await code(facilities.camerasOverview({ authData: w.owner }))).toBe("not_found");
  });
});

describe("cameras that stream themselves: switched on", () => {
  let w: OpsWorld;
  let other: OpsWorld;
  let branchManager: AuthData;
  let cameraId = "";
  let version = 0;

  beforeAll(async () => {
    fakeStreams.reset();
    // This file pairs phones: its own pairing allowance, whatever the files before it spent.
    await freshPairingAllowance();
    w = await opsWorld();
    other = await opsWorld();
    await setGlobalFlag("venue.cameras.available", true);
    await setTenantFlag(w.tenantId, "venue.cameras", true);
    await setTenantFlag(other.tenantId, "venue.cameras", true);
    branchManager = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", w.branch.path)],
      name: "Branch Manager",
    });
    // Safety knows U10 and its guardian: Sara decides for Adam and Kid1 here (the consent gate
    // tests below give and withdraw Kid1's consent as her). Athlete 0's guardian agrees to filming
    // (and the first-use family consent); athlete 1 has none.
    await syncU10IntoSafety(w, {
      0: [{ who: w.guardian, name: "Sara Parent" }],
      1: [{ who: w.guardian, name: "Sara Parent" }],
    });
    await giveFamilyConsent(w.guardian);
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.u10.athletes[0] ?? "", kind: "video", granted: true },
      { authData: w.guardian },
    );
  }, 180_000);
  // Put the platform kill switch back (no global override), so the next file starts from the default.
  afterAll(() => setGlobalFlag("venue.cameras.available", null));

  const mark = (eventId: string, athleteId: string) =>
    attendance.markAthlete(
      {
        eventId,
        idempotencyKey: idem(),
        athleteId,
        status: "present",
        method: "manual",
        note: null,
      },
      { authData: w.headCoach },
    );

  describe("own stream: setup and the key", () => {
    it("only cameras.manage starts one (a coach and a branch manager without it get permission_denied)", async () => {
      const body = {
        venueId: w.resources.venue,
        idempotencyKey: idem(),
        name: "Basketball court",
        spaceId: w.resources.pitch1,
      };
      expect(await code(facilities.createStreamCamera(body, { authData: w.headCoach }))).toBe(
        "permission_denied",
      );
      expect(
        await code(
          facilities.createStreamCamera(
            { ...body, idempotencyKey: idem() },
            { authData: branchManager },
          ),
        ),
      ).toBe("permission_denied");
    });

    it("a space must be under the venue; another academy's venue is not found", async () => {
      expect(
        await stable(
          facilities.createStreamCamera(
            {
              venueId: w.resources.venue,
              idempotencyKey: idem(),
              name: "X",
              spaceId: w.resources.venue,
            },
            { authData: w.owner },
          ),
        ),
      ).toBe("facilities_camera_space_invalid");
      expect(
        await code(
          facilities.createStreamCamera(
            {
              venueId: other.resources.venue,
              idempotencyKey: idem(),
              name: "X",
              spaceId: other.resources.pitch1,
            },
            { authData: w.owner },
          ),
        ),
      ).toBe("not_found");
    });

    it("starts a draft with its own input at the provider, switched on and not recording; no key in the answer", async () => {
      const key = idem();
      const made = await facilities.createStreamCamera(
        {
          venueId: w.resources.venue,
          idempotencyKey: key,
          name: "Basketball court",
          spaceId: w.resources.pitch1,
        },
        { authData: w.owner },
      );
      cameraId = made.id;
      version = made.version;
      expect(made.connection).toBe("own_stream");
      expect(made.setup).toBe("waiting");
      expect(made.keyTail).toBeNull();
      expect(JSON.stringify(made)).not.toMatch(/fakekey/);
      const input = await inputOf(w.tenantId, cameraId);
      expect(fakeStreams.inputs.get(input.inputRef)).toMatchObject({
        enabled: true,
        recording: false,
      });
      // The same request again answers the same camera (no second input).
      const again = await facilities.createStreamCamera(
        {
          venueId: w.resources.venue,
          idempotencyKey: key,
          name: "Basketball court",
          spaceId: w.resources.pitch1,
        },
        { authData: w.owner },
      );
      expect(again.id).toBe(cameraId);
      expect(fakeStreams.calls.filter((c) => c.op === "createInput")).toHaveLength(1);
      // A draft is not listed with the venue's cameras.
      const list = await facilities.venueCameras(
        { venueId: w.resources.venue },
        { authData: w.owner },
      );
      expect(list.cameras.some((c) => c.id === cameraId)).toBe(false);
    });

    it("shows the key once: in full with both encrypted addresses; the audit keeps its last four only", async () => {
      expect(
        await code(
          facilities.showStreamKey(
            { cameraId, idempotencyKey: idem(), replace: false },
            { authData: w.headCoach },
          ),
        ),
      ).toBe("permission_denied");
      const shown = await facilities.showStreamKey(
        { cameraId, idempotencyKey: idem(), replace: false },
        { authData: w.owner },
      );
      expect(shown.rtmps?.url).toMatch(/^rtmps:\/\//);
      expect(shown.rtmps?.key).toMatch(/^fakekey/);
      expect(shown.srt?.url).toMatch(/^srt:\/\/.*passphrase=/);
      expect(shown.keyTail).toBe(shown.rtmps?.key.slice(-4));
      const line = audited().find((e) => e.action === "camera.stream_key_shown");
      expect(line).toBeDefined();
      expect(JSON.stringify(line)).not.toContain(shown.rtmps?.key ?? "missing");
      // Nothing stored holds the key.
      const input = await inputOf(w.tenantId, cameraId);
      expect(JSON.stringify(input)).not.toContain(shown.rtmps?.key ?? "missing");
      expect(input.keyTail).toBe(shown.keyTail);
      // Shown once: asking again without "make a new key" is refused.
      expect(
        await stable(
          facilities.showStreamKey(
            { cameraId, idempotencyKey: idem(), replace: false },
            { authData: w.owner },
          ),
        ),
      ).toBe("facilities_camera_key_shown_once");
    });

    it("a key request is answered once: the same request key again is refused, never shown the key again", async () => {
      const key = idem();
      await facilities.showStreamKey(
        { cameraId, idempotencyKey: key, replace: true },
        { authData: w.owner },
      );
      expect(
        await code(
          facilities.showStreamKey(
            { cameraId, idempotencyKey: key, replace: true },
            { authData: w.owner },
          ),
        ),
      ).toBe("resource_exhausted");
    });

    it("make a new key: a new input, the old one switched off at once and retired (not deleted)", async () => {
      const before = await inputOf(w.tenantId, cameraId);
      const shown = await facilities.showStreamKey(
        { cameraId, idempotencyKey: idem(), replace: true },
        { authData: w.owner },
      );
      const after = await inputOf(w.tenantId, cameraId);
      expect(after.inputRef).not.toBe(before.inputRef);
      expect(fakeStreams.inputs.get(before.inputRef)).toMatchObject({
        enabled: false,
        recording: false,
      });
      expect(after.keyTail).toBe(shown.keyTail);
      const retired = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(StreamRetiredRow, { cameraId }),
      );
      expect(retired.map((r) => r.inputRef)).toContain(before.inputRef);
      expect(audited().some((e) => e.action === "camera.stream_key_replaced")).toBe(true);
    });

    it("another academy can't read, show or add it (not_found)", async () => {
      const as = { authData: other.owner };
      expect(await code(facilities.streamCamera({ cameraId }, as))).toBe("not_found");
      expect(
        await code(
          facilities.showStreamKey({ cameraId, idempotencyKey: idem(), replace: true }, as),
        ),
      ).toBe("not_found");
      expect(
        await code(
          facilities.addStreamCamera(
            {
              cameraId,
              idempotencyKey: idem(),
              version,
              name: "X",
              spaceId: other.resources.pitch1,
            },
            as,
          ),
        ),
      ).toBe("not_found");
    });

    it("'Add the camera' waits for the first picture, then adds it to the venue's cameras", async () => {
      const body = { cameraId, version, name: "Basketball court", spaceId: w.resources.pitch1 };
      expect(
        await stable(
          facilities.addStreamCamera({ ...body, idempotencyKey: idem() }, { authData: w.owner }),
        ),
      ).toBe("facilities_camera_no_picture_yet");
      fakeStreams.setConnected((await inputOf(w.tenantId, cameraId)).inputRef, true);
      const polled = await facilities.streamCamera({ cameraId }, { authData: w.owner });
      expect(polled.setup).toBe("picture");
      const added = await facilities.addStreamCamera(
        { ...body, idempotencyKey: idem() },
        { authData: w.owner },
      );
      expect(added.setup).toBe("added");
      version = added.version;
      const list = await facilities.venueCameras(
        { venueId: w.resources.venue },
        { authData: w.owner },
      );
      const row = list.cameras.find((c) => c.id === cameraId);
      expect(row?.connection).toBe("own_stream");
      expect(row?.state).toBe("connected");
    });
  });

  describe("the consent gate on an own-stream camera", () => {
    let session = "";

    it("a session without recording on is never recorded", async () => {
      await soonSession(w, 120, { resourceIds: [w.resources.pitch1] });
      await regateAcademy(w.tenantId);
      const input = await inputOf(w.tenantId, cameraId);
      expect(input.armedEventId).toBeNull();
    });

    it("recording on but nobody checked in: held (unknown is never nobody)", async () => {
      session = await runningSession(w, w.resources.pitch1);
      await facilities.setSessionRecording(
        { eventId: session, idempotencyKey: idem(), on: true },
        { authData: w.owner },
      );
      await regateAcademy(w.tenantId);
      const input = await inputOf(w.tenantId, cameraId);
      expect(input.armedEventId).toBeNull();
      expect(fakeStreams.inputs.get(input.inputRef)?.recording).toBe(false);
    });

    it("every checked-in athlete may be filmed: armed, a window opens, the audit counts and names nobody", async () => {
      await mark(session, w.u10.athletes[0] ?? "");
      await regateAcademy(w.tenantId);
      const input = await inputOf(w.tenantId, cameraId);
      expect(input.armedEventId).toBe(session);
      expect(fakeStreams.inputs.get(input.inputRef)?.recording).toBe(true);
      const windows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(StreamWindowRow, { cameraId, stoppedAt: null }),
      );
      expect(windows.map((x) => [x.eventId, x.checkedIn])).toEqual([[session, 1]]);
      const armed = audited().find((e) => e.action === "camera.stream_armed");
      expect(armed?.changes).toEqual([
        { field: "checkedIn", after: 1, class: "internal" },
        { field: "connection", after: "own_stream", class: "internal" },
      ]);
      const list = await facilities.venueCameras(
        { venueId: w.resources.venue },
        { authData: w.owner },
      );
      expect(list.cameras.find((c) => c.id === cameraId)?.state).toBe("recording");
    });

    it("an athlete without consent checks in: stopped at once, the input switched off, the window closed", async () => {
      await mark(session, w.u10.athletes[1] ?? "");
      await regateAcademy(w.tenantId);
      const input = await inputOf(w.tenantId, cameraId);
      expect(input.armedEventId).toBeNull();
      expect(input.disabledAt).not.toBeNull();
      expect(fakeStreams.inputs.get(input.inputRef)).toMatchObject({
        enabled: false,
        recording: false,
      });
      const closed = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.findOneOrFail(StreamWindowRow, { cameraId, eventId: session }),
      );
      expect(closed.stopReason).toBe("consent_missing");
      const stop = audited().find((e) => e.action === "camera.stream_stopped");
      expect(stop?.changes).toEqual([
        { field: "reason", after: "consent_missing", class: "internal" },
        { field: "missing", after: 1, class: "internal" },
      ]);
    });

    it("consent given for the second athlete: armed again; withdrawn: the consent event alone stops it", async () => {
      await safety.setConsent(
        {
          idempotencyKey: idem(),
          athleteId: w.u10.athletes[1] ?? "",
          kind: "video",
          granted: true,
        },
        { authData: w.guardian },
      );
      await regateAcademy(w.tenantId, null, Date.now() + 31_000);
      expect((await inputOf(w.tenantId, cameraId)).armedEventId).toBe(session);
      await safety.setConsent(
        {
          idempotencyKey: idem(),
          athleteId: w.u10.athletes[1] ?? "",
          kind: "video",
          granted: false,
        },
        { authData: w.guardian },
      );
      await onConsentForCameras({
        version: 1,
        dedupeKey: idem(),
        tenantId: w.tenantId,
        athleteId: w.u10.athletes[1] ?? "",
        kind: "video",
        granted: false,
        occurredAt: new Date().toISOString(),
      });
      expect((await inputOf(w.tenantId, cameraId)).armedEventId).toBeNull();
    });

    it("an unrelated consent kind does not run the gate", async () => {
      const before = fakeStreams.calls.length;
      await onConsentForCameras({
        version: 1,
        dedupeKey: idem(),
        tenantId: w.tenantId,
        athleteId: w.u10.athletes[1] ?? "",
        kind: "marketing",
        granted: false,
        occurredAt: new Date().toISOString(),
      });
      expect(fakeStreams.calls.length).toBe(before);
    });

    it("a stop the provider refuses is tried again: the input stays armed in the rows until it succeeds", async () => {
      await safety.setConsent(
        {
          idempotencyKey: idem(),
          athleteId: w.u10.athletes[1] ?? "",
          kind: "video",
          granted: true,
        },
        { authData: w.guardian },
      );
      await regateAcademy(w.tenantId, null, Date.now() + 31_000);
      expect((await inputOf(w.tenantId, cameraId)).armedEventId).toBe(session);
      await setTenantFlag(w.tenantId, "venue.cameras", false);
      fakeStreams.failing.add("stop");
      const r = await regateAcademy(w.tenantId);
      expect(r.failed).toBeGreaterThan(0);
      expect((await inputOf(w.tenantId, cameraId)).armedEventId).toBe(session);
      fakeStreams.failing.delete("stop");
      await regateAcademy(w.tenantId);
      expect((await inputOf(w.tenantId, cameraId)).armedEventId).toBeNull();
      await setTenantFlag(w.tenantId, "venue.cameras", true);
    });
  });

  describe("a phone on a tripod", () => {
    let credential = "";
    let phoneId = "";
    let phoneVersion = 0;
    let session = "";

    it("only cameras.manage makes a phone code; it works once", async () => {
      expect(
        await code(
          facilities.createPhoneCode(
            { venueId: w.resources.venue, idempotencyKey: idem() },
            { authData: w.headCoach },
          ),
        ),
      ).toBe("permission_denied");
      const c = await facilities.createPhoneCode(
        { venueId: w.resources.venue, idempotencyKey: idem() },
        { authData: w.owner },
      );
      expect(c.code).toMatch(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/);
      expect(
        JSON.stringify(audited().find((e) => e.action === "camera.phone_code_created")),
      ).not.toContain(c.code.replace("-", ""));
      const p = await facilities.pairPhone({ code: c.code, name: "Coach phone" });
      expect(p.credential).toMatch(/^phn_[A-Za-z0-9_-]{43}$/);
      credential = p.credential;
      phoneId = p.cameraId;
      expect(await stable(facilities.pairPhone({ code: c.code }))).toBe(
        "facilities_phone_code_invalid",
      );
      const state = await facilities.phoneCode({ codeId: c.codeId }, { authData: w.owner });
      expect(state.state).toBe("paired");
      expect(state.cameraId).toBe(phoneId);
    });

    it("a newer code cancels the older; a cancelled code pairs nothing", async () => {
      const a = await facilities.createPhoneCode(
        { venueId: w.resources.venue, idempotencyKey: idem() },
        { authData: w.owner },
      );
      const b = await facilities.createPhoneCode(
        { venueId: w.resources.venue, idempotencyKey: idem() },
        { authData: w.owner },
      );
      expect(await stable(facilities.pairPhone({ code: a.code }))).toBe(
        "facilities_phone_code_invalid",
      );
      await facilities.cancelPhoneCode(
        { codeId: b.codeId, idempotencyKey: idem() },
        { authData: w.owner },
      );
      expect(await stable(facilities.pairPhone({ code: b.code }))).toBe(
        "facilities_phone_code_invalid",
      );
    });

    it("a wrong credential is refused; an unnamed phone can't record", async () => {
      expect(await stable(facilities.phoneState({ credential: `phn_${"x".repeat(43)}` }))).toBe(
        "facilities_phone_not_paired",
      );
      const s = await facilities.phoneState({ credential });
      expect(s.state).toBe("not_added");
      expect(s.ingest).toBeNull();
      expect(await stable(facilities.phoneRecord({ credential, on: true }))).toBe(
        "facilities_phone_no_session",
      );
    });

    it("named in the console (no picture needed), it records only after a coach presses Record", async () => {
      const cam = await facilities.streamCamera({ cameraId: phoneId }, { authData: w.owner });
      const added = await facilities.addStreamCamera(
        {
          cameraId: phoneId,
          idempotencyKey: idem(),
          version: cam.version,
          name: "Padel phone",
          spaceId: w.resources.pitch2,
        },
        { authData: w.owner },
      );
      phoneVersion = added.version;
      // A phone's key goes to the paired phone only, while it records: never shown in the console.
      expect(
        await code(
          facilities.showStreamKey(
            { cameraId: phoneId, idempotencyKey: idem(), replace: false },
            { authData: w.owner },
          ),
        ),
      ).toBe("not_found");
      session = await runningSession(w, w.resources.pitch2);
      await facilities.setSessionRecording(
        { eventId: session, idempotencyKey: idem(), on: true },
        { authData: w.owner },
      );
      await mark(session, w.u10.athletes[0] ?? "");
      await regateAcademy(w.tenantId);
      // The gate would arm, but nobody pressed Record: a phone does not follow the calendar.
      expect((await inputOf(w.tenantId, phoneId)).armedEventId).toBeNull();
      const ready = await facilities.phoneState({ credential });
      expect(ready.state).toBe("ready");
      expect(ready.ingest).toBeNull();
      const rec = await facilities.phoneRecord({ credential, on: true });
      expect(rec.state).toBe("recording");
      expect(rec.ingest?.rtmps?.url).toMatch(/^rtmps:\/\//);
      expect((await inputOf(w.tenantId, phoneId)).armedEventId).toBe(session);
    });

    it("Stop ends it at once; the press is audited with ids only", async () => {
      const stopped = await facilities.phoneRecord({ credential, on: false });
      expect(stopped.state).toBe("ready");
      expect(stopped.ingest).toBeNull();
      expect((await inputOf(w.tenantId, phoneId)).armedEventId).toBeNull();
      const line = audited().find((e) => e.action === "camera.phone_record_set");
      expect(JSON.stringify(line)).not.toContain(credential);
    });

    it("removed in the console: its credential is gone at once and its input retired", async () => {
      await facilities.removeVenueCamera(
        { cameraId: phoneId, idempotencyKey: idem(), version: phoneVersion },
        { authData: w.owner },
      );
      expect(await stable(facilities.phoneState({ credential }))).toBe(
        "facilities_phone_not_paired",
      );
      const keys = await withGlobal(await getOrm(), (em) =>
        em.execute<{ n: string }[]>(
          `SELECT count(*)::text AS n FROM recorder_keys WHERE kind = 'phone_credential'`,
        ),
      );
      expect(keys[0]?.n).toBe("0");
    });
  });

  describe("concurrent gate runs", () => {
    let poolSession = "";
    let side = { id: "", version: 0 };

    /** An own-stream camera through setup to "added" (its first picture, then its name and space). */
    async function addedStreamCamera(name: string, spaceId: string) {
      const made = await facilities.createStreamCamera(
        { venueId: w.resources.venue, idempotencyKey: idem(), name, spaceId },
        { authData: w.owner },
      );
      fakeStreams.setConnected((await inputOf(w.tenantId, made.id)).inputRef, true);
      await facilities.streamCamera({ cameraId: made.id }, { authData: w.owner });
      const added = await facilities.addStreamCamera(
        { cameraId: made.id, idempotencyKey: idem(), version: made.version, name, spaceId },
        { authData: w.owner },
      );
      return { id: made.id, version: added.version };
    }

    const cameraRow = async (id: string) =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.findOneOrFail(VenueCameraRow, { id }, { refresh: true }),
      );

    const hold: RecordingGateDecision = { arm: false, hold: "consent_missing", missing: 1 };

    it("the cron and an event at once open one window, never two", async () => {
      const own = await facilities.createStreamCamera(
        {
          venueId: w.resources.venue,
          idempotencyKey: idem(),
          name: "Pool deck",
          spaceId: w.resources.pool,
        },
        { authData: w.owner },
      );
      fakeStreams.setConnected((await inputOf(w.tenantId, own.id)).inputRef, true);
      await facilities.streamCamera({ cameraId: own.id }, { authData: w.owner });
      await facilities.addStreamCamera(
        {
          cameraId: own.id,
          idempotencyKey: idem(),
          version: own.version,
          name: "Pool deck",
          spaceId: w.resources.pool,
        },
        { authData: w.owner },
      );
      const s = await runningSession(w, w.resources.pool);
      poolSession = s;
      await facilities.setSessionRecording(
        { eventId: s, idempotencyKey: idem(), on: true },
        { authData: w.owner },
      );
      await mark(s, w.u10.athletes[0] ?? "");
      await Promise.all([regateAcademy(w.tenantId, own.id), regateAcademy(w.tenantId, own.id)]);
      const windows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(StreamWindowRow, { cameraId: own.id }),
      );
      expect(windows).toHaveLength(1);
    });

    it("an arm that loses to a resume never leaves the provider recording", async () => {
      side = await addedStreamCamera("Pool side", w.resources.pool);
      const cam = await cameraRow(side.id);
      // Whatever "Add the camera" decided, the input is now stopped, and switched off long enough for a resume.
      await applyGateStep(w.tenantId, fakeStreams, cam, {
        input: await inputOf(w.tenantId, side.id),
        decision: hold,
        sessionId: poolSession,
        now: Date.now(),
        urgent: false,
      });
      await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.nativeUpdate(
          StreamInputRow,
          { cameraId: side.id },
          { armedEventId: null, disabledAt: new Date(Date.now() - 60_000) },
        ),
      );
      // The cron reads the input, then consent (still given) ...
      const read = await inputOf(w.tenantId, side.id);
      // ... meanwhile the withdrawal's run (nothing to record) switches the input on again, unrecorded ...
      const resumed = await applyGateStep(w.tenantId, fakeStreams, cam, {
        input: await inputOf(w.tenantId, side.id),
        decision: hold,
        sessionId: poolSession,
        now: Date.now(),
        urgent: true,
      });
      expect(resumed.done).toBe("resume");
      // ... and the cron's arm, on the input it read before, holds: the provider is never armed behind the rows.
      const calls = fakeStreams.calls.length;
      const late = await applyGateStep(w.tenantId, fakeStreams, cam, {
        input: read,
        decision: { arm: true, sessionId: poolSession, checkedIn: 1 },
        sessionId: poolSession,
        now: Date.now(),
        urgent: false,
      });
      expect(late.done).toBe("keep");
      const after = await inputOf(w.tenantId, side.id);
      expect(after.armedEventId).toBeNull();
      expect(fakeStreams.inputs.get(after.inputRef)?.recording).toBe(false);
      expect(fakeStreams.calls.slice(calls).some((c) => c.op === "arm")).toBe(false);
      const open = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(StreamWindowRow, { cameraId: side.id, stoppedAt: null }),
      );
      expect(open).toHaveLength(0);
    });

    it("an urgent run that changes nothing still makes an arm decided on older reads hold; a fresh one arms", async () => {
      const cam = await cameraRow(side.id);
      const read = await inputOf(w.tenantId, side.id);
      const urgent = await applyGateStep(w.tenantId, fakeStreams, cam, {
        input: read,
        decision: hold,
        sessionId: poolSession,
        now: Date.now(),
        urgent: true,
      });
      expect(urgent.done).toBe("keep");
      expect((await inputOf(w.tenantId, side.id)).version).toBe(read.version + 1);
      const stale = await applyGateStep(w.tenantId, fakeStreams, cam, {
        input: read,
        decision: { arm: true, sessionId: poolSession, checkedIn: 1 },
        sessionId: poolSession,
        now: Date.now(),
        urgent: false,
      });
      expect(stale.done).toBe("keep");
      expect((await inputOf(w.tenantId, side.id)).armedEventId).toBeNull();
      const fresh = await applyGateStep(w.tenantId, fakeStreams, cam, {
        input: await inputOf(w.tenantId, side.id),
        decision: { arm: true, sessionId: poolSession, checkedIn: 1 },
        sessionId: poolSession,
        now: Date.now(),
        urgent: false,
      });
      expect(fresh.done).toBe("arm");
      const armed = await inputOf(w.tenantId, side.id);
      expect(armed.armedEventId).toBe(poolSession);
      expect(fakeStreams.inputs.get(armed.inputRef)?.recording).toBe(true);
    });

    it("an arm the provider takes while its answer fails is switched off; when that stop fails too, the next step sends it", async () => {
      const lane = await addedStreamCamera("Pool lane", w.resources.pool);
      const cam = await cameraRow(lane.id);
      const arm: RecordingGateDecision = { arm: true, sessionId: poolSession, checkedIn: 1 };
      const step = async (decision: RecordingGateDecision) =>
        applyGateStep(w.tenantId, fakeStreams, cam, {
          input: await inputOf(w.tenantId, lane.id),
          decision,
          sessionId: poolSession,
          now: Date.now(),
          urgent: false,
        });
      const openWindows = async () =>
        withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
          em.find(StreamWindowRow, { cameraId: lane.id, stoppedAt: null }),
        );
      /** An arm whose answer is lost and whose undo the provider refuses: it records behind the rows. */
      const armBehindTheRows = async () => {
        fakeStreams.failingAfter.add("arm");
        fakeStreams.failing.add("stop");
        try {
          await expect(step(arm)).rejects.toThrow("fake stream arm answer lost");
        } finally {
          fakeStreams.failingAfter.delete("arm");
          fakeStreams.failing.delete("stop");
        }
      };
      // Whatever "Add the camera" decided, the input starts with nothing armed.
      await step(hold);
      const ref = (await inputOf(w.tenantId, lane.id)).inputRef;

      // The arm reaches the provider but its answer is lost: the rows roll back and the undo switches it off at once.
      fakeStreams.failingAfter.add("arm");
      try {
        await expect(step(arm)).rejects.toThrow("fake stream arm answer lost");
      } finally {
        fakeStreams.failingAfter.delete("arm");
      }
      const undone = await inputOf(w.tenantId, lane.id);
      expect(undone.armedEventId).toBeNull();
      expect(undone.stopOwedAt).toBeNull();
      expect(undone.disabledAt).not.toBeNull();
      expect(fakeStreams.inputs.get(ref)).toMatchObject({ enabled: false, recording: false });
      expect(await openWindows()).toHaveLength(0);

      // Again, and the undo's stop fails too: the provider records with nothing armed in the rows, and the stop is owed.
      await armBehindTheRows();
      const owed = await inputOf(w.tenantId, lane.id);
      expect(owed.armedEventId).toBeNull();
      expect(owed.stopOwedAt).not.toBeNull();
      expect(fakeStreams.inputs.get(ref)?.recording).toBe(true);
      // The next decision holds (a child without consent checks in): a hold alone would keep and never call the
      // provider, but the owed stop goes first and the recording ends.
      const paid = await step(hold);
      expect(paid).toMatchObject({ done: "stop", eventId: "", reason: "stop_owed" });
      const after = await inputOf(w.tenantId, lane.id);
      expect(after.stopOwedAt).toBeNull();
      expect(after.armedEventId).toBeNull();
      expect(fakeStreams.inputs.get(ref)).toMatchObject({ enabled: false, recording: false });
      expect(await openWindows()).toHaveLength(0);

      // An owed stop goes before an arm too, and the gate's run audits it (the camera only, no session).
      await armBehindTheRows();
      expect((await step(arm)).done).toBe("stop");
      expect(fakeStreams.inputs.get(ref)?.recording).toBe(false);
      await armBehindTheRows();
      spy.mockClear();
      await regateAcademy(w.tenantId, lane.id);
      const stopped = audited().find(
        (e) => e.action === "camera.stream_stopped" && e.target.id === lane.id,
      );
      expect(stopped?.changes[0]).toEqual({
        field: "reason",
        after: "stop_owed",
        class: "internal",
      });
      // The camera only: the audit kit writes an absent target field as null (lib/kit/audit.ts).
      expect(stopped?.target.eventId).toBeNull();
      expect((await inputOf(w.tenantId, lane.id)).stopOwedAt).toBeNull();
      expect(fakeStreams.inputs.get(ref)?.recording).toBe(false);
      // Once nothing is owed, a step on fresh reads arms as usual.
      expect((await step(arm)).done).toBe("arm");
      expect(fakeStreams.inputs.get(ref)?.recording).toBe(true);
      await step(hold);
    });

    it("an arm is written ahead: when the rows, the undo's own write and its stop all fail, the next step still stops it", async () => {
      const net = await addedStreamCamera("Pool net", w.resources.pool);
      const cam = await cameraRow(net.id);
      const arm: RecordingGateDecision = { arm: true, sessionId: poolSession, checkedIn: 1 };
      const step = async (decision: RecordingGateDecision) =>
        applyGateStep(w.tenantId, fakeStreams, cam, {
          input: await inputOf(w.tenantId, net.id),
          decision,
          sessionId: poolSession,
          now: Date.now(),
          urgent: false,
        });
      const intents = async () =>
        withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
          em.find(StreamArmIntentRow, { cameraId: net.id }),
        );
      await step(hold);
      const input = await inputOf(w.tenantId, net.id);

      // A clean arm: the marker is committed before the provider hears of it, and gone with the arm in the rows.
      const seen: number[] = [];
      fakeStreams.afterArm = async () => {
        seen.push((await intents()).length);
      };
      try {
        expect((await step(arm)).done).toBe("arm");
      } finally {
        fakeStreams.afterArm = null;
      }
      expect(seen).toEqual([1]);
      expect(await intents()).toHaveLength(0);
      expect((await inputOf(w.tenantId, net.id)).armedEventId).toBe(poolSession);
      await step(hold);
      expect(fakeStreams.inputs.get(input.inputRef)?.recording).toBe(false);

      // The triple fault: the provider takes the arm, then the rows' write fails (the database answer is lost) ...
      fakeStreams.afterArm = async () => {
        throw new Error("database answer lost");
      };
      // ... and the undo's stop fails too.
      fakeStreams.failing.add("stop");
      try {
        await expect(step(arm)).rejects.toThrow("database answer lost");
      } finally {
        fakeStreams.afterArm = null;
        fakeStreams.failing.delete("stop");
      }
      const behind = await inputOf(w.tenantId, net.id);
      expect(behind.armedEventId).toBeNull();
      expect(fakeStreams.inputs.get(input.inputRef)?.recording).toBe(true);
      // The undo's own debt write went down with the database: only the marker written ahead is left ...
      await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.nativeUpdate(StreamInputRow, { id: input.id }, { stopOwedAt: null }),
      );
      expect((await intents()).map((i) => [i.inputRef, i.eventId])).toEqual([
        [input.inputRef, poolSession],
      ]);
      // ... and it is enough: the next step (a hold, which alone would keep) sends the stop first and pays the marker.
      const paid = await step(hold);
      expect(paid).toMatchObject({ done: "stop", eventId: "", reason: "stop_owed" });
      expect(fakeStreams.inputs.get(input.inputRef)).toMatchObject({
        enabled: false,
        recording: false,
      });
      expect(await intents()).toHaveLength(0);
      const open = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(StreamWindowRow, { cameraId: net.id, stoppedAt: null }),
      );
      expect(open).toHaveLength(0);

      // A marker a crashed step left behind (its process died after the provider took the arm) is owed the same way.
      const calls = fakeStreams.calls.length;
      await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
        em.create(StreamArmIntentRow, {
          id: input.id,
          tenantId: w.tenantId,
          cameraId: net.id,
          inputRef: input.inputRef,
          eventId: poolSession,
          writtenAt: new Date(),
        });
        await em.flush();
      });
      // The step stops instead of arming, and sends no arm; then a fresh step arms as usual.
      expect((await step(arm)).done).toBe("stop");
      expect(fakeStreams.calls.slice(calls).some((c) => c.op === "arm")).toBe(false);
      expect((await step(arm)).done).toBe("arm");
      expect(await intents()).toHaveLength(0);
      await step(hold);
    });

    it("a burst of urgent runs at arm time, more than the gate's pool holds, all finish: one arm, the pool never wedges", async () => {
      const burst = await addedStreamCamera("Pool start", w.resources.pool);
      const cam = await cameraRow(burst.id);
      const arm: RecordingGateDecision = { arm: true, sessionId: poolSession, checkedIn: 1 };
      const step = async (decision: RecordingGateDecision) =>
        applyGateStep(w.tenantId, fakeStreams, cam, {
          input: await inputOf(w.tenantId, burst.id),
          decision,
          sessionId: poolSession,
          now: Date.now(),
          urgent: true,
        });
      // Whatever "Add the camera" decided, the input starts with nothing armed.
      await step(hold);
      // A register marked for more athletes than the gate's pool has connections, at session start: every run read the
      // input before its gate reads (one version) and decided to arm.
      const read = await inputOf(w.tenantId, burst.id);
      const runs = ((await getOrm()).config.get("pool").max ?? 10) + 2;
      // The provider answers the arm slowly, so every other run queues on the input's row lock (each holding one of the
      // gate's pooled connections, the rest waiting for one) while the lock holder commits its write-ahead marker.
      fakeStreams.afterArm = () => new Promise((resolve) => setTimeout(resolve, 1_500));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const wedged = new Promise<"wedged">((resolve) => {
        timer = setTimeout(() => resolve("wedged"), 45_000);
      });
      const now = Date.now();
      try {
        const done = await Promise.race([
          Promise.allSettled(
            Array.from({ length: runs }, () =>
              applyGateStep(w.tenantId, fakeStreams, cam, {
                input: read,
                decision: arm,
                sessionId: poolSession,
                now,
                urgent: true,
              }),
            ),
          ),
          wedged,
        ]);
        if (done === "wedged")
          throw new Error("the gate's pool wedged under a burst of urgent runs");
        const outcomes = done.map((r) => (r.status === "fulfilled" ? r.value.done : "failed"));
        // One run holds the lock and arms; every other one finds it armed for the same session and keeps.
        expect(outcomes.filter((o) => o === "arm")).toHaveLength(1);
        expect(outcomes.filter((o) => o === "keep")).toHaveLength(runs - 1);
      } finally {
        clearTimeout(timer);
        fakeStreams.afterArm = null;
      }
      const armed = await inputOf(w.tenantId, burst.id);
      expect(armed.armedEventId).toBe(poolSession);
      expect(armed.version).toBe(read.version + runs);
      expect(fakeStreams.inputs.get(armed.inputRef)?.recording).toBe(true);
      const intents = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(StreamArmIntentRow, { cameraId: burst.id }),
      );
      expect(intents).toHaveLength(0);
      // The gate's pool is free again: a consent withdrawn now still stops the camera at once.
      expect((await step(hold)).done).toBe("stop");
      expect(fakeStreams.inputs.get(armed.inputRef)?.recording).toBe(false);
    }, 90_000);

    it("removed while the provider refuses the stop: nothing is retired unstopped, the gate stops it later", async () => {
      const ref = (await inputOf(w.tenantId, side.id)).inputRef;
      const retired = async () =>
        withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
          em.find(StreamRetiredRow, { cameraId: side.id }),
        );
      const inputRow = async () =>
        withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
          em.findOne(StreamInputRow, { cameraId: side.id }, { refresh: true }),
        );
      fakeStreams.failing.add("stop");
      try {
        const out = await facilities.removeVenueCamera(
          { cameraId: side.id, idempotencyKey: idem(), version: side.version },
          { authData: w.owner },
        );
        expect(out.removed).toBe(true);
        // The stop is owed: the input stays armed in the rows, nothing is retired, and every run tries again.
        expect((await inputRow())?.armedEventId).toBe(poolSession);
        expect(await retired()).toHaveLength(0);
        const r = await regateAcademy(w.tenantId);
        expect(r.failed).toBeGreaterThan(0);
        expect((await inputRow())?.armedEventId).toBe(poolSession);
      } finally {
        fakeStreams.failing.delete("stop");
      }
      await regateAcademy(w.tenantId);
      expect(await inputRow()).toBeNull();
      expect((await retired()).map((x) => x.reason)).toEqual(["removed"]);
      expect(fakeStreams.inputs.get(ref)).toMatchObject({ enabled: false, recording: false });
      const windows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(StreamWindowRow, { cameraId: side.id }, { orderBy: { armedAt: "desc" } }),
      );
      expect(windows.every((x) => x.stoppedAt !== null)).toBe(true);
      expect(windows[0]?.stopReason).toBe("removed");
    });
  });

  describe("the Vision home, tidying and erasure", () => {
    it("the overview counts cameras, says who may add a stream and names nobody", async () => {
      const o = await facilities.camerasOverview({ authData: w.owner });
      expect(o.canAdd).toBe(true);
      expect(o.streamsAvailable).toBe(true);
      expect(o.cameras).toBeGreaterThanOrEqual(1);
      expect(o.health.find((h) => h.cameraId === cameraId)?.connection).toBe("own_stream");
      expect(await code(facilities.camerasOverview({ authData: w.headCoach }))).toBe(
        "permission_denied",
      );
      // A branch manager sees camera health only: no "Add a stream".
      expect((await facilities.camerasOverview({ authData: branchManager })).canAdd).toBe(false);
      const otherView = await facilities.camerasOverview({ authData: other.owner });
      expect(otherView.health.some((h) => h.cameraId === cameraId)).toBe(false);
    });

    it("a draft nobody finished is removed after a day with its input", async () => {
      const d = await facilities.createStreamCamera(
        {
          venueId: w.resources.venue,
          idempotencyKey: idem(),
          name: "Forgotten",
          spaceId: w.resources.pitch1,
        },
        { authData: w.owner },
      );
      const ref = (await inputOf(w.tenantId, d.id)).inputRef;
      const r = await streamRetentionFor(w.tenantId, new Date(Date.now() + 25 * 3_600_000));
      expect(r.draftsRemoved).toBeGreaterThanOrEqual(1);
      expect(fakeStreams.inputs.has(ref)).toBe(false);
      const row = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.findOneOrFail(VenueCameraRow, { id: d.id }, { refresh: true }),
      );
      expect(row.removedAt).not.toBeNull();
    });

    it("recordings older than 30 days go; a retired input goes after 30 days", async () => {
      const ref = (await inputOf(w.tenantId, cameraId)).inputRef;
      fakeStreams.addRecording(ref, new Date(Date.now() - 31 * 86_400_000));
      fakeStreams.addRecording(ref, new Date());
      const r = await streamRetentionFor(w.tenantId, new Date(Date.now() + 31 * 86_400_000));
      expect(r.recordingsPurged).toBeGreaterThanOrEqual(1);
      expect(r.retiredDeleted).toBeGreaterThanOrEqual(1);
    });

    it("tenant erasure deletes every input at the provider before the rows go", async () => {
      const refs = [
        ...(await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
          em.find(StreamInputRow, {}),
        )),
      ].map((i) => i.inputRef);
      expect(refs.length).toBeGreaterThan(0);
      await onTenantErasure({
        version: 1,
        dedupeKey: idem(),
        tenantId: w.tenantId,
        kind: "due",
        source: "operator",
        eraseAfter: new Date().toISOString(),
        occurredAt: new Date().toISOString(),
      });
      for (const ref of refs) expect(fakeStreams.inputs.has(ref)).toBe(false);
    });
  });
});
