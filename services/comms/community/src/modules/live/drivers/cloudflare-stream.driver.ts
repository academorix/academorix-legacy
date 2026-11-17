// Academorix file contract:
// Purpose: Implements the video provider on Cloudflare Stream: direct creator uploads, live inputs with automatic recording, signed playback tokens and recording deletion.
// Boundary: what cloudflare-stream.driver declares and nothing the rest of the live module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { createSign } from "node:crypto";

import type {
  VideoAsset,
  VideoPlayback,
  VideoProvider,
  VideoStream,
  VideoUpload,
} from "./video-provider.driver";

/*
 * Cloudflare Stream (ADR 0034, owner decision 2026-11-11). Clips are direct creator uploads,
 * live sessions are live inputs with automatic recording, and everything is created with
 * `requireSignedURLs: true`, so nothing plays with a bare video id: a viewer gets a token this
 * service signs with the account's Stream signing key (RS256, at most an hour) after its own
 * audience check. No call is made to Cloudflare to mint a token.
 *
 * A token names the video, not the viewer: Cloudflare has no per-viewer binding. "Per member"
 * here means it is issued per request, to a member the service just admitted, and expires.
 *
 * Replays: Cloudflare's own `deleteRecordingAfterDays` starts at 30, more than the academy's
 * window (0–30 days), so the purge job deletes recordings itself (`deleteStream`).
 */

export interface CloudflareStreamConfig {
  accountId: string;
  /** The `customer-<CODE>.cloudflarestream.com` code of the account. */
  customerCode: string;
  /** An API token with Stream: Edit on the account. */
  apiToken: string;
  /** The signing key's id (`POST /stream/keys`). */
  keyId: string;
  /** The signing key's private key, PEM text. */
  keyPem: string;
}

/**
 * One secret holds the five values on one line, `|`-separated, with the PEM base64-encoded the
 * way Cloudflare returns it: `accountId|customerCode|apiToken|keyId|pemBase64`. Anything else
 * (unset, `off`, a wrong shape) means video is not configured.
 */
export function parseCloudflareStreamSecret(
  raw: string | undefined,
): CloudflareStreamConfig | null {
  if (!raw) return null;
  const parts = raw.trim().split("|");
  if (parts.length !== 5 || parts.some((p) => !p.trim())) return null;
  const [accountId, customerCode, apiToken, keyId, pemBase64] = parts.map((p) => p.trim()) as [
    string,
    string,
    string,
    string,
    string,
  ];
  let keyPem: string;
  try {
    keyPem = Buffer.from(pemBase64, "base64").toString("utf8");
  } catch {
    return null;
  }
  if (!keyPem.includes("PRIVATE KEY")) return null;
  if (!/^[a-f0-9]{32}$/i.test(accountId) || !/^[a-z0-9]+$/i.test(customerCode)) return null;
  return { accountId, customerCode, apiToken, keyId, keyPem };
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const b64url = (v: Buffer | string) =>
  Buffer.from(v).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");

/** The provider's error with no response body: a body can echo request data. */
export class CloudflareStreamError extends Error {
  constructor(
    readonly op: string,
    readonly status: number,
  ) {
    super(`cloudflare stream: ${op} failed (${status})`);
  }
}

export class CloudflareStreamProvider implements VideoProvider {
  readonly key = "cloudflare";

  constructor(
    private readonly cfg: CloudflareStreamConfig,
    private readonly fetchImpl: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  private async call<T>(op: string, method: string, path: string, body?: unknown): Promise<T> {
    const r = await this.fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${this.cfg.accountId}/stream${path}`,
      {
        method,
        headers: {
          authorization: `Bearer ${this.cfg.apiToken}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    if (!r.ok) throw new CloudflareStreamError(op, r.status);
    if (r.status === 204 || method === "DELETE") return undefined as T;
    const json = (await r.json()) as { success?: boolean; result?: T };
    if (json.success === false || json.result === undefined)
      throw new CloudflareStreamError(op, r.status);
    return json.result;
  }

  /** A signed token for one video or live input (RS256 with the account's signing key). */
  token(ref: string, ttlSeconds: number): { token: string; expiresAt: string } {
    const exp = Math.floor(this.now() / 1000) + Math.max(60, Math.min(3600, ttlSeconds));
    const head = b64url(JSON.stringify({ alg: "RS256", kid: this.cfg.keyId }));
    const claims = b64url(JSON.stringify({ sub: ref, kid: this.cfg.keyId, exp }));
    const signature = createSign("RSA-SHA256").update(`${head}.${claims}`).sign(this.cfg.keyPem);
    return {
      token: `${head}.${claims}.${b64url(signature)}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  async createUpload(input: { tenantId: string; maxSeconds: number }): Promise<VideoUpload> {
    const expiry = new Date(this.now() + 15 * 60_000).toISOString();
    const r = await this.call<{ uid: string; uploadURL: string }>(
      "createUpload",
      "POST",
      "/direct_upload",
      {
        maxDurationSeconds: input.maxSeconds,
        requireSignedURLs: true,
        expiry,
        // Ids only: the academy, so an orphan can be traced. Never a name or a caption.
        meta: { tenant: input.tenantId, kind: "community_clip" },
      },
    );
    return { assetRef: r.uid, uploadUrl: r.uploadURL, expiresAt: expiry };
  }

  async asset(assetRef: string): Promise<VideoAsset> {
    let r: { status?: { state?: string }; duration?: number; readyToStream?: boolean };
    try {
      r = await this.call("asset", "GET", `/${encodeURIComponent(assetRef)}`);
    } catch (e) {
      if (e instanceof CloudflareStreamError && e.status === 404)
        return { status: "failed", durationSeconds: null };
      throw e;
    }
    const state = r.status?.state;
    const status = state === "ready" ? "ready" : state === "error" ? "failed" : "processing";
    const d = typeof r.duration === "number" && r.duration > 0 ? Math.round(r.duration) : null;
    return { status, durationSeconds: d };
  }

  async playback(input: {
    ref: string;
    userId: string;
    ttlSeconds: number;
  }): Promise<VideoPlayback> {
    const t = this.token(input.ref, input.ttlSeconds);
    return {
      url: `https://customer-${this.cfg.customerCode}.cloudflarestream.com/${t.token}/manifest/video.m3u8`,
      expiresAt: t.expiresAt,
    };
  }

  async deleteAsset(assetRef: string): Promise<void> {
    try {
      await this.call("deleteAsset", "DELETE", `/${encodeURIComponent(assetRef)}`);
    } catch (e) {
      // Already gone is the outcome we wanted.
      if (!(e instanceof CloudflareStreamError && e.status === 404)) throw e;
    }
  }

  async createStream(input: { tenantId: string; liveId: string }): Promise<VideoStream> {
    const r = await this.call<{ uid: string; rtmps: { url: string; streamKey: string } }>(
      "createStream",
      "POST",
      "/live_inputs",
      {
        meta: { name: input.liveId, tenant: input.tenantId, kind: "community_live" },
        recording: { mode: "automatic", requireSignedURLs: true, timeoutSeconds: 30 },
      },
    );
    return { streamRef: r.uid, ingestUrl: r.rtmps.url, streamKey: r.rtmps.streamKey };
  }

  private async recordings(streamRef: string): Promise<string[]> {
    try {
      const list = await this.call<{ uid: string }[]>(
        "recordings",
        "GET",
        `/live_inputs/${encodeURIComponent(streamRef)}/videos`,
      );
      return list.map((v) => v.uid);
    } catch (e) {
      if (e instanceof CloudflareStreamError && e.status === 404) return [];
      throw e;
    }
  }

  /**
   * Stop the broadcast: the input is disabled, which disconnects the broadcaster and refuses a
   * reconnect. The replay is the input's most recent recording, when there is one yet.
   */
  async endStream(streamRef: string): Promise<{ replayAssetRef: string | null }> {
    await this.call("endStream", "PUT", `/live_inputs/${encodeURIComponent(streamRef)}`, {
      enabled: false,
    });
    const videos = await this.recordings(streamRef);
    return { replayAssetRef: videos[0] ?? null };
  }

  /** Delete every recording of a live input, then the input (and with it the stream key). */
  async deleteStream(streamRef: string): Promise<void> {
    for (const uid of await this.recordings(streamRef)) await this.deleteAsset(uid);
    try {
      await this.call("deleteStream", "DELETE", `/live_inputs/${encodeURIComponent(streamRef)}`);
    } catch (e) {
      if (!(e instanceof CloudflareStreamError && e.status === 404)) throw e;
    }
  }
}
