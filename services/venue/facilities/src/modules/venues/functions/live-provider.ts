import { isLiveViewIngest, liveIngestUrlFits, type LiveViewIngest } from "@academorix/domain";

/*
 * The streaming provider behind the coach live view's remote way (ACA-2833, ADR 0081): WebRTC playback (WHEP) of a
 * camera's live input, fed by the venue recorder over SRT or RTMPS. One interface, a fake for tests
 * (`live-provider-fake.ts`) and the registry (`live-provider-registry.ts`). WHIP is never part of it: an input is
 * fed only over SRT or RTMPS (ADR 0034 section 7, decisions CD-21), and `safeFeed` drops any answer in another
 * protocol before it can reach a recorder.
 */

/** Where the recorder sends a camera's feed. The address carries the provider's stream id: the recorder only. */
export interface LiveIngest {
  protocol: LiveViewIngest;
  url: string;
}

/** A provider's answer for an ingest, as it comes: checked by `safeFeed` before a recorder sees it. */
export interface ProviderIngest {
  protocol: string;
  url: string;
}

/** A WHEP playback address for a coach's player, valid until `expiresAt` (never past the grant). */
export interface LivePlayback {
  whepUrl: string;
  expiresAt: string;
}

export interface LiveViewProvider {
  /** The provider's key, stored with each input (`camera_live_inputs.provider`). */
  readonly key: string;
  /** Make a live input for one camera, fed over SRT or RTMPS, not recorded by the provider (the box records). */
  createInput(cameraId: string): Promise<{ inputRef: string }>;
  /** Where the recorder sends the camera's feed (SRT or RTMPS; `safeFeed` refuses anything else). */
  ingest(inputRef: string): Promise<ProviderIngest>;
  /** A playback address the provider honours until `validUntil` at the latest. */
  playback(inputRef: string, validUntil: Date): Promise<LivePlayback>;
  /** Delete an input (its camera was removed); deleting one that is gone is not an error. */
  deleteInput(inputRef: string): Promise<void>;
}

/**
 * The feed a recorder may be handed: only an SRT or RTMPS address that matches its protocol. A provider answer in
 * any other protocol (WHIP above all) is dropped, so the recorder never publishes over WebRTC.
 */
export function safeFeed(ingest: ProviderIngest): LiveIngest | null {
  const { protocol, url } = ingest;
  if (!isLiveViewIngest(protocol)) return null;
  return liveIngestUrlFits(protocol, url) ? { protocol, url } : null;
}

/** A playback address the coach's app may be handed: https only, and never valid past the grant. */
export function safePlayback(p: LivePlayback, validUntil: Date): LivePlayback | null {
  let u: URL;
  try {
    u = new URL(p.whepUrl);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  const exp = Date.parse(p.expiresAt);
  if (!Number.isFinite(exp)) return null;
  return {
    whepUrl: p.whepUrl,
    expiresAt: new Date(Math.min(exp, validUntil.getTime())).toISOString(),
  };
}
