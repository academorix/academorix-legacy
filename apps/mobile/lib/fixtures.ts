import type { AcademorixClient } from "@academorix/api";
import { createFixtureClient } from "@academorix/api/fixtures";
import { createFixtureIdentityClient } from "@academorix/identity/fixtures";
import { secureTokenStore } from "@academorix/identity/native";
import * as SecureStore from "expo-secure-store";

/*
 * Everything in the app that runs on demo data, in ONE module. `lib/api.ts` and friends
 * `require` it only when `EXPO_PUBLIC_APP_ENV` is not staging / production, so those builds
 * contain none of it: not the fixture world, not the demo identity.
 */

export const createFixtureApi = (): AcademorixClient => createFixtureClient({ latencyMs: 350 });

/** A light client for the live adapter's shadow (no latency). */
export const shadowFixture = (): AcademorixClient => createFixtureClient({ latencyMs: 0 });

export const createFixtureIdentity = (
  api: AcademorixClient,
): ReturnType<typeof createFixtureIdentityClient> =>
  createFixtureIdentityClient(
    { api },
    { surface: "mobile", tokenStore: secureTokenStore(SecureStore, "academorix.session") },
  );
