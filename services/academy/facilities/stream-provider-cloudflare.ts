import {
  StreamProviderError,
  type CameraStreamProvider,
  type ProviderIngest,
  type ProviderRecording,
} from "./stream-provider";

/*
 * Cloudflare Stream live inputs for cameras that stream themselves (ACA-2830; ADR 0034, the platform's video
 * provider). Each camera gets one live input, created switched on with recording OFF. The consent gate arms it
 * (`recording.mode = automatic`, signed URLs only) and stops it (`recording.mode = off` and `enabled = false`, which
 * disconnects the encoder and ends a recording in progress), then switches it on again unrecorded (`resume`).
 *
 * Cloudflare cannot give an input a new key, so `newKey` makes a new input and switches the old one off (its key
 * stops working at once); the old input is kept, retired, until its recordings reach the 30-day rule.
 * Keys come back from Cloudflare on every read of an input: this adapter returns them to the caller only and never
 * logs them; an error carries the operation and HTTP status, never a body. Metadata holds ids only.
 *
 * A recorded session's recording (Cameras 2, ACA-2831) is read once, by the server, for its copy into the region's
 * video store: the MP4 download is asked for (`POST /stream/<uid>/downloads`, ready after the provider has made it),
 * then a signed token that allows the download for a few minutes (`POST /stream/<uid>/token`, `downloadable`), and the
 * address on the account's own customer host. The address is handed to the copy and kept nowhere.
 */

export interface CloudflareStreamAccount {
  accountId: string;
  /** The account's customer code (its playback and download host `customer-<code>.cloudflarestream.com`). */
  customerCode: string;
  /** An API token with Stream: Edit on the account. */
  apiToken: string;
}

/**
 * The platform's `CloudflareStream` secret (the same one community video reads), `|`-separated:
 * `accountId|customerCode|apiToken|keyId|pemBase64`. Live inputs need the account and the token only. Anything else
 * (unset, `off`, a wrong shape) means no provider.
 */
export function parseStreamAccount(raw: string | undefined): CloudflareStreamAccount | null {
  if (!raw) return null;
  const parts = raw.trim().split("|");
  if (parts.length !== 5 || parts.some((x) => !x.trim())) return null;
  const accountId = (parts[0] ?? "").trim();
  const customerCode = (parts[1] ?? "").trim();
  const apiToken = (parts[2] ?? "").trim();
  if (!/^[a-f0-9]{32}$/i.test(accountId) || !apiToken) return null;
  if (!/^[a-z0-9]{3,40}$/.test(customerCode)) return null;
  return { accountId, customerCode, apiToken };
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** How long one Cloudflare call may take before it counts as refused. */
const CALL_TIMEOUT_MS = 15_000;

interface CfInput {
  uid: string;
  rtmps?: { url?: string; streamKey?: string };
  srt?: { url?: string; streamId?: string; passphrase?: string };
  status?: { current?: { state?: string } | null } | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/** A live input as Cloudflare answers it, read field by field; null when it has no id. */
function asInput(v: unknown): CfInput | null {
  if (!isRecord(v) || typeof v.uid !== "string" || !v.uid) return null;
  const rtmps = isRecord(v.rtmps) ? v.rtmps : {};
  const srt = isRecord(v.srt) ? v.srt : {};
  const status = isRecord(v.status) ? v.status : {};
  const current = isRecord(status.current) ? status.current : {};
  return {
    uid: v.uid,
    rtmps: { url: str(rtmps.url), streamKey: str(rtmps.streamKey) },
    srt: { url: str(srt.url), streamId: str(srt.streamId), passphrase: str(srt.passphrase) },
    status: { current: { state: str(current.state) } },
  };
}

export class CloudflareCameraStreams implements CameraStreamProvider {
  readonly key = "cloudflare";

  constructor(
    private readonly account: CloudflareStreamAccount,
    private readonly fetchImpl: Fetch = fetch,
  ) {}

  /** One API call; the envelope's `result` as it comes (unknown: each caller reads it through a guard). */
  private async call(op: string, method: string, path: string, body?: unknown): Promise<unknown> {
    const r = await this.fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${this.account.accountId}/stream${path}`,
      {
        method,
        headers: {
          authorization: `Bearer ${this.account.apiToken}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        // Bounded: the gate holds an input's row lock across a call (`applyGateStep`).
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      },
    );
    if (!r.ok) throw new StreamProviderError(op, r.status);
    if (r.status === 204 || method === "DELETE") return null;
    const json: unknown = await r.json();
    if (!isRecord(json) || json.success === false || !("result" in json))
      throw new StreamProviderError(op, r.status);
    return json.result;
  }

  private async input(op: string, inputRef: string): Promise<CfInput> {
    const r = asInput(await this.call(op, "GET", `/live_inputs/${encodeURIComponent(inputRef)}`));
    if (!r) throw new StreamProviderError(op, 502);
    return r;
  }

  async createInput(input: { tenantId: string; cameraId: string }): Promise<{ inputRef: string }> {
    const made = await this.call("createInput", "POST", "/live_inputs", {
      // Ids only: the academy and the camera, so an orphan can be traced. Never a name.
      meta: { name: input.cameraId, tenant: input.tenantId, kind: "venue_camera" },
      enabled: true,
      recording: { mode: "off" },
    });
    const r = asInput(made);
    if (!r) throw new StreamProviderError("createInput", 502);
    return { inputRef: r.uid };
  }

  async ingest(inputRef: string): Promise<ProviderIngest> {
    const r = await this.input("ingest", inputRef);
    const rtmps =
      r.rtmps?.url && r.rtmps.streamKey ? { url: r.rtmps.url, key: r.rtmps.streamKey } : null;
    let srt: { url: string } | null = null;
    if (r.srt?.url && r.srt.streamId && r.srt.passphrase) {
      const u = new URL(r.srt.url);
      u.searchParams.set("streamid", r.srt.streamId);
      u.searchParams.set("passphrase", r.srt.passphrase);
      srt = { url: u.toString() };
    }
    return { rtmps, srt };
  }

  async newKey(input: {
    tenantId: string;
    cameraId: string;
    inputRef: string;
  }): Promise<{ inputRef: string }> {
    const made = await this.createInput(input);
    await this.stop(input.inputRef);
    return made;
  }

  async connected(inputRef: string): Promise<boolean | null> {
    try {
      const r = await this.input("connected", inputRef);
      return r.status?.current?.state === "connected";
    } catch {
      return null;
    }
  }

  async arm(inputRef: string): Promise<void> {
    await this.call("arm", "PUT", `/live_inputs/${encodeURIComponent(inputRef)}`, {
      enabled: true,
      recording: { mode: "automatic", requireSignedURLs: true, timeoutSeconds: 10 },
    });
  }

  async stop(inputRef: string): Promise<void> {
    await this.call("stop", "PUT", `/live_inputs/${encodeURIComponent(inputRef)}`, {
      enabled: false,
      recording: { mode: "off" },
    });
  }

  async resume(inputRef: string): Promise<void> {
    await this.call("resume", "PUT", `/live_inputs/${encodeURIComponent(inputRef)}`, {
      enabled: true,
      recording: { mode: "off" },
    });
  }

  private async videos(
    inputRef: string,
  ): Promise<{ uid: string; created?: string; duration?: number; ready: boolean }[]> {
    try {
      const list = await this.call(
        "recordings",
        "GET",
        `/live_inputs/${encodeURIComponent(inputRef)}/videos`,
      );
      if (!Array.isArray(list)) return [];
      return list.flatMap((v: unknown) => {
        if (!isRecord(v) || typeof v.uid !== "string") return [];
        const status = isRecord(v.status) ? v.status : {};
        return [
          {
            uid: v.uid,
            created: typeof v.created === "string" ? v.created : undefined,
            duration:
              typeof v.duration === "number" && Number.isFinite(v.duration) && v.duration >= 0
                ? v.duration
                : undefined,
            ready: v.readyToStream === true && status.state === "ready",
          },
        ];
      });
    } catch (e) {
      if (e instanceof StreamProviderError && e.status === 404) return [];
      throw e;
    }
  }

  private async deleteVideo(uid: string): Promise<void> {
    try {
      await this.call("deleteRecording", "DELETE", `/${encodeURIComponent(uid)}`);
    } catch (e) {
      if (!(e instanceof StreamProviderError && e.status === 404)) throw e;
    }
  }

  async recordings(inputRef: string): Promise<ProviderRecording[]> {
    return (await this.videos(inputRef)).flatMap((v) => {
      const at = v.created ? Date.parse(v.created) : Number.NaN;
      if (!Number.isFinite(at)) return [];
      return [
        { uid: v.uid, createdAt: new Date(at), durationS: v.duration ?? null, ready: v.ready },
      ];
    });
  }

  async downloadLink(uid: string, ttlSeconds: number): Promise<string | null> {
    const id = encodeURIComponent(uid);
    const made = await this.call("download", "POST", `/${id}/downloads`);
    const file = isRecord(made) && isRecord(made.default) ? made.default : {};
    if (file.status === "error") throw new StreamProviderError("download", 502);
    if (file.status !== "ready") return null;
    const signed = await this.call("downloadToken", "POST", `/${id}/token`, {
      exp: Math.floor(Date.now() / 1000) + Math.max(60, Math.min(ttlSeconds, 3600)),
      downloadable: true,
    });
    const token = isRecord(signed) ? str(signed.token) : undefined;
    if (!token || !/^[A-Za-z0-9._-]{16,4096}$/.test(token))
      throw new StreamProviderError("downloadToken", 502);
    return `https://customer-${this.account.customerCode}.cloudflarestream.com/${token}/downloads/default.mp4`;
  }

  async purgeRecordings(inputRef: string, before: Date): Promise<number> {
    let n = 0;
    for (const v of await this.videos(inputRef)) {
      const at = v.created ? Date.parse(v.created) : Number.NaN;
      // A recording with no readable date is treated as old: it goes (fail towards deleting video of children).
      if (Number.isFinite(at) && at >= before.getTime()) continue;
      await this.deleteVideo(v.uid);
      n++;
    }
    return n;
  }

  async deleteInput(inputRef: string): Promise<void> {
    for (const v of await this.videos(inputRef)) await this.deleteVideo(v.uid);
    try {
      await this.call("deleteInput", "DELETE", `/live_inputs/${encodeURIComponent(inputRef)}`);
    } catch (e) {
      if (!(e instanceof StreamProviderError && e.status === 404)) throw e;
    }
  }
}
