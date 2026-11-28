import { appMeta } from "encore.dev";

import { FakeImageModeration } from "./fake";
import type { ImageModerationProvider } from "./provider";
import { SafeSearchProvider } from "./safesearch";

/*
 * Which image moderation provider runs (CTO decision 26 Nov, ACA-987):
 *   tests and a developer's machine (`encore run`)      the fake (no network)
 *   any environment on GCP                              Google Cloud Vision SafeSearch
 *   a development environment elsewhere                 the fake
 *   anything else (AWS before Rekognition is wired)     none: every photo post is held for a
 *                                                       moderator ("a failed scan holds")
 * No secret: SafeSearch is signed with the service's own GCP identity.
 */

export const fakeImageModeration = new FakeImageModeration();
let safeSearch: SafeSearchProvider | null = null;

/** Pure choice (tested). */
export function chooseImageModeration(env: {
  type: string;
  cloud?: string;
}): "fake" | "google-safesearch" | null {
  if (env.type === "test" || env.cloud === "local") return "fake";
  if (env.cloud === "gcp") return "google-safesearch";
  if (env.type === "development") return "fake";
  return null;
}

/** The provider here, or null (no provider: photo posts wait for a moderator). */
export function imageModerationProvider(
  env: { type: string; cloud?: string } = appMeta().environment,
): ImageModerationProvider | null {
  const key = chooseImageModeration(env);
  if (key === "fake") return fakeImageModeration;
  if (key === "google-safesearch") return (safeSearch ??= new SafeSearchProvider());
  return null;
}
