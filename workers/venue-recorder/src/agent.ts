import type { Capture, Capturer } from "./capture.ts";
import { CloudError, type Cloud, type CloudWindow, type ReportAnswer } from "./cloud.ts";
import type { FoundCamera } from "./onvif.ts";
import type { RingBuffer, Segment } from "./ring-buffer.ts";

/*
 * The recorder's loop (ACA-2832, offline-first). Each tick:
 *   1. now and then, find the cameras on the network (ONVIF);
 *   2. every poll interval, report to Academorix and get the cameras and the windows (outbound HTTPS);
 *   3. record: a camera records a window only while the box holds an ARM LEASE for it (the server's consent gate
 *      armed it). Online, a window without a lease stops its capture at once. Offline, a capture started under a
 *      lease goes on, in segments, until the lease's end; a window that never had a lease is never started;
 *   4. upload: one file at a time, oldest first, in the background: Academorix decides each file again (upload,
 *      stored, discard: delete it, later: keep it and ask again); a network error backs off and the file waits;
 *   5. keep the buffer inside its bounds (30 days, capacity).
 * When Academorix answers that the box is not paired any more (a 401 from Academorix itself, never from the storage),
 * the box stops and forgets: every capture ends and every file in the buffer is deleted (`forget`).
 * Nothing here listens for a connection. The tests drive it with a fake cloud, capturer, clock and discovery.
 */

/** A file is at most 15 minutes (the server's limit too). */
export const SEGMENT_MAX_SECONDS = 15 * 60;
/** A window counts as running this early (camera clocks drift; the server allows the same slack). */
export const START_SLACK_MS = 2 * 60_000;
/** How often the network is searched for cameras. */
export const DISCOVER_EVERY_MS = 5 * 60_000;
/** How often an idle camera is checked for a picture. */
export const PROBE_EVERY_MS = 2 * 60_000;
/** The longest wait before a failed upload is tried again. */
export const BACKOFF_MAX_MS = 30 * 60_000;

export interface AgentDeps {
  cloud: Cloud;
  capturer: Capturer;
  buffer: RingBuffer;
  credential: string;
  discover: () => Promise<FoundCamera[]>;
  /** The RTSP address for a found camera (ONVIF or the installer's config); kept on the box only. */
  streamUrl: (cam: FoundCamera) => Promise<string | null>;
  clock: () => number;
  newId: () => string;
  softwareVersion: string;
  /** Plain events for the box's log: ids and words only, never an address, a login or the credential. */
  log: (event: string, fields?: Record<string, string | number | boolean>) => void;
}

interface Running {
  cameraId: string;
  sessionId: string;
  leaseId: string;
  leaseValidUntil: number;
  segmentId: string;
  capture: Capture;
  settled: boolean;
}

export class Agent {
  private readonly d: AgentDeps;
  /**
   * False once Academorix says the box is not paired any more (unpaired in the console): everything stops, and the
   * box forgets: `forget()` deletes every file in the buffer, then `main.ts` deletes the pairing so the Pair screen
   * comes back. A lost or stolen box that is unpaired keeps no video at all.
   */
  paired = true;
  /** True once `forget()` has deleted the buffer. */
  forgotten = false;
  online = false;
  lastReport: ReportAnswer | null = null;
  private nextPollAt = 0;
  private nextDiscoverAt = 0;
  private found = new Map<string, FoundCamera>();
  private urls = new Map<string, string>();
  private pictures = new Map<string, { picture: boolean; at: number }>();
  private running = new Map<string, Running>();
  private uploading: Promise<void> | null = null;

  constructor(deps: AgentDeps) {
    this.d = deps;
  }

  /** The cameras being recorded now (camera id → session id), for the tests and the box's status screen. */
  recording(): Map<string, string> {
    return new Map([...this.running.values()].map((r) => [r.cameraId, r.sessionId]));
  }

  /** Wait for the background upload to finish (the tests; a clean shutdown). */
  async settle(): Promise<void> {
    while (this.uploading) await this.uploading;
  }

  /** Stop every capture (shutdown, or not paired any more); their files stay in the buffer. */
  async stopAll(): Promise<void> {
    for (const r of this.running.values()) r.capture.stop();
    await Promise.all([...this.running.values()].map((r) => r.capture.done));
    await this.collectFinished(true);
  }

  /**
   * Not paired any more: stop every capture, let a running upload end, and delete every file in the buffer (none of
   * them can be uploaded now; see `RingBuffer.purge`). Safe to call again; does nothing while still paired.
   */
  async forget(): Promise<void> {
    if (this.paired || this.forgotten) return;
    await this.stopAll();
    await this.settle();
    const files = await this.d.buffer.purge();
    this.forgotten = true;
    this.d.log("buffer.purged", { files });
  }

  async tick(): Promise<void> {
    if (!this.paired) {
      await this.forget();
      return;
    }
    const now = this.d.clock();
    if (now >= this.nextDiscoverAt) await this.discover(now);
    if (now >= this.nextPollAt) await this.poll(now);
    if (!this.paired) {
      await this.forget();
      return;
    }
    await this.collectFinished(false);
    this.stopWhatLostItsLease(now);
    await this.startWhatIsArmed(now);
    await this.probeIdle(now);
    if (this.online && !this.uploading)
      this.uploading = this.uploadNext(now).finally(() => {
        this.uploading = null;
      });
    for (const id of await this.d.buffer.enforce(now))
      this.d.log("buffer.dropped", { segment: id });
  }

  private async discover(now: number): Promise<void> {
    this.nextDiscoverAt = now + DISCOVER_EVERY_MS;
    try {
      for (const cam of await this.d.discover()) this.found.set(cam.deviceKey, cam);
    } catch {
      this.d.log("discovery.failed");
    }
  }

  private async poll(now: number): Promise<void> {
    const b = this.d.buffer;
    try {
      const r = await this.d.cloud.report(this.d.credential, {
        softwareVersion: this.d.softwareVersion,
        found: [...this.found.values()].map((f) => ({
          deviceKey: f.deviceKey,
          ...(f.manufacturer ? { manufacturer: f.manufacturer } : {}),
          ...(f.model ? { model: f.model } : {}),
        })),
        cameras: (this.lastReport?.cameras ?? []).flatMap((c) => {
          const p = this.pictures.get(c.cameraId);
          return p ? [{ cameraId: c.cameraId, picture: p.picture }] : [];
        }),
        buffer: {
          usedBytes: b.usedBytes(),
          capacityBytes: b.capacityBytes,
          pendingUploads: b.pending().length,
          lostFiles: b.lostFiles,
        },
      });
      if (!this.online) this.d.log("online");
      this.online = true;
      this.lastReport = r;
      this.nextPollAt = now + Math.max(5, r.pollSeconds) * 1000;
    } catch (e) {
      if (e instanceof CloudError && e.notPaired) {
        this.paired = false;
        this.d.log("not_paired");
        return;
      }
      if (this.online) this.d.log("offline");
      this.online = false;
      this.nextPollAt = now + 30_000;
    }
  }

  private windowFor(cameraId: string, sessionId: string): CloudWindow | undefined {
    return this.lastReport?.windows.find(
      (w) => w.cameraId === cameraId && w.sessionId === sessionId,
    );
  }

  private stopWhatLostItsLease(now: number): void {
    for (const r of this.running.values()) {
      if (r.settled) continue;
      const w = this.windowFor(r.cameraId, r.sessionId);
      const lost = this.online
        ? !this.lastReport?.switchedOn || !w || !w.leaseId
        : now >= r.leaseValidUntil;
      if (lost) {
        r.capture.stop();
        this.d.log("capture.stopped", {
          camera: r.cameraId,
          why: this.online ? "no_lease" : "lease_ended",
        });
      }
    }
  }

  private async startWhatIsArmed(now: number): Promise<void> {
    const report = this.lastReport;
    if (!report || (this.online && !report.switchedOn)) return;
    for (const w of report.windows) {
      if (!w.leaseId || !w.leaseValidUntil) continue;
      const start = Date.parse(w.startsAt);
      const end = Date.parse(w.endsAt);
      const leaseEnd = Date.parse(w.leaseValidUntil);
      if (now < start - START_SLACK_MS || now >= end || now >= leaseEnd) continue;
      if (this.running.has(w.cameraId)) continue;
      const cam = report.cameras.find((c) => c.cameraId === w.cameraId);
      if (!cam) continue;
      const url = await this.urlFor(cam.deviceKey);
      if (!url) {
        this.pictures.set(w.cameraId, { picture: false, at: now });
        continue;
      }
      const seconds = Math.min(
        SEGMENT_MAX_SECONDS,
        Math.ceil((Math.min(end, leaseEnd) - now) / 1000),
      );
      if (seconds < 1) continue;
      const seg = await this.d.buffer.begin({
        id: this.d.newId(),
        cameraId: w.cameraId,
        sessionId: w.sessionId,
        leaseId: w.leaseId,
        startedAt: new Date(now).toISOString(),
      });
      const capture = this.d.capturer.start({ url, out: seg.file, seconds });
      const run: Running = {
        cameraId: w.cameraId,
        sessionId: w.sessionId,
        leaseId: w.leaseId,
        leaseValidUntil: leaseEnd,
        segmentId: seg.id,
        capture,
        settled: false,
      };
      void capture.done.then((r) => {
        run.settled = true;
        this.pictures.set(w.cameraId, { picture: r.ok, at: this.d.clock() });
      });
      this.running.set(w.cameraId, run);
      this.pictures.set(w.cameraId, { picture: true, at: now });
      this.d.log("capture.started", { camera: w.cameraId, segment: seg.id, seconds });
    }
  }

  private async collectFinished(all: boolean): Promise<void> {
    // Let a capture that just ended mark itself settled first (its callback is already queued).
    await Promise.resolve();
    // Deleting the entry being visited is safe while iterating a Map.
    for (const [cameraId, r] of this.running) {
      if (!r.settled && !all) continue;
      this.running.delete(cameraId);
      const seg = await this.d.buffer.finish(r.segmentId, new Date(this.d.clock()).toISOString());
      this.d.log("capture.closed", { camera: cameraId, kept: seg !== null });
    }
  }

  private async urlFor(deviceKey: string): Promise<string | null> {
    const known = this.urls.get(deviceKey);
    if (known) return known;
    const cam = this.found.get(deviceKey);
    if (!cam) return null;
    try {
      const url = await this.d.streamUrl(cam);
      if (url) this.urls.set(deviceKey, url);
      return url;
    } catch {
      return null;
    }
  }

  private async probeIdle(now: number): Promise<void> {
    for (const c of this.lastReport?.cameras ?? []) {
      if (this.running.has(c.cameraId)) continue;
      const last = this.pictures.get(c.cameraId);
      if (last && now - last.at < PROBE_EVERY_MS) continue;
      const url = await this.urlFor(c.deviceKey);
      const picture = url ? await this.d.capturer.probe(url) : false;
      this.pictures.set(c.cameraId, { picture, at: now });
    }
  }

  private backoff(attempts: number): number {
    return Math.min(BACKOFF_MAX_MS, 30_000 * 2 ** Math.min(attempts, 10));
  }

  /** Decide and send one waiting file (the oldest that is due). */
  private async uploadNext(now: number): Promise<void> {
    const due = this.d.buffer
      .pending()
      .find((s) => !s.nextAttemptAt || Date.parse(s.nextAttemptAt) <= now);
    if (!due) return;
    try {
      await this.send(due, now);
    } catch (e) {
      if (e instanceof CloudError && e.notPaired) {
        this.paired = false;
        this.d.log("not_paired");
        return;
      }
      const attempts = due.attempts + 1;
      await this.d.buffer.update(due.id, {
        attempts,
        nextAttemptAt: new Date(now + this.backoff(attempts)).toISOString(),
      });
      this.d.log("upload.failed", { segment: due.id, attempts });
    }
  }

  private async send(s: Segment, now: number): Promise<void> {
    if (!s.endedAt || !s.sha256) return;
    const ans = await this.d.cloud.announce(this.d.credential, {
      cameraId: s.cameraId,
      sessionId: s.sessionId,
      leaseId: s.leaseId,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      sizeBytes: s.sizeBytes,
      sha256: s.sha256,
    });
    switch (ans.decision) {
      case "stored":
        await this.d.buffer.update(s.id, { status: "uploaded", recordingId: ans.recordingId });
        return;
      case "discard":
        // The server keeps it out for good (a child without consent, no lease, no session...): it goes here too.
        await this.d.buffer.remove(s.id);
        this.d.log("upload.discarded", { segment: s.id, reason: ans.reason ?? "" });
        return;
      case "later":
        await this.d.buffer.update(s.id, {
          nextAttemptAt: new Date(
            now + Math.max(30, ans.retryAfterSeconds ?? 300) * 1000,
          ).toISOString(),
        });
        return;
      case "upload": {
        if (!ans.upload || !ans.recordingId) throw new Error("no upload links");
        await this.d.buffer.update(s.id, { recordingId: ans.recordingId });
        await this.d.cloud.upload(s.file, s.sizeBytes, ans.upload);
        const done = await this.d.cloud.uploaded(this.d.credential, ans.recordingId);
        if (done.stored) {
          await this.d.buffer.update(s.id, { status: "uploaded" });
          this.d.log("upload.stored", { segment: s.id });
        }
      }
    }
  }
}
