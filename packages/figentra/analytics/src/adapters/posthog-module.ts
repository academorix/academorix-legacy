import type { PostHogWebClient } from "./posthog-web";

/**
 * Loads posthog-js as a bundled npm module, for an app that ships the SDK in its own bundle (the
 * landing). The adapter calls it only after consent. The console does not use it: it loads
 * PostHog's pinned build from PostHog's asset host instead (`posthogScriptLoader`), so its bundle
 * holds no posthog-js.
 */
export async function loadPostHogModule(): Promise<PostHogWebClient> {
  return (await import("posthog-js")).default;
}
