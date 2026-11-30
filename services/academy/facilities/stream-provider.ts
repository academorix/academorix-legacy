import { keyTail, streamAddressFits } from "@academorix/domain";

/*
 * The streaming provider behind cameras that stream themselves (ACA-2830, Cameras 1; ADR 0034): one live input per
 * own-stream or phone camera, fed over RTMPS or SRT, recorded by the provider only while the consent gate arms it.
 * One interface, a fake for tests (`stream-provider-fake.ts`), Cloudflare Stream (`stream-provider-cloudflare.ts`)
 * and the registry (`stream-provider-registry.ts`).
 *
 * Keys: the provider holds the only copy. `ingest` reads it when a person with `cameras.manage` asks to see it (shown
 * once) or when a paired phone is about to record; nothing here stores, logs or returns it anywhere else. A provider
 * error never carries a response body (a body can echo the key).
 */

/** Where a camera sends its picture, as the provider gives it: checked by `safeIngest` before anyone sees it. */
export interface ProviderIngest {
  rtmps: { url: string; key: string } | null;
  srt: { url: string } | null;
}

/** An ingest a person or a phone may be shown: encrypted addresses only, with the key's tail. */
export interface StreamIngest {
  rtmps: { url: string; key: string } | null;
  /** The SRT address carries its stream id and passphrase in the address itself. */
  srt: { url: string } | null;
  keyTail: string;
}

/** A recording the provider made of an input (one per broadcast it recorded), ACA-2831. */
export interface ProviderRecording {
  uid: string;
  createdAt: Date;
  /** Its length in seconds, or null while the provider does not know it yet. */
  durationS: number | null;
  /** The provider has finished it (it can be read). */
  ready: boolean;
}

export interface CameraStreamProvider {
  /** The provider's key, stored with each input (`camera_stream_inputs.provider`). */
  readonly key: string;
  /** Make a live input for one camera: switched on, not recording. Ids only in its metadata. */
  createInput(input: { tenantId: string; cameraId: string }): Promise<{ inputRef: string }>;
  /** The input's addresses and key (the person's one-time view, or a phone about to record). */
  ingest(inputRef: string): Promise<ProviderIngest>;
  /**
   * A new key: the old one stops working at once. Providers that can only do this with a new input switch the old
   * one off and answer the new one; the caller retires the old input (its recordings follow the 30-day rule).
   */
  newKey(input: { tenantId: string; cameraId: string; inputRef: string }): Promise<{
    inputRef: string;
  }>;
  /** Whether a camera is sending a picture now; null when the provider could not say. */
  connected(inputRef: string): Promise<boolean | null>;
  /** Record what the input receives (the consent gate armed a session). */
  arm(inputRef: string): Promise<void>;
  /** Stop: no recording, and the input switched off, which ends the broadcast at once (a recording in progress ends). */
  stop(inputRef: string): Promise<void>;
  /** Switch a stopped input on again, still not recording, so the camera can reconnect. */
  resume(inputRef: string): Promise<void>;
  /** The recordings the input made (Cameras 2 files the one of a recorded session as its match video). */
  recordings(inputRef: string): Promise<ProviderRecording[]>;
  /**
   * A short-lived signed address to read one recording as an MP4, for the server's own copy into the region's video
   * store (Cameras 2): null while the provider is still preparing the file (ask again later). It is passed to the copy
   * at once and never stored, logged, audited or shown to anyone.
   */
  downloadLink(uid: string, ttlSeconds: number): Promise<string | null>;
  /** Delete the recordings the input made before `before` (the 30-day rule). Returns how many went. */
  purgeRecordings(inputRef: string, before: Date): Promise<number>;
  /** Delete the input and every recording it made; deleting one that is gone is not an error. */
  deleteInput(inputRef: string): Promise<void>;
}

/**
 * The ingest a person or a phone may be shown: RTMPS on 443 and SRT with a passphrase only (never plain RTMP, never
 * WHIP), and at least one of them; null otherwise, so a provider answer in another shape never reaches anyone.
 */
export function safeIngest(p: ProviderIngest): StreamIngest | null {
  const rtmps = p.rtmps && streamAddressFits("rtmps", p.rtmps.url) && p.rtmps.key ? p.rtmps : null;
  const srt = p.srt && streamAddressFits("srt", p.srt.url) ? p.srt : null;
  const tail = rtmps ? keyTail(rtmps.key) : srt ? keyTail(srtStreamId(srt.url)) : null;
  if ((!rtmps && !srt) || !tail) return null;
  return { rtmps, srt, keyTail: tail };
}

/** The stream id inside an SRT address (its key), or "" when it has none. */
export function srtStreamId(url: string): string {
  try {
    return new URL(url).searchParams.get("streamid") ?? "";
  } catch {
    return "";
  }
}

/** The provider's error with no response body: a body can echo request data or a key. */
export class StreamProviderError extends Error {
  constructor(
    readonly op: string,
    readonly status: number,
  ) {
    super(`stream provider: ${op} failed (${status})`);
  }
}
