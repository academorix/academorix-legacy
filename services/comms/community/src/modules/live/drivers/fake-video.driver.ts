// Academorix file contract:
// Purpose: Implements a deterministic video provider with a call log and no network, for tests and a developer's machine.
// Boundary: what fake-video.driver declares and nothing the rest of the live module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { randomUUID } from "node:crypto";

import type {
  VideoAsset,
  VideoPlayback,
  VideoProvider,
  VideoStream,
  VideoUpload,
} from "./video-provider.driver";

/*
 * The fake video provider (ADR 0034, ADR 0017 style): deterministic references, a recording log
 * tests assert on, no network. It never serves real video. The registry only hands it out in
 * test and development (`registry.ts`), so it can't be selected in staging or production.
 */

export interface FakeVideoCall {
  op:
    | "createUpload"
    | "asset"
    | "playback"
    | "deleteAsset"
    | "createStream"
    | "endStream"
    | "deleteStream";
  ref: string;
  userId?: string;
}

export class FakeVideoProvider implements VideoProvider {
  readonly key = "fake";
  readonly calls: FakeVideoCall[] = [];
  private readonly assets = new Map<string, VideoAsset>();
  private readonly deleted = new Set<string>();
  private readonly streams = new Map<string, { live: boolean }>();
  /** Whether `endStream` returns a replay asset (a provider with recording on). */
  recordReplays = true;
  /**
   * A developer's machine only (`registry.ts`): every playback answers this public test stream,
   * so the screens show moving video without a Cloudflare account. Never set under test.
   */
  sampleUrl: string | null = null;
  /** Tests: the next N deletes throw, as a provider outage or a revoked token would. */
  failDeletes = 0;

  async createUpload(): Promise<VideoUpload> {
    const assetRef = `fake_asset_${randomUUID()}`;
    this.assets.set(assetRef, { status: "ready", durationSeconds: 30 });
    this.calls.push({ op: "createUpload", ref: assetRef });
    return {
      assetRef,
      uploadUrl: `https://video.invalid/upload/${assetRef}`,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
  }

  async asset(assetRef: string): Promise<VideoAsset> {
    this.calls.push({ op: "asset", ref: assetRef });
    if (this.deleted.has(assetRef)) return { status: "failed", durationSeconds: null };
    return this.assets.get(assetRef) ?? { status: "failed", durationSeconds: null };
  }

  async playback(input: {
    ref: string;
    userId: string;
    ttlSeconds: number;
  }): Promise<VideoPlayback> {
    this.calls.push({ op: "playback", ref: input.ref, userId: input.userId });
    const expiresAt = new Date(Date.now() + input.ttlSeconds * 1000).toISOString();
    if (this.sampleUrl) return { url: this.sampleUrl, expiresAt };
    return {
      url: `https://video.invalid/play/${input.ref}?viewer=${encodeURIComponent(input.userId)}&exp=${encodeURIComponent(expiresAt)}`,
      expiresAt,
    };
  }

  async deleteAsset(assetRef: string): Promise<void> {
    this.calls.push({ op: "deleteAsset", ref: assetRef });
    if (this.failDeletes > 0) {
      this.failDeletes--;
      throw new Error("fake video provider: delete refused");
    }
    this.deleted.add(assetRef);
    this.assets.delete(assetRef);
  }

  async createStream(input: { tenantId: string; liveId: string }): Promise<VideoStream> {
    const streamRef = `fake_stream_${input.liveId}`;
    this.streams.set(streamRef, { live: true });
    this.calls.push({ op: "createStream", ref: streamRef });
    return {
      streamRef,
      ingestUrl: "rtmps://video.invalid/live",
      streamKey: `fake_key_${randomUUID()}`,
    };
  }

  async endStream(streamRef: string): Promise<{ replayAssetRef: string | null }> {
    this.calls.push({ op: "endStream", ref: streamRef });
    this.streams.set(streamRef, { live: false });
    if (!this.recordReplays) return { replayAssetRef: null };
    const replayAssetRef = `fake_replay_${streamRef}`;
    this.assets.set(replayAssetRef, { status: "ready", durationSeconds: 5400 });
    return { replayAssetRef };
  }

  async deleteStream(streamRef: string): Promise<void> {
    this.calls.push({ op: "deleteStream", ref: streamRef });
    this.streams.delete(streamRef);
    await this.deleteAsset(`fake_replay_${streamRef}`);
  }

  // --- test helpers ---------------------------------------------------------------------------------

  setAsset(assetRef: string, asset: VideoAsset): void {
    this.assets.set(assetRef, asset);
  }

  wasDeleted(assetRef: string): boolean {
    return this.deleted.has(assetRef);
  }

  reset(): void {
    this.calls.length = 0;
    this.assets.clear();
    this.deleted.clear();
    this.streams.clear();
    this.recordReplays = true;
    this.failDeletes = 0;
  }
}
