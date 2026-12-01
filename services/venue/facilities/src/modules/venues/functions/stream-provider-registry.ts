import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { readAppSecret } from "../../../../../../platform/service-kit/secrets";
import { fakeLiveAllowed } from "./live-provider-env";
import type { CameraStreamProvider } from "./stream-provider";
import { CloudflareCameraStreams, parseStreamAccount } from "./stream-provider-cloudflare";
import { FakeCameraStreams } from "./stream-provider-fake";

/*
 * Which provider serves cameras that stream themselves (ACA-2830, ADR 0034):
 *   the `CloudflareStream` secret holds a valid account                          Cloudflare Stream live inputs
 *   otherwise, under `encore test` or on a developer's own machine                 the fake (no network, no picture)
 *   otherwise (staging, production, any cloud without the secret)                  none: "own stream" and "phone"
 *                                                                                  are not offered
 * The secret's value is set by a human (the same `CloudflareStream` secret community video reads); it is read only
 * through `readAppSecret`, so under `encore test` it reads as unset and tests never reach Cloudflare. The fake's rule
 * is `fakeLiveAllowed` (staging and production names refuse it whatever type Encore gives them). Cameras stay behind
 * `venue.cameras.available` and `venue.cameras`, both off everywhere: the secret alone turns nothing on.
 */

const cloudflareStream = secret("CloudflareStream");

export const fakeStreams = new FakeCameraStreams();

let cloudflare: { raw: string; provider: CloudflareCameraStreams } | null = null;

/** Pure choice (tested): a valid secret gives Cloudflare; else the fake where it may run; else none. */
export function chooseStreamProvider(
  raw: string | undefined,
  env: { name: string; type: string; cloud: string },
): CameraStreamProvider | null {
  const account = parseStreamAccount(raw);
  if (account && raw) {
    if (cloudflare?.raw !== raw)
      cloudflare = { raw, provider: new CloudflareCameraStreams(account) };
    return cloudflare.provider;
  }
  return fakeLiveAllowed(env) ? fakeStreams : null;
}

/** The provider for cameras that stream themselves here, or null when there is none. */
export function streamProvider(): CameraStreamProvider | null {
  return chooseStreamProvider(readAppSecret(cloudflareStream), appMeta().environment);
}

/**
 * The provider an input was made with, by its stored key (cleanup must reach the provider that holds the input, even
 * when another one is in use now); null when that provider is not available here.
 */
export function streamProviderFor(key: string): CameraStreamProvider | null {
  const p = streamProvider();
  return p && p.key === key ? p : null;
}
