import { appMeta } from "encore.dev";

import { FakeVideoProvider } from "./fake";
import type { VideoProvider } from "./provider";

/*
 * Which video provider is in use (ADR 0034). None is chosen yet, so:
 *   test, local, development   the fake provider (no network, nothing real is stored)
 *   staging, production        no provider — clips and live are off, and say so
 * Wiring a real provider is an adapter file here plus its `secret("…")`s, set by a human.
 */

export const fakeVideo = new FakeVideoProvider();

/** Environments where the fake may run: tests and a developer's own machine or dev cloud. */
export function fakeVideoAllowed(env: { type: string; cloud?: string } = appMeta().environment) {
  return env.type === "test" || env.type === "development" || env.cloud === "local";
}

/** The provider, or null when video is off in this environment. */
export function videoProvider(): VideoProvider | null {
  return fakeVideoAllowed() ? fakeVideo : null;
}

export const VIDEO_OFF = "Video isn't switched on for this academy yet";
