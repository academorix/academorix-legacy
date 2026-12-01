import { open } from "node:fs/promises";

import { assertOutboundOnly } from "./outbound.ts";

/*
 * Academorix, as the box sees it (ACA-2832): five outbound HTTPS calls (pair, report, announce a file, say it is
 * uploaded) and the uploads themselves, straight into the private video storage through the signed links the server
 * gives. The credential goes in `X-Recorder-Credential` and nowhere else; nothing here is ever logged with it.
 */

export interface PairAnswer {
  recorderId: string;
  credential: string;
  venueName: string;
  pollSeconds: number;
}

export interface CloudWindow {
  cameraId: string;
  sessionId: string;
  startsAt: string;
  endsAt: string;
  leaseId: string | null;
  leaseValidUntil: string | null;
  hold: string | null;
}

export interface ReportAnswer {
  serverTime: string;
  pollSeconds: number;
  venueName: string;
  switchedOn: boolean;
  cameras: { cameraId: string; deviceKey: string; name: string }[];
  windows: CloudWindow[];
}

export interface ReportBody {
  softwareVersion: string;
  found: { deviceKey: string; manufacturer?: string; model?: string }[];
  cameras: { cameraId: string; picture: boolean }[];
  buffer: { usedBytes: number; capacityBytes: number; pendingUploads: number; lostFiles: number };
}

export interface UploadLinks {
  fileId: string;
  uploadId: string;
  partSize: number;
  parts: { partNumber: number; url: string; sizeBytes: number }[];
  resumable?: { url: string; chunkBytes: number };
  expiresAt: string;
}

export interface RecordingAnswer {
  recordingId: string | null;
  decision: "upload" | "stored" | "discard" | "later";
  reason: string | null;
  upload: UploadLinks | null;
  retryAfterSeconds: number | null;
}

export interface AnnounceBody {
  cameraId: string;
  sessionId: string;
  leaseId: string;
  startedAt: string;
  endedAt: string;
  sizeBytes: number;
  sha256: string;
}

/** What the agent needs from Academorix; the tests give it a fake. */
export interface Cloud {
  pair(code: string, name: string, softwareVersion: string): Promise<PairAnswer>;
  report(credential: string, body: ReportBody): Promise<ReportAnswer>;
  announce(credential: string, body: AnnounceBody): Promise<RecordingAnswer>;
  uploaded(credential: string, recordingId: string): Promise<{ stored: boolean }>;
  /** Send a file's bytes to the links (each part, or the resumable session in chunks). */
  upload(path: string, sizeBytes: number, links: UploadLinks): Promise<void>;
}

/**
 * A refusal: `status` is the HTTP status, `from` who answered. Only Academorix's own 401 means "not paired any more"
 * (`notPaired`), which makes the box forget its pairing and delete its buffer; the video storage refusing a signed link
 * (it can answer 401 or 403 for an expired one) never does.
 */
export class CloudError extends Error {
  readonly status: number;
  readonly from: "academorix" | "storage";
  constructor(status: number, message: string, from: "academorix" | "storage") {
    super(message);
    this.status = status;
    this.from = from;
  }

  get notPaired(): boolean {
    return this.from === "academorix" && this.status === 401;
  }
}

async function readSlice(
  path: string,
  start: number,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const fh = await open(path, "r");
  try {
    const buf = new Uint8Array(new ArrayBuffer(length));
    const { bytesRead } = await fh.read(buf, 0, length, start);
    return bytesRead === length ? buf : buf.slice(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/** The real client, over `fetch`. The API root is checked to be https and public before any call. */
export class HttpsCloud implements Cloud {
  readonly root: URL;
  constructor(apiRoot: string) {
    this.root = assertOutboundOnly(apiRoot);
  }

  private async call<T>(path: string, body: unknown, credential?: string): Promise<T> {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (credential) headers["x-recorder-credential"] = credential;
    const base = this.root.href.endsWith("/") ? this.root.href : `${this.root.href}/`;
    const res = await fetch(new URL(path, base), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    if (!res.ok) {
      let message = `Academorix answered ${res.status}`;
      try {
        const parsed: unknown = JSON.parse(text);
        if (
          parsed &&
          typeof parsed === "object" &&
          "message" in parsed &&
          typeof parsed.message === "string"
        )
          message = parsed.message;
      } catch {
        // not JSON: keep the status line
      }
      throw new CloudError(res.status, message, "academorix");
    }
    return JSON.parse(text);
  }

  pair(code: string, name: string, softwareVersion: string): Promise<PairAnswer> {
    return this.call("facilities/recorder/pair", { code, name, softwareVersion });
  }

  report(credential: string, body: ReportBody): Promise<ReportAnswer> {
    return this.call("facilities/recorder/report", body, credential);
  }

  announce(credential: string, body: AnnounceBody): Promise<RecordingAnswer> {
    return this.call("facilities/recorder/recordings", body, credential);
  }

  uploaded(credential: string, recordingId: string): Promise<{ stored: boolean }> {
    return this.call(
      `facilities/recorder/recordings/${encodeURIComponent(recordingId)}/done`,
      {},
      credential,
    );
  }

  async upload(path: string, sizeBytes: number, links: UploadLinks): Promise<void> {
    if (links.resumable) {
      const url = uploadUrl(links.resumable.url, this.root);
      const chunkBytes = links.resumable.chunkBytes;
      for (let at = 0; at < sizeBytes; at += chunkBytes) {
        const chunk = await readSlice(path, at, Math.min(chunkBytes, sizeBytes - at));
        const end = at + chunk.length - 1;
        const res = await fetch(url, {
          method: "PUT",
          headers: { "content-range": `bytes ${at}-${end}/${sizeBytes}` },
          body: chunk,
          signal: AbortSignal.timeout(300_000),
        });
        // 308: more to come; 200 / 201: the last chunk landed.
        if (res.status !== 308 && !res.ok)
          throw new CloudError(res.status, "the storage refused a chunk", "storage");
      }
      return;
    }
    let at = 0;
    for (const part of [...links.parts].sort((a, b) => a.partNumber - b.partNumber)) {
      const target = uploadUrl(part.url, this.root);
      const bytes = await readSlice(path, at, part.sizeBytes);
      const res = await fetch(target, {
        method: "PUT",
        headers: { "content-type": "video/mp4" },
        body: bytes,
        signal: AbortSignal.timeout(300_000),
      });
      if (!res.ok) throw new CloudError(res.status, "the storage refused a part", "storage");
      at += part.sizeBytes;
    }
  }
}

/**
 * A signed upload link as an absolute https address: the storage's own (absolute), or one on the Academorix API's
 * host (a path, the local fake store). Anything that is not https is refused.
 */
export function uploadUrl(url: string, root: URL): string {
  const u = new URL(url, root);
  if (u.protocol !== "https:") throw new Error("an upload link must use https");
  return u.toString();
}
