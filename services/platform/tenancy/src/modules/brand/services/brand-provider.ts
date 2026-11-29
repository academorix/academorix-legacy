import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { httpsHop, type Hop } from "../../../../../../lib/guarded-fetch";
import { readAppSecret } from "../../../../../../lib/secrets";
import { contextDevProvider, type BrandProvider } from "../functions/brand-context-dev";
import { fakeBrandProvider } from "../../../__tests__/fake-brand";

export {
  BrandProviderError,
  type BrandLookup,
  type BrandProvider,
} from "../functions/brand-context-dev";

/*
 * Which brand provider brand import uses (docs/plans/ai-assistant-phases-2026-11-11.md item 12).
 * Academorix never fetches the academy's website itself: it sends the bare domain to context.dev
 * (brand-context-dev.ts) and reads back its public brand profile.
 *
 * - `ContextDevApiKey` is an Encore secret a human sets; read only through `readAppSecret` (so it
 *   is always unset under `encore test`). Without it the live provider is null and the endpoint
 *   says brand import isn't configured.
 * - Under `encore test` the only provider is the fake (`fake-brand.ts`): no test reaches the
 *   network, and none reads the secret.
 */

const apiKey = secret("ContextDevApiKey");

const isTestEnv = () => appMeta().environment.type === "test";

let override: BrandProvider | null = null;

/** The test seam (a test scripts answers through it). Refuses outside `encore test`. */
export function overrideBrandProvider(p: BrandProvider | null) {
  if (p && !isTestEnv()) throw new Error("overrideBrandProvider is for tests only");
  override = p;
}

/**
 * The provider brand import uses: a test's override, else the fake under `encore test`, else
 * context.dev when its key is set, else null (not configured).
 */
export function brandProvider(): BrandProvider | null {
  if (override) return override;
  if (isTestEnv()) return fakeBrandProvider();
  const key = readAppSecret(apiKey);
  return key ? contextDevProvider(key) : null;
}

let logoHop: Hop | null = null;

/** The logo download's network test seam (a fake answer, never the real one). Tests only. */
export function overrideBrandLogoHop(h: Hop | null) {
  if (h && !isTestEnv()) throw new Error("overrideBrandLogoHop is for tests only");
  logoHop = h;
}

/**
 * The network the logo download uses: a test's fake, else (under `encore test`) a hop that
 * refuses everything so no test reaches the network, else the real guarded https hop.
 */
export function brandLogoHop(): Hop {
  if (logoHop) return logoHop;
  if (isTestEnv())
    return async () => ({ status: 599, location: null, contentType: "", body: Buffer.alloc(0) });
  return httpsHop;
}
