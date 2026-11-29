import { SIGNUP_INVITE_ONLY_SETTING_KEY } from "@academorix/domain";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { envConfig } from "../../../../../../lib/env-config";
import { guard } from "../../../../../../lib/errors";

/*
 * Is self-serve sign-up by invitation only? (ACA-2135, owner scope of 23 Nov 2026.)
 *
 *   the Ops-global setting `signup.inviteOnly` (declared by identity, platform scope, operators
 *   only), OFF by default: sign-up is open, and every new academy starts its trial (founding while
 *   places remain) with no invitation.
 *   the environment's `envConfig().signupOpen` (true only in a local or `encore test` sandbox)
 *   still forces sign-up open there, whatever the setting says; in staging and production it is
 *   false, so the setting alone decides.
 *
 * So: invite-only = setting ON and not a sandbox. Read through the Settings Service and kept 60 s
 * in process (a change applies within a minute, without a deploy). When the Settings Service can't
 * answer, the last known value applies, else the default (open), and a warning is logged.
 *
 * Read by identity itself (POST /signup/account and Better Auth's account-creation hook, GET
 * /signup/availability) and, through `POST /internal/identity/signup-policy`, by tenancy (POST
 * /signup/academy: an invitation code is required only while this is true) and website (the
 * public catalogue's `signup.inviteOnly`, which turns the landing's "Start free trial" into
 * "Book a demo").
 */

const TTL_MS = 60_000;
let cache: { at: number; on: boolean } | null = null;
let forTest: boolean | null = null;

/** Test seam (`encore test` only): pin the answer (`true` / `false`), or `null` to read it again. */
export function overrideSignupInviteOnly(on: boolean | null): void {
  forTest = on;
  cache = null;
}

/** Forget the cached setting (a test that writes it reads it back at once). */
export function forgetSignupPolicy(): void {
  cache = null;
}

/** The Ops setting's own value (60 s in process), before the sandbox rule. */
export async function inviteOnlySetting(now = Date.now()): Promise<boolean> {
  if (cache && now - cache.at < TTL_MS) return cache.on;
  let on: boolean;
  try {
    const r = await settings.platformValues({ keys: [SIGNUP_INVITE_ONLY_SETTING_KEY] });
    on = r.values[SIGNUP_INVITE_ONLY_SETTING_KEY] === true;
  } catch (e) {
    warn("sign-up policy unavailable; the last known value or the default (open) applies", {
      error: e instanceof Error ? e.message : String(e),
    });
    on = cache?.on ?? false;
  }
  cache = { at: now, on };
  return on;
}

/** True while self-serve sign-up needs an invitation (the setting is on, outside a sandbox). */
export async function signupInviteOnly(): Promise<boolean> {
  if (forTest !== null) return forTest;
  if (envConfig().signupOpen) return false;
  return inviteOnlySetting();
}

/** `POST /internal/identity/signup-policy`: the sign-up policy in force, for tenancy and website. */
export const signupPolicy = api(
  { expose: false, method: "POST", path: "/internal/identity/signup-policy" },
  async (): Promise<{ inviteOnly: boolean }> =>
    guard(async () => ({ inviteOnly: await signupInviteOnly() })),
);
