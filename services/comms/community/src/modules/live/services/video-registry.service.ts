// Academorix file contract:
// Purpose: Chooses the video provider (Cloudflare Stream, the fake, or none) from the CloudflareStream secret, the platform flag and the environment.
// Boundary: what video-registry.service declares and nothing the rest of the live module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { config } from "~encore/clients";

import { readAppSecret } from "../../../../../../lib/secrets";
import {
  CloudflareStreamProvider,
  parseCloudflareStreamSecret,
} from "../drivers/cloudflare-stream.driver";
import { FakeVideoProvider } from "../drivers/fake-video.driver";
import type { VideoProvider } from "../drivers/video-provider.driver";

/*
 * Which video provider is in use (ADR 0034):
 *   the `CloudflareStream` secret holds a valid configuration
 *     AND the platform flag `community.video.available` is on   Cloudflare Stream
 *   otherwise, under test / local / development                 the fake (no network)
 *   otherwise (staging, production without the secret)          no provider: video is off
 *
 * The secret's value is set by a human (`tools/scripts/secrets/cloudflare-stream-setup.sh`); the
 * literal `off` (or any value that is not a full configuration) keeps video off. Under
 * `encore test` secrets read as unset (`readAppSecret`), so tests never reach Cloudflare.
 *
 * Why the flag: Cloudflare Stream keeps video on Cloudflare's own global network, not in the UAE.
 * The secret is platform-wide, so setting it alone would turn video on for every ready academy.
 * `community.video.available` (platform flag, off everywhere, read from the flag store: an
 * unreadable store counts as off) must also be on. See docs/runbooks/cloudflare-stream-setup.md.
 */

const cloudflareStream = secret("CloudflareStream");

export const fakeVideo = new FakeVideoProvider();

/** Environments where the fake may run: tests and a developer's own machine or dev cloud. */
export function fakeVideoAllowed(env: { type: string; cloud?: string } = appMeta().environment) {
  return env.type === "test" || env.type === "development" || env.cloud === "local";
}

let cloudflare: { raw: string; provider: CloudflareStreamProvider } | null = null;

/** The platform flag `community.video.available`; off when the flag store can't be read. */
export async function videoAvailable(): Promise<boolean> {
  try {
    const f = await config.platformCapabilityFlag({ key: "community.video.available" });
    return f.on && f.source === "store";
  } catch {
    return false;
  }
}

/**
 * Pure choice (tested): the Cloudflare provider needs a valid secret AND the flag; without both,
 * the fake where it is allowed (tests, a developer's machine), else no provider.
 */
export function chooseVideoProvider(
  raw: string | undefined,
  available: boolean,
): VideoProvider | null {
  const cfg = available ? parseCloudflareStreamSecret(raw) : null;
  if (cfg && raw) {
    if (!(cloudflare?.raw === raw))
      cloudflare = { raw, provider: new CloudflareStreamProvider(cfg) };
    return cloudflare!.provider;
  }
  if (!fakeVideoAllowed()) return null;
  const env = appMeta().environment;
  // `encore run` on a developer's machine: show a public test stream in place of real video.
  if (env.cloud === "local" && env.type !== "test") fakeVideo.sampleUrl = LOCAL_SAMPLE_STREAM;
  return fakeVideo;
}

/**
 * The provider for cleanup only (ending a stream, deleting an asset, erasure, retention): the
 * secret alone decides, never the availability flag, so video already stored outside the UAE can
 * always be removed even after the flag is switched off.
 */
export function videoCleanupProvider(): VideoProvider | null {
  return chooseVideoProvider(readAppSecret(cloudflareStream) ?? undefined, true);
}

/** The provider for new video (upload, go live, playback), or null when video is off here. */
export async function videoProvider(): Promise<VideoProvider | null> {
  const raw = readAppSecret(cloudflareStream);
  // Only a configured secret needs the flag: ask the store only then.
  return chooseVideoProvider(raw ?? undefined, raw ? await videoAvailable() : false);
}

/** Apple's public HLS example stream. Used only by the fake provider on a developer's machine. */
const LOCAL_SAMPLE_STREAM =
  "https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8";

export const VIDEO_OFF = "Video isn't switched on for this academy yet";
