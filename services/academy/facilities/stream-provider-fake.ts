import { randomBytes, randomUUID } from "node:crypto";

import type { CameraStreamProvider, ProviderIngest, ProviderRecording } from "./stream-provider";

/*
 * The fake camera stream provider (ACA-2830, ADR 0017 style): deterministic shapes, a call log tests assert on, no
 * network, never a real picture or a real key. The registry hands it out only under `encore test` and on a
 * developer's own machine (`stream-provider-registry.ts`); staging and production never get it.
 */

export interface FakeStreamCall {
  op:
    | "createInput"
    | "ingest"
    | "newKey"
    | "connected"
    | "arm"
    | "stop"
    | "resume"
    | "purgeRecordings"
    | "deleteInput"
    | "recordings"
    | "downloadLink";
  ref: string;
}

interface FakeInput {
  key: string;
  enabled: boolean;
  recording: boolean;
  connected: boolean | null;
  recordings: FakeRecording[];
}

/** A recording the fake "made": made-up bytes, never video. */
interface FakeRecording {
  uid: string;
  created: Date;
  durationS: number | null;
  ready: boolean;
  /** Whether its MP4 download is ready yet (the first ask starts making it). */
  download: "none" | "making" | "ready";
  bytes: Uint8Array;
}

export class FakeCameraStreams implements CameraStreamProvider {
  readonly key = "fake";
  readonly calls: FakeStreamCall[] = [];
  readonly inputs = new Map<string, FakeInput>();
  /** Tests: make the next calls of these operations fail (a provider outage). */
  failing = new Set<FakeStreamCall["op"]>();
  /**
   * Tests: make the next calls of these operations take effect at the provider and then fail anyway (a timeout, a 5xx
   * or a dropped connection after the provider applied the change).
   */
  failingAfter = new Set<FakeStreamCall["op"]>();
  /**
   * Tests: run once an arm took effect at the provider, before it answers (what the database and the rows look like at
   * that moment; throwing here is a failure after the provider took the arm, such as the rows' write).
   */
  afterArm: ((inputRef: string) => Promise<void>) | null = null;
  /** Tests: the shape the next ingest answers with ("whip" is what a refused answer looks like). */
  ingestShape: "good" | "plain_rtmp" | "whip" = "good";

  private log(op: FakeStreamCall["op"], ref: string): void {
    this.calls.push({ op, ref });
    if (this.failing.has(op)) throw new Error(`fake stream ${op} failed`);
  }

  /** After a change took effect: fail now when the test asked for an answer that is lost. */
  private answer(op: FakeStreamCall["op"]): void {
    if (this.failingAfter.has(op)) throw new Error(`fake stream ${op} answer lost`);
  }

  private get(ref: string): FakeInput {
    const i = this.inputs.get(ref);
    if (!i) throw new Error("fake stream input not found");
    return i;
  }

  /** Tests: the camera starts (or stops) sending a picture. */
  setConnected(ref: string, connected: boolean | null): void {
    this.get(ref).connected = connected;
  }

  /**
   * Tests: the provider made a recording at `created` (by default finished, 60 minutes long, its download made on the
   * first ask). Answers its id.
   */
  addRecording(
    ref: string,
    created: Date,
    opts: {
      durationS?: number | null;
      ready?: boolean;
      downloadNow?: boolean;
      bytes?: Uint8Array;
    } = {},
  ): string {
    const uid = randomUUID();
    this.get(ref).recordings.push({
      uid,
      created,
      durationS: opts.durationS === undefined ? 3600 : opts.durationS,
      ready: opts.ready ?? true,
      download: opts.downloadNow === false ? "none" : "ready",
      bytes: opts.bytes ?? new TextEncoder().encode(`fake recording ${uid}`),
    });
    return uid;
  }

  reset(): void {
    this.calls.length = 0;
    this.inputs.clear();
    this.failing.clear();
    this.failingAfter.clear();
    this.afterArm = null;
    this.ingestShape = "good";
  }

  async createInput(input: { tenantId: string; cameraId: string }): Promise<{ inputRef: string }> {
    const inputRef = `fake_stream_${randomUUID()}`;
    this.log("createInput", inputRef);
    this.inputs.set(inputRef, {
      key: `fakekey${randomBytes(16).toString("hex")}`,
      enabled: true,
      recording: false,
      connected: false,
      recordings: [],
    });
    void input;
    return { inputRef };
  }

  async ingest(inputRef: string): Promise<ProviderIngest> {
    this.log("ingest", inputRef);
    const i = this.get(inputRef);
    if (this.ingestShape === "plain_rtmp")
      return { rtmps: { url: "rtmp://live.invalid/live/", key: i.key }, srt: null };
    if (this.ingestShape === "whip")
      return { rtmps: { url: "https://live.invalid/webRTC/publish", key: i.key }, srt: null };
    return {
      rtmps: { url: "rtmps://live.invalid:443/live/", key: i.key },
      srt: {
        url: `srt://live.invalid:778?streamid=${i.key}&passphrase=${randomBytes(8).toString("hex")}`,
      },
    };
  }

  async newKey(input: {
    tenantId: string;
    cameraId: string;
    inputRef: string;
  }): Promise<{ inputRef: string }> {
    this.log("newKey", input.inputRef);
    const made = await this.createInput(input);
    await this.stop(input.inputRef);
    return made;
  }

  async connected(inputRef: string): Promise<boolean | null> {
    this.log("connected", inputRef);
    const i = this.get(inputRef);
    return i.enabled ? i.connected : false;
  }

  async arm(inputRef: string): Promise<void> {
    this.log("arm", inputRef);
    const i = this.get(inputRef);
    i.enabled = true;
    i.recording = true;
    if (this.afterArm) await this.afterArm(inputRef);
    this.answer("arm");
  }

  async stop(inputRef: string): Promise<void> {
    this.log("stop", inputRef);
    const i = this.get(inputRef);
    i.enabled = false;
    i.recording = false;
    this.answer("stop");
  }

  async resume(inputRef: string): Promise<void> {
    this.log("resume", inputRef);
    const i = this.get(inputRef);
    i.enabled = true;
    i.recording = false;
    this.answer("resume");
  }

  async purgeRecordings(inputRef: string, before: Date): Promise<number> {
    this.log("purgeRecordings", inputRef);
    const i = this.inputs.get(inputRef);
    if (!i) return 0;
    const keep = i.recordings.filter((r) => r.created.getTime() >= before.getTime());
    const gone = i.recordings.length - keep.length;
    i.recordings = keep;
    return gone;
  }

  async deleteInput(inputRef: string): Promise<void> {
    this.log("deleteInput", inputRef);
    this.inputs.delete(inputRef);
  }

  async recordings(inputRef: string): Promise<ProviderRecording[]> {
    this.log("recordings", inputRef);
    const i = this.inputs.get(inputRef);
    if (!i) return [];
    return i.recordings.map((r) => ({
      uid: r.uid,
      createdAt: r.created,
      durationS: r.durationS,
      ready: r.ready,
    }));
  }

  /** The fake's "address" is the made-up bytes inline (`data:`), which only test and local copies accept. */
  async downloadLink(uid: string, ttlSeconds: number): Promise<string | null> {
    this.log("downloadLink", uid);
    void ttlSeconds;
    for (const input of this.inputs.values())
      for (const r of input.recordings)
        if (r.uid === uid) {
          if (!r.ready) return null;
          if (r.download !== "ready") {
            r.download = r.download === "none" ? "making" : "ready";
            return null;
          }
          return `data:video/mp4;base64,${Buffer.from(r.bytes).toString("base64")}`;
        }
    throw new Error("fake stream recording not found");
  }
}
