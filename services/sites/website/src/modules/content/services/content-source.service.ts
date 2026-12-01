import { appMeta } from "encore.dev";

import { assertFakesAllowed, fakeProviders, providerEnvKind } from "#lib/provider-mode";
import { SanityContentStore } from "./content-sanity.service";
import { fakeContent, type ContentStore } from "../functions/content-store.function";

/*
 * Which content engine this process talks to, by the provider-mode convention
 * (`services/platform/service-kit/provider-mode.ts`, which says local = live): the in-memory fake only where fakes are
 * allowed and selected, that is `encore test` and preview environments (`fakeProviders()`); Sanity
 * everywhere else (local, development, staging, production), where a missing `SanityOpsToken` answers
 * "not configured" (a 503 with a stable code) instead of falling back to anything. For local work either
 * set the token for the local environment (Infisical, then the repo's sync script) or use a preview.
 */

let override: ContentStore | null = null;
let sanity: SanityContentStore | null = null;

export function contentStore(): ContentStore {
  if (override) return override;
  if (providerEnvKind(appMeta().environment) === "test" || fakeProviders()) return fakeContent();
  return (sanity ??= new SanityContentStore());
}

/** Tests may install their own store (refused outside tests and previews); null clears it. */
export function overrideContentStore(s: ContentStore | null): void {
  assertFakesAllowed("overriding the content store");
  override = s;
}
