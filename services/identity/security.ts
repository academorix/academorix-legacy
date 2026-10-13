import { fromPublicId } from "@academorix/db";
import {
  DEFAULT_GRACE_DAYS,
  factorRequirement,
  PROTECTED_ROLES,
  type AcceptedFactor,
  type ProtectedRole,
} from "@academorix/identity";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { iam, settings } from "~encore/clients";

import { envConfig } from "../lib/env-config";
import { caller } from "../lib/authz";
import { guard } from "../lib/errors";
import { idempotent } from "../lib/idempotency";
import { getAuth } from "./better-auth";
import { idempotencyStore } from "./cache";
import { db } from "./db";
import { withUser } from "./membership-store";

/*
 * The member's own sign-in factors (spec 044 Requirements 6 + 7; L.37).
 *
 *   GET  /identity/me/security                      factor status + the active academy's rule
 *   POST /identity/me/passkeys/native/options       start a native (iOS / Android) passkey
 *   POST /identity/me/passkeys/native/verify        finish it
 *
 * Status: passkeys, two-step (TOTP) and how many backup codes are left, plus the requirement
 * the active academy's Security Policy (settings `security.factor.requireFor` / `.graceDays`)
 * puts on the caller's roles there. The grace period starts the first time identity sees the
 * policy apply to the member (memberships.factor_grace_started_at) and is cleared when it stops
 * applying. Nothing comes from the request: user, tenant and roles are AuthData's.
 *
 * Native passkeys: the browser ceremony (console) goes straight to Better Auth. The app's
 * platform ceremony reports a different WebAuthn origin (iOS `https://<rp id>`, Android
 * `android:apk-key-hash:…`) and carries no cookie, so identity runs Better Auth's two passkey
 * endpoints server-side for it: the challenge travels back to the app as an opaque value and
 * the origin is accepted only from `envConfig().passkeyNativeOrigins`.
 */

export type FactorRequirementWire = "none" | "recommended" | "required";

export interface MySecurityWire {
  passkeys: number;
  /** Two-step verification (TOTP) is on. */
  totp: boolean;
  /** Unused backup codes; null when two-step is off. */
  backupCodesRemaining: number | null;
  /** required: the active academy's policy covers a role the caller holds there. */
  requirement: FactorRequirementWire;
  /** required and not yet enrolled: when the grace period ends (ISO). */
  graceEndsAt: string | null;
  /** required and the grace period is over: the next sign-in asks for enrolment first. */
  enrolmentDue: boolean;
  /** Factors that satisfy the requirement (both when nothing is required). */
  accepted: AcceptedFactor[];
}

interface PolicyValues {
  requireFor: readonly string[];
  graceDays: number;
}

/** Pure: the status from the caller's roles, the academy policy and their factors. */
export function securityStatusFrom(input: {
  roles: readonly string[];
  policy: PolicyValues | null;
  graceStartedAt: Date | null;
  factors: { passkeys: number; totp: boolean };
  backupCodesRemaining: number | null;
  now: Date;
}): MySecurityWire {
  const base = {
    passkeys: input.factors.passkeys,
    totp: input.factors.totp,
    backupCodesRemaining: input.factors.totp ? input.backupCodesRemaining : null,
  };
  const applies = !!input.policy && input.roles.some((r) => input.policy!.requireFor.includes(r));
  if (applies && input.graceStartedAt) {
    const started = input.graceStartedAt.toISOString();
    // Evaluated without factors so the deadline is known even after enrolment.
    const gate = factorRequirement(
      [
        {
          roles: input.roles,
          policy: {
            requireFactorFor: input.policy!.requireFor as ProtectedRole[],
            graceDays: input.policy!.graceDays,
            acceptedFactors: ["totp", "passkey"],
            activatedAt: started,
          },
          firstSignInAfterPolicy: started,
        },
      ],
      { totp: false, passkeys: 0 },
      input.now,
    );
    const enrolled = input.factors.totp || input.factors.passkeys > 0;
    if (gate.kind === "grace" || gate.kind === "enrol_required")
      return {
        ...base,
        requirement: "required",
        graceEndsAt: enrolled ? null : gate.kind === "grace" ? gate.graceEndsAt : gate.graceEndedAt,
        enrolmentDue: !enrolled && gate.kind === "enrol_required",
        accepted: gate.accepted,
      };
  }
  const staff = input.roles.some((r) => (PROTECTED_ROLES as readonly string[]).includes(r));
  return {
    ...base,
    requirement: staff ? "recommended" : "none",
    graceEndsAt: null,
    enrolmentDue: false,
    accepted: ["totp", "passkey"],
  };
}

async function academyPolicy(): Promise<PolicyValues | null> {
  try {
    const set = await settings.effectiveInternal({ scope: "tenant" });
    const v = (k: string) => set.entries.find((e) => e.key === k)?.value;
    const requireFor = v("security.factor.requireFor");
    const graceDays = v("security.factor.graceDays");
    return {
      requireFor: Array.isArray(requireFor) ? requireFor.filter((r) => typeof r === "string") : [],
      graceDays: typeof graceDays === "number" ? graceDays : DEFAULT_GRACE_DAYS,
    };
  } catch (e) {
    // Settings unavailable: report factors without a requirement rather than fail the page.
    warn("me/security: settings unavailable", { error: String(e) });
    return null;
  }
}

/** Stamp (or clear) the grace start on the caller's membership of the active academy. */
export async function graceStart(
  userID: string,
  tenantID: string,
  applies: boolean,
): Promise<Date | null> {
  return withUser(userID, async (em) => {
    const params = [fromPublicId("user", userID), fromPublicId("tenant", tenantID)];
    const rows = applies
      ? await em.execute<{ at: Date | null }[]>(
          `UPDATE memberships SET factor_grace_started_at = COALESCE(factor_grace_started_at, now())
           WHERE user_id = ?::uuid AND tenant_id = ?::uuid AND status = 'active'
           RETURNING factor_grace_started_at AS at`,
          params,
        )
      : await em.execute(
          `UPDATE memberships SET factor_grace_started_at = NULL
           WHERE user_id = ?::uuid AND tenant_id = ?::uuid AND factor_grace_started_at IS NOT NULL`,
          params,
        );
    const at = (rows as { at?: Date | string | null }[])[0]?.at;
    return at ? new Date(at) : null;
  });
}

async function backupCodesLeft(userUuid: string): Promise<number | null> {
  try {
    const r = await getAuth().api.viewBackupCodes({ body: { userId: userUuid } });
    return r.backupCodes.length;
  } catch {
    return null;
  }
}

/** `GET /identity/me/security` — the caller's factors and the active academy's requirement. */
export const mySecurity = api(
  { expose: true, auth: true, method: "GET", path: "/identity/me/security" },
  async (): Promise<MySecurityWire> =>
    guard(async () => {
      const a = caller();
      const uid = fromPublicId("user", a.userID);
      const row = await db.queryRow<{ passkeys: number; totp: boolean | null }>`
        SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${uid}) AS passkeys,
               (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${uid}) AS totp`;
      const factors = { passkeys: row?.passkeys ?? 0, totp: row?.totp === true };
      // Enrolment due (BL 3.1): AuthData's grants were removed, so the roles come from iam.
      const grants =
        a.tenantID && a.factorEnrolmentDue
          ? (await iam.resolve({ userID: a.userID, tenantID: a.tenantID })).grants
          : a.grants;
      const roles = a.tenantID ? grants.flatMap((g) => (g.role ? [g.role] : [])) : [];
      const policy = a.tenantID ? await academyPolicy() : null;
      const applies = !!policy && roles.some((r) => policy.requireFor.includes(r));
      const graceStartedAt =
        a.tenantID && policy ? await graceStart(a.userID, a.tenantID, applies) : null;
      return securityStatusFrom({
        roles,
        policy,
        graceStartedAt,
        factors,
        backupCodesRemaining: factors.totp ? await backupCodesLeft(uid) : null,
        now: new Date(Math.max(Date.now(), graceStartedAt?.getTime() ?? 0)),
      });
    }),
);

// --- native passkeys ------------------------------------------------------------------------

export interface PasskeyCredentialDescriptorWire {
  id: string;
  type: string;
  transports?: string[];
}

/** PublicKeyCredentialCreationOptionsJSON (what the platform passkey API takes). */
export interface PasskeyCreationOptionsWire {
  challenge: string;
  rp: { name: string; id?: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: { alg: number; type: string }[];
  timeout?: number;
  excludeCredentials?: PasskeyCredentialDescriptorWire[];
  authenticatorSelection?: {
    authenticatorAttachment?: string;
    residentKey?: string;
    requireResidentKey?: boolean;
    userVerification?: string;
  };
  attestation?: string;
}

export interface NativePasskeyOptionsResponse {
  options: PasskeyCreationOptionsWire;
  /** Opaque; send it back with the result. Useless without this session. */
  challenge: string;
}

/** RegistrationResponseJSON from the platform passkey API. */
export interface NativePasskeyRegistrationWire {
  id: string;
  rawId: string;
  type: string;
  authenticatorAttachment?: string;
  response: {
    clientDataJSON: string;
    attestationObject: string;
    transports?: string[];
    authenticatorData?: string;
    publicKey?: string;
    publicKeyAlgorithm?: number;
  };
  clientExtensionResults?: { credProps?: { rk?: boolean } };
}

export interface NativePasskeyVerifyRequest {
  authorization: Header<"Authorization">;
  idempotencyKey: Header<"Idempotency-Key">;
  challenge: string;
  name?: string;
  response: NativePasskeyRegistrationWire;
}

export interface PasskeySummaryWire {
  id: string;
  name: string | null;
  createdAt: string;
  deviceType: string | null;
}

const NOT_CONFIGURED = "passkeys aren't set up for this app on this platform yet";

/** The origin the platform wrote into clientDataJSON, if it is one this app may report. */
export function nativeOriginOf(
  clientDataJSON: string,
  allowed: readonly string[],
  ceremony: "webauthn.create" | "webauthn.get" = "webauthn.create",
): string | null {
  try {
    const data = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString("utf8")) as {
      origin?: unknown;
      type?: unknown;
    };
    if (data.type !== ceremony || typeof data.origin !== "string") return null;
    return allowed.includes(data.origin) ? data.origin : null;
  } catch {
    return null;
  }
}

/** The passkey challenge cookie (`name=value`) Better Auth set, from a Set-Cookie list. */
export function challengeCookie(setCookies: readonly string[]): string | null {
  for (const c of setCookies) {
    const pair = c.split(";")[0]!.trim();
    const name = pair.slice(0, pair.indexOf("="));
    if (name.includes("passkey") && pair.length > name.length + 1) return pair;
  }
  return null;
}

export const CHALLENGE = /^[\w.-]*passkey[\w.-]*=[^;\s,]+$/;

function failed(e: unknown): never {
  const status = (e as { statusCode?: number; status?: unknown }).statusCode;
  if (status === 401) throw APIError.unauthenticated("sign in again to add a passkey");
  if (status === 403) throw APIError.permissionDenied("sign in again to add a passkey");
  throw APIError.invalidArgument("the passkey couldn't be verified; try again");
}

/** `POST /identity/me/passkeys/native/options` — creation options for the platform ceremony. */
export const nativePasskeyOptions = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/passkeys/native/options" },
  async (req: { authorization: Header<"Authorization"> }): Promise<NativePasskeyOptionsResponse> =>
    guard(async () => {
      caller();
      const r = await getAuth()
        .api.generatePasskeyRegistrationOptions({
          headers: new Headers({ authorization: req.authorization }),
          returnHeaders: true,
        })
        .catch(failed);
      const challenge = challengeCookie(r.headers.getSetCookie());
      if (!challenge) throw APIError.internal("passkey challenge missing");
      return { options: r.response as unknown as PasskeyCreationOptionsWire, challenge };
    }),
);

/** `POST /identity/me/passkeys/native/verify` — store the passkey the platform created. */
export const nativePasskeyVerify = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/passkeys/native/verify" },
  async (req: NativePasskeyVerifyRequest): Promise<PasskeySummaryWire> =>
    guard(async () => {
      const a = caller();
      if (!CHALLENGE.test(req.challenge)) throw APIError.invalidArgument("challenge is invalid");
      const name = req.name?.trim().slice(0, 60) || undefined;
      const origin = nativeOriginOf(
        req.response.response.clientDataJSON,
        envConfig().passkeyNativeOrigins,
      );
      if (!origin) throw APIError.failedPrecondition(NOT_CONFIGURED);
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `nativePasskeyVerify:${a.userID}`, key: req.idempotencyKey },
        async () => {
          const pk = (await getAuth()
            .api.verifyPasskeyRegistration({
              headers: new Headers({
                authorization: req.authorization,
                cookie: req.challenge,
                origin,
              }),
              body: { response: req.response, ...(name ? { name } : {}) },
            })
            .catch(failed)) as {
            id: string;
            name?: string | null;
            createdAt?: Date | string | null;
            deviceType?: string | null;
          };
          return {
            id: pk.id,
            name: pk.name ?? null,
            createdAt: pk.createdAt ? new Date(pk.createdAt).toISOString() : "",
            deviceType: pk.deviceType ?? null,
          };
        },
      );
    }),
);
