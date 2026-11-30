import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { RETENTION_MS, RingBuffer } from "../src/ring-buffer.ts";

/*
 * The box's ring buffer (ACA-2832): files survive a restart, nothing stays 30 days, uploaded files go first, and an
 * unpaired box deletes everything.
 */

const T0 = Date.parse("2026-11-12T14:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

async function fresh(capacity = 10_000) {
  const b = new RingBuffer(mkdtempSync(join(tmpdir(), "rec-buf-")), capacity);
  await b.open();
  return b;
}

async function file(b: RingBuffer, id: string, startedAt: number, bytes: number) {
  const seg = await b.begin({
    id,
    cameraId: "vcm_1",
    sessionId: "evt_1",
    leaseId: "rcl_1",
    startedAt: iso(startedAt),
  });
  writeFileSync(seg.file, Buffer.alloc(bytes, 1));
  return b.finish(id, iso(startedAt + 60_000));
}

describe("ring buffer", () => {
  it("a closed file has its size and SHA-256; an empty one is dropped", async () => {
    const b = await fresh();
    const seg = await file(b, "a", T0, 100);
    assert.equal(seg?.sizeBytes, 100);
    assert.equal(seg?.sha256, createHash("sha256").update(Buffer.alloc(100, 1)).digest("hex"));
    assert.equal(seg?.status, "ready");
    const empty = await b.begin({
      id: "e",
      cameraId: "vcm_1",
      sessionId: "evt_1",
      leaseId: "rcl_1",
      startedAt: iso(T0),
    });
    assert.equal(await b.finish(empty.id, iso(T0 + 1000)), null);
    assert.deepEqual(
      b.all().map((s) => s.id),
      ["a"],
    );
  });

  it("survives a restart: a file left recording by a power cut is closed and kept", async () => {
    const b = await fresh();
    const seg = await b.begin({
      id: "cut",
      cameraId: "vcm_1",
      sessionId: "evt_1",
      leaseId: "rcl_1",
      startedAt: iso(T0),
    });
    writeFileSync(seg.file, Buffer.alloc(50, 2));
    const again = new RingBuffer(b.dir, 10_000);
    await again.open();
    assert.equal(again.pending()[0]?.id, "cut");
    assert.equal(again.pending()[0]?.sizeBytes, 50);
  });

  it("nothing stays longer than 30 days, uploaded or not (a waiting one counts as lost)", async () => {
    const b = await fresh();
    await file(b, "old", T0, 10);
    await file(b, "new", T0 + 86_400_000, 10);
    const gone = await b.enforce(T0 + RETENTION_MS + 1);
    assert.deepEqual(gone, ["old"]);
    assert.equal(b.lostFiles, 1);
    assert.equal(existsSync(join(b.dir, "old.mp4")), false);
  });

  it("over capacity, the oldest uploaded files go first, then the oldest waiting one", async () => {
    const b = await fresh(300);
    await file(b, "u1", T0, 100);
    await file(b, "w1", T0 + 1000, 100);
    await file(b, "u2", T0 + 2000, 100);
    await b.update("u1", { status: "uploaded" });
    await b.update("u2", { status: "uploaded" });
    await file(b, "w2", T0 + 3000, 100);
    assert.deepEqual(await b.enforce(T0 + 4000), ["u1"]);
    await file(b, "w3", T0 + 5000, 150);
    assert.deepEqual(await b.enforce(T0 + 6000), ["u2", "w1"]);
    assert.equal(b.lostFiles, 1);
    assert.deepEqual(
      b.pending().map((s) => s.id),
      ["w2", "w3"],
    );
  });

  it("a file still recording is never removed", async () => {
    const b = await fresh(10);
    const seg = await b.begin({
      id: "live",
      cameraId: "vcm_1",
      sessionId: "evt_1",
      leaseId: "rcl_1",
      startedAt: iso(T0),
    });
    writeFileSync(seg.file, Buffer.alloc(100, 3));
    assert.deepEqual(await b.enforce(T0 + RETENTION_MS + 1), []);
  });

  it("purge deletes every file (waiting, uploaded, still recording, left outside the index)", async () => {
    const b = await fresh(1_000_000);
    await file(b, "waiting", T0, 100);
    await file(b, "sent", T0 + 60_000, 100);
    await b.update("sent", { status: "uploaded" });
    const live = await b.begin({
      id: "live",
      cameraId: "vcm_1",
      sessionId: "evt_1",
      leaseId: "rcl_1",
      startedAt: iso(T0 + 120_000),
    });
    writeFileSync(live.file, Buffer.alloc(100, 3));
    writeFileSync(join(b.dir, "orphan.mp4"), Buffer.alloc(10, 4));
    assert.equal(await b.purge(), 4);
    assert.equal(b.all().length, 0);
    assert.deepEqual(
      readdirSync(b.dir).filter((f) => f.endsWith(".mp4")),
      [],
    );
    // The index on disk is empty too: a restart finds nothing.
    const again = new RingBuffer(b.dir, 1_000_000);
    await again.open();
    assert.equal(again.all().length, 0);
  });
});
