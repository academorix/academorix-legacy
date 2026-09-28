import { createFixtureIdentityClient, createMagicLinkOutbox } from "@academorix/identity/fixtures";
import { localStorageTokenStore } from "@academorix/identity/web";

import { api } from "./api";

/**
 * The console's identity client — the fixture adapter today (demo accounts, any password,
 * magic links land in `magicLinkOutbox`), `createWebIdentityClient` (Better Auth, cookie
 * session) later behind the same `IdentityClient` interface.
 */
export const magicLinkOutbox = createMagicLinkOutbox();

export const identity = createFixtureIdentityClient(
  { api },
  {
    surface: "console",
    tokenStore: localStorageTokenStore("academorix.console.token"),
    outbox: magicLinkOutbox,
  },
);
