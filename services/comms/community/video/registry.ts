import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { readAppSecret } from "../../../lib/secrets";
import { CloudflareStreamProvider, parseCloudflareStreamSecret } from "./cloudflare";
import { FakeVideoProvider } from "./fake";
import type { VideoProvider } from "./provider";

/*
 * Which video provider is in use (ADR 0034):
 *   the `CloudflareStream` secret holds a valid configuration   Cloudflare Stream
 *   otherwise, under test / local / development                 the fake (no network)
 *   otherwise (staging, production without the secret)          no provider: video is off
 *
 * The secret's value is set by a human (`tools/scripts/secrets/cloudflare-stream-setup.sh`); the
 * literal `off` (or any value that is not a full configuration) keeps video off. Under
 * `encore test` secrets read as unset (`readAppSecret`), so tests never reach Cloudflare.
 */

const cloudflareStream = secret("CloudflareStream");

export const fakeVideo = new FakeVideoProvider();

/** Environments where the fake may run: tests and a developer's own machine or dev cloud. */
export function fakeVideoAllowed(env: { type: string; cloud?: string } = appMeta().environment) {
  return env.type === "test" || env.type === "development" || env.cloud === "local";
}

let cloudflare: { raw: string; provider: CloudflareStreamProvider } | null = null;

/** The provider, or null when video is off in this environment. */
export function videoProvider(): VideoProvider | null {
  const raw = readAppSecret(cloudflareStream);
  if (raw && cloudflare?.raw === raw) return cloudflare.provider;
  const cfg = parseCloudflareStreamSecret(raw);
  if (cfg && raw) {
    cloudflare = { raw, provider: new CloudflareStreamProvider(cfg) };
    return cloudflare.provider;
  }
  return fakeVideoAllowed() ? fakeVideo : null;
}

export const VIDEO_OFF = "Video isn't switched on for this academy yet";
