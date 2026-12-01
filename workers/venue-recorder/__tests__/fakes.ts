import { writeFileSync } from "node:fs";

import type { Capture, CaptureRequest, Capturer } from "../src/capture.ts";
import {
  CloudError,
  type AnnounceBody,
  type Cloud,
  type PairAnswer,
  type RecordingAnswer,
  type ReportAnswer,
  type ReportBody,
  type UploadLinks,
} from "../src/cloud.ts";

/* Fakes for the recorder's tests: Academorix, ffmpeg and the clock. No network, no camera. */

export class FakeClock {
  now: number;
  constructor(start: number) {
    this.now = start;
  }
  advance(ms: number): void {
    this.now += ms;
  }
}

export class FakeCapturer implements Capturer {
  started: CaptureRequest[] = [];
  live = new Map<string, () => void>();
  pictures = true;

  start(req: CaptureRequest): Capture {
    this.started.push(req);
    writeFileSync(req.out, Buffer.alloc(1024, 7));
    let end: (v: { ok: boolean }) => void = () => {};
    const done = new Promise<{ ok: boolean }>((resolve) => {
      end = resolve;
    });
    const finish = () => {
      this.live.delete(req.out);
      end({ ok: true });
    };
    this.live.set(req.out, finish);
    return { done, stop: finish };
  }

  /** End every capture as if its length ran out. */
  endAll(): void {
    for (const f of this.live.values()) f();
  }

  probe(): Promise<boolean> {
    return Promise.resolve(this.pictures);
  }
}

export class FakeCloud implements Cloud {
  down = false;
  unpaired = false;
  /** The video storage refuses every part with this status (an expired signed link: 401 or 403). */
  storageRefuses: number | null = null;
  reports: ReportBody[] = [];
  announced: AnnounceBody[] = [];
  uploadedFiles: string[] = [];
  answer: ReportAnswer;
  decide: (b: AnnounceBody) => RecordingAnswer = (b) => ({
    recordingId: `vcr_${b.startedAt}`,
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
  });

  constructor(answer: ReportAnswer) {
    this.answer = answer;
  }

  private gate(): void {
    if (this.unpaired)
      throw new CloudError(401, "this recorder is not paired: pair it again", "academorix");
    if (this.down) throw new TypeError("fetch failed");
  }

  pair(): Promise<PairAnswer> {
    return Promise.resolve({
      recorderId: "rcb_1",
      credential: `rec_${"a".repeat(43)}`,
      venueName: "Sports Park",
      pollSeconds: 30,
    });
  }

  report(_credential: string, body: ReportBody): Promise<ReportAnswer> {
    this.gate();
    this.reports.push(body);
    return Promise.resolve(this.answer);
  }

  announce(_credential: string, body: AnnounceBody): Promise<RecordingAnswer> {
    this.gate();
    this.announced.push(body);
    return Promise.resolve(this.decide(body));
  }

  uploaded(): Promise<{ stored: boolean }> {
    this.gate();
    return Promise.resolve({ stored: true });
  }

  upload(path: string, _size: number, _links: UploadLinks): Promise<void> {
    this.gate();
    if (this.storageRefuses !== null)
      throw new CloudError(this.storageRefuses, "the storage refused a part", "storage");
    this.uploadedFiles.push(path);
    return Promise.resolve();
  }
}
