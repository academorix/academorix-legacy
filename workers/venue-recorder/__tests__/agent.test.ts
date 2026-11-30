import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, it } from "node:test";

import { Agent, SEGMENT_MAX_SECONDS } from "../src/agent.ts";
import type { CloudWindow, ReportAnswer } from "../src/cloud.ts";
import type { FoundCamera } from "../src/onvif.ts";
import { RingBuffer } from "../src/ring-buffer.ts";
import { FakeCapturer, FakeClock, FakeCloud } from "./fakes.ts";

/*
 * The recorder's loop (ACA-2832) against fakes: it records only windows it holds a lease for, stops the moment the
 * lease goes, keeps recording under a held lease while offline, buffers and catches up when the internet is back,
 * deletes a file the server discards, keeps one it must ask about later, and stops and deletes its whole buffer when
 * Academorix says it is not paired any more.
 */

const T0 = Date.parse("2026-11-12T14:00:00.000Z");
const MIN = 60_000;
const KEY = "d".repeat(64);
const iso = (ms: number) => new Date(ms).toISOString();

const cam: FoundCamera = {
  deviceKey: KEY,
  endpoint: "urn:uuid:1",
  xaddr: "http://192.168.1.20/onvif/device_service",
  manufacturer: "Acme",
  model: "IPC-1",
};

function window(over: Partial<CloudWindow> = {}): CloudWindow {
  return {
    cameraId: "vcm_1",
    sessionId: "evt_1",
    startsAt: iso(T0),
    endsAt: iso(T0 + 60 * MIN),
    leaseId: "rcl_1",
    leaseValidUntil: iso(T0 + 62 * MIN),
    hold: null,
    ...over,
  };
}

function report(windows: CloudWindow[], switchedOn = true): ReportAnswer {
  return {
    serverTime: iso(T0),
    pollSeconds: 30,
    venueName: "Sports Park",
    switchedOn,
    cameras: [{ cameraId: "vcm_1", deviceKey: KEY, name: "Pitch 1 north" }],
    windows,
  };
}

let clock: FakeClock;
let cloud: FakeCloud;
let capturer: FakeCapturer;
let buffer: RingBuffer;
let agent: Agent;
let events: { event: string; fields: Record<string, string | number | boolean> }[];
let n = 0;

async function setup(answer: ReportAnswer): Promise<void> {
  clock = new FakeClock(T0 + MIN);
  cloud = new FakeCloud(answer);
  capturer = new FakeCapturer();
  buffer = new RingBuffer(mkdtempSync(join(tmpdir(), "rec-agent-")), 50_000_000_000);
  await buffer.open();
  events = [];
  agent = new Agent({
    cloud,
    capturer,
    buffer,
    credential: `rec_${"a".repeat(43)}`,
    discover: () => Promise.resolve([cam]),
    streamUrl: () => Promise.resolve("rtsp://admin:secret@192.168.1.20/stream1"),
    clock: () => clock.now,
    newId: () => `seg${n++}`,
    softwareVersion: "1.0.0",
    log: (event, fields = {}) => events.push({ event, fields }),
  });
}

describe("recording needs a lease", () => {
  beforeEach(() => {
    n = 0;
  });

  it("a window with a lease records the camera, in segments of at most 15 minutes", async () => {
    await setup(report([window()]));
    await agent.tick();
    assert.equal(capturer.started.length, 1);
    assert.equal(capturer.started[0]?.seconds, SEGMENT_MAX_SECONDS);
    assert.deepEqual([...agent.recording()], [["vcm_1", "evt_1"]]);
    // The box told Academorix what it found: a hash, a make and a model, never an address.
    assert.deepEqual(cloud.reports[0]?.found, [
      { deviceKey: KEY, manufacturer: "Acme", model: "IPC-1" },
    ]);
    assert.ok(!JSON.stringify(cloud.reports).includes("192.168"));
  });

  it("a window the gate holds (no lease) is never recorded", async () => {
    await setup(
      report([
        window({ leaseId: null, leaseValidUntil: null, hold: "consent_missing" }),
        window({
          sessionId: "evt_2",
          leaseId: null,
          leaseValidUntil: null,
          hold: "upcoming",
          startsAt: iso(T0 + 120 * MIN),
          endsAt: iso(T0 + 180 * MIN),
        }),
      ]),
    );
    await agent.tick();
    assert.equal(capturer.started.length, 0);
  });

  it("switched off on the server: nothing records, even with a lease in the answer", async () => {
    await setup(report([window()], false));
    await agent.tick();
    assert.equal(capturer.started.length, 0);
  });

  it("online, the lease goes (a child without consent checked in): the capture stops at once", async () => {
    await setup(report([window()]));
    await agent.tick();
    assert.equal(capturer.live.size, 1);
    cloud.answer = report([
      window({ leaseId: null, leaseValidUntil: null, hold: "consent_missing" }),
    ]);
    clock.advance(31_000);
    await agent.tick();
    assert.equal(capturer.live.size, 0);
    assert.ok(events.some((e) => e.event === "capture.stopped" && e.fields.why === "no_lease"));
  });

  it("the camera login and stream address never reach the log", async () => {
    await setup(report([window()]));
    await agent.tick();
    assert.ok(!JSON.stringify(events).includes("secret"));
    assert.ok(!JSON.stringify(events).includes("rtsp://"));
  });
});

describe("offline-first", () => {
  beforeEach(() => {
    n = 0;
  });

  it("keeps recording under a held lease while offline, then uploads everything oldest first", async () => {
    await setup(report([window()]));
    await agent.tick(); // online: lease held, segment 1 starts
    cloud.down = true;
    clock.advance(15 * MIN);
    capturer.endAll(); // segment 1 reached its length
    await agent.tick(); // offline: segment 1 closed, segment 2 starts under the held lease
    assert.equal(agent.online, false);
    assert.equal(capturer.started.length, 2);
    clock.advance(15 * MIN);
    capturer.endAll();
    await agent.tick(); // segment 3, still offline
    assert.equal(capturer.started.length, 3);
    assert.equal(buffer.pending().length, 2);
    assert.equal(cloud.announced.length, 0);
    // Back online.
    cloud.down = false;
    clock.advance(31_000);
    await agent.tick();
    await agent.settle();
    clock.advance(1000);
    await agent.tick();
    await agent.settle();
    assert.deepEqual(
      cloud.announced.map((a) => a.startedAt),
      [iso(T0 + MIN), iso(T0 + 16 * MIN)],
    );
    assert.equal(cloud.uploadedFiles.length, 2);
    assert.equal(buffer.pending().length, 0);
    assert.ok(buffer.all().filter((s) => s.status === "uploaded").length >= 2);
  });

  it("offline, a capture stops at its lease's end and nothing new starts after it", async () => {
    await setup(report([window({ leaseValidUntil: iso(T0 + 10 * MIN) })]));
    await agent.tick();
    cloud.down = true;
    clock.advance(10 * MIN);
    await agent.tick();
    assert.equal(capturer.live.size, 0);
    await agent.tick();
    assert.equal(capturer.started.length, 1);
  });

  it("a window that never had a lease is not started offline", async () => {
    await setup(report([window({ leaseId: null, leaseValidUntil: null, hold: "unknown" })]));
    await agent.tick();
    cloud.down = true;
    clock.advance(31_000);
    await agent.tick();
    assert.equal(capturer.started.length, 0);
  });

  it("a discarded file is deleted from the box; a 'later' file stays and waits", async () => {
    await setup(report([window()]));
    await agent.tick();
    clock.advance(5 * MIN);
    capturer.endAll();
    await agent.tick();
    await agent.settle();
    // The first file was uploaded at that tick; make the next two answers discard and later.
    cloud.answer = report([]);
    cloud.decide = () => ({
      recordingId: "vcr_x",
      decision: "discard",
      reason: "consent_missing",
      upload: null,
      retryAfterSeconds: null,
    });
    clock.advance(1000);
    capturer.endAll();
    await agent.tick();
    await agent.settle();
    const discarded = buffer.all().find((s) => s.id === "seg1");
    assert.equal(discarded, undefined);
    assert.equal(existsSync(join(buffer.dir, "seg1.mp4")), false);
  });

  it("a 'later' answer keeps the file with a time to ask again", async () => {
    await setup(
      report([window({ endsAt: iso(T0 + 4 * MIN), leaseValidUntil: iso(T0 + 4 * MIN) })]),
    );
    cloud.decide = () => ({
      recordingId: null,
      decision: "later",
      reason: "switched_off",
      upload: null,
      retryAfterSeconds: 300,
    });
    await agent.tick();
    clock.advance(3 * MIN);
    capturer.endAll();
    await agent.tick();
    await agent.settle();
    const kept = buffer.pending();
    assert.equal(kept.length, 1);
    assert.ok(kept[0]?.nextAttemptAt);
    assert.equal(Date.parse(kept[0]?.nextAttemptAt ?? ""), clock.now + 300_000);
  });
});

describe("unpaired", () => {
  beforeEach(() => {
    n = 0;
  });

  it("Academorix says the box is not paired any more: every capture stops and nothing more is sent", async () => {
    await setup(report([window()]));
    await agent.tick();
    cloud.unpaired = true;
    clock.advance(31_000);
    await agent.tick();
    assert.equal(agent.paired, false);
    assert.equal(capturer.live.size, 0);
    const before = cloud.reports.length;
    clock.advance(31_000);
    await agent.tick();
    assert.equal(cloud.reports.length, before);
  });

  it("unpaired (a lost or stolen box): every file in the buffer is deleted, waiting ones too", async () => {
    await setup(report([window()]));
    await agent.tick(); // segment 1 starts
    cloud.down = true;
    clock.advance(15 * MIN);
    capturer.endAll();
    await agent.tick(); // offline: segment 1 waits in the buffer, segment 2 records
    assert.equal(buffer.pending().length, 1);
    assert.equal(existsSync(join(buffer.dir, "seg0.mp4")), true);
    cloud.down = false;
    cloud.unpaired = true;
    clock.advance(31_000);
    await agent.tick();
    assert.equal(agent.paired, false);
    assert.equal(agent.forgotten, true);
    assert.equal(capturer.live.size, 0);
    assert.equal(buffer.all().length, 0);
    assert.deepEqual(
      readdirSync(buffer.dir).filter((f) => f.endsWith(".mp4")),
      [],
    );
    assert.deepEqual(
      events.filter((e) => e.event === "buffer.purged").map((e) => e.fields.files),
      [2],
    );
    // Nothing was sent after the refusal, and forgetting again does nothing more.
    assert.equal(cloud.announced.length, 0);
    await agent.forget();
    assert.equal(events.filter((e) => e.event === "buffer.purged").length, 1);
  });

  it("refused while uploading (unpaired between two polls): the next tick deletes the buffer", async () => {
    await setup(
      report([window({ endsAt: iso(T0 + 4 * MIN), leaseValidUntil: iso(T0 + 4 * MIN) })]),
    );
    await agent.tick();
    clock.advance(3 * MIN);
    capturer.endAll();
    cloud.decide = () => {
      cloud.unpaired = true;
      return {
        recordingId: "vcr_x",
        decision: "upload",
        reason: null,
        upload: {
          fileId: "fil_1",
          uploadId: "u",
          partSize: 1024,
          parts: [{ partNumber: 1, url: "https://store.example/p1", sizeBytes: 1024 }],
          expiresAt: "",
        },
        retryAfterSeconds: null,
      };
    };
    await agent.tick();
    await agent.settle();
    assert.equal(agent.paired, false);
    await agent.tick();
    assert.equal(agent.forgotten, true);
    assert.equal(buffer.all().length, 0);
  });

  it("forget does nothing while the box is still paired", async () => {
    await setup(report([window()]));
    await agent.tick();
    await agent.forget();
    assert.equal(agent.forgotten, false);
    assert.equal(buffer.all().length, 1);
  });

  it("the video storage refusing a link (401) is not 'unpaired': the file stays and is tried again", async () => {
    await setup(
      report([window({ endsAt: iso(T0 + 4 * MIN), leaseValidUntil: iso(T0 + 4 * MIN) })]),
    );
    cloud.storageRefuses = 401;
    await agent.tick();
    clock.advance(3 * MIN);
    capturer.endAll();
    await agent.tick();
    await agent.settle();
    assert.equal(agent.paired, true);
    assert.equal(agent.forgotten, false);
    const kept = buffer.pending();
    assert.equal(kept.length, 1);
    assert.equal(kept[0]?.attempts, 1);
    assert.ok(events.some((e) => e.event === "upload.failed"));
  });
});
