import { appMeta } from "encore.dev";

import { assertFakesAllowed, providerEnvKind } from "../../lib/provider-mode";
import { SanityContentStore } from "./content-sanity";
import { fakeContent, type ContentStore } from "./content-store";

/*
 * Which content engine this process talks to, by the provider-mode convention
 * (`services/lib/provider-mode.ts`): the in-memory fake in tests, local work and preview environments;
 * Sanity everywhere else (development, staging, production), where a missing `SanityOpsToken` answers
 * "not configured" (a 503 with a stable code) instead of falling back to anything.
 */

let override: ContentStore | null = null;
let sanity: SanityContentStore | null = null;

export function contentStore(): ContentStore {
  if (override) return override;
  const kind = providerEnvKind(appMeta().environment);
  if (kind === "local" || kind === "test" || kind === "preview") return fakeContent();
  return (sanity ??= new SanityContentStore());
}

/** Tests may install their own store (refused outside tests and previews); null clears it. */
export function overrideContentStore(s: ContentStore | null): void {
  assertFakesAllowed("overriding the content store");
  override = s;
}
