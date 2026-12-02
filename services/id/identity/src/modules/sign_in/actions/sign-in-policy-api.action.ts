import { parseSignInPolicy, type SignInPolicy } from "@academorix/domain";
import { api } from "encore.dev/api";
import { settings } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import {
  academySignInPolicy,
  forgetSignInPolicies,
  signInFloor,
  type AcademySignIn,
} from "../services/sign-in-policy.service";
import {
  OLDER_ACADEMY_KEYS,
  SIGN_IN_KEYS,
  SIGN_IN_POLICY_KEYS,
  optInCopy,
  tightenToFloor,
} from "../functions/sign-in-policy-rules.function";

/* The `security.signIn.*` endpoints (ACA-1463, ID-D13); the readers are in sign-in-policy.ts. */

/**
 * `PUT /identity/academy/sign-in-policy` — the academy (the session's, never a parameter) turns
 * its own sign-in policy on or off. On: its older settings are copied into the new keys first,
 * each only where it is stricter, then the switch is set, all recorded in the settings history as
 * the member who did it. Off: the academy goes back to its older settings; the new keys keep
 * their values for the next time.
 */
export const setAcademySignInPolicy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/identity/academy/sign-in-policy",
  },
  async (req: { on: boolean }): Promise<AcademySignIn> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", a.grantedPaths[0]?.split(".")[0] ?? null);
      if (typeof req.on !== "boolean")
        throw coded.invalidArgument("identity_sign_in_policy_on_or_off", "on: true or false");
      const rows: { layer: "tenant"; tenantId: string; key: string; value: unknown }[] = [];
      if (req.on) {
        const { tenants } = await settings.tenantValues({
          tenantIds: [a.tenantID],
          keys: [...SIGN_IN_POLICY_KEYS, ...Object.values(OLDER_ACADEMY_KEYS)],
        });
        const values = tenants[0]?.values ?? {};
        const copy = optInCopy(values, {
          sessionMaxAgeHours: values[OLDER_ACADEMY_KEYS.sessionMaxAgeHours],
          requireFor: values[OLDER_ACADEMY_KEYS.requireFor],
        });
        for (const [key, value] of Object.entries(copy))
          rows.push({ layer: "tenant", tenantId: a.tenantID, key, value });
      }
      rows.push({
        layer: "tenant",
        tenantId: a.tenantID,
        key: SIGN_IN_KEYS.realmPolicy,
        value: req.on,
      });
      await settings.importLegacyOverrides({ rows, actor: a.userID });
      forgetSignInPolicies(a.tenantID);
      return academySignInPolicy(a.tenantID);
    }),
);

/** An academy's sign-in policy, for tenancy's sign-in context (internal). */
export const academySignInPolicyInternal = api(
  { expose: false, method: "POST", path: "/internal/identity/academy-sign-in-policy" },
  async (req: { tenantId: string }): Promise<AcademySignIn> =>
    guard(() => academySignInPolicy(req.tenantId)),
);

/** A realm's saved policy held to the platform floor (internal; tenancy's organizations). */
export const signInFloorInternal = api(
  { expose: false, method: "POST", path: "/internal/identity/sign-in-floor" },
  async (req: { policy: SignInPolicy }): Promise<{ policy: SignInPolicy }> =>
    guard(async () => {
      const parsed = parseSignInPolicy(req.policy, "organization");
      if (!parsed.ok)
        throw coded.invalidArgument("identity_sign_in_policy_invalid", "not a sign-in policy");
      return { policy: tightenToFloor(parsed.policy, await signInFloor()) };
    }),
);
