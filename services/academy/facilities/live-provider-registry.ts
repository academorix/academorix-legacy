import { appMeta } from "encore.dev";

import { FakeLiveProvider } from "./live-provider-fake";
import type { LiveViewProvider } from "./live-provider";

/*
 * Which provider serves the coach live view's remote way (ACA-2833, ADR 0081):
 *   under test, on a developer's machine or in the development cloud   the fake (no network, no picture)
 *   staging and production                                             none: the remote way is not offered
 *
 * There is no real provider yet: Cloudflare Stream, our video provider (ADR 0034), does not play an SRT or RTMPS
 * input over WHEP (its WebRTC documentation, read 2026-11-29), and the plan keeps ingest on SRT or RTMPS. Choosing
 * one is the open decision in ADR 0081; it adds one adapter here and its secret.
 */

export const fakeLive = new FakeLiveProvider();

/** Environments where the fake may run: tests and a developer's own machine or dev cloud. */
export function fakeLiveAllowed(env: { type: string; cloud?: string } = appMeta().environment) {
  return env.type === "test" || env.type === "development" || env.cloud === "local";
}

/** Pure choice (tested through the service): the fake where it may run, else no provider. */
export function chooseLiveProvider(env: { type: string; cloud?: string }): LiveViewProvider | null {
  return fakeLiveAllowed(env) ? fakeLive : null;
}

/** The provider for the remote way, or null when there is none here (the remote way is then not offered). */
export function liveViewProvider(): LiveViewProvider | null {
  return chooseLiveProvider(appMeta().environment);
}
