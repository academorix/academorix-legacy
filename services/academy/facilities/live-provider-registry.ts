import { appMeta } from "encore.dev";

import { FakeLiveProvider } from "./live-provider-fake";
import { fakeLiveAllowed } from "./live-provider-env";
import type { LiveViewProvider } from "./live-provider";

/*
 * Which provider serves the coach live view's remote way (ACA-2833, ADR 0081):
 *   under `encore test` or on a developer's own machine          the fake (no network, no picture)
 *   every cloud environment (staging, production, dev, preview)  none: the remote way is not offered
 * The rule is `fakeLiveAllowed` (`live-provider-env.ts`): staging and production names refuse the fake whatever type
 * Encore gives them.
 *
 * The real provider: Cloudflare Stream, our video provider (ADR 0034), does not play an SRT or RTMPS input over WHEP,
 * and ingest stays SRT or RTMPS. The owner picked option (a) in ADR 0081, our own SRT to WHEP media server in the
 * region; it is built in its own follow-up and adds one adapter here. Until then staging and production have none.
 */

export const fakeLive = new FakeLiveProvider();

/** The fake where it may run, else no provider. */
export function chooseLiveProvider(env: {
  name: string;
  type: string;
  cloud: string;
}): LiveViewProvider | null {
  return fakeLiveAllowed(env) ? fakeLive : null;
}

/** The provider for the remote way, or null when there is none here (the remote way is then not offered). */
export function liveViewProvider(): LiveViewProvider | null {
  return chooseLiveProvider(appMeta().environment);
}
