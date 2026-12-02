import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { DEFAULT_GRACE_DAYS } from "@academorix/identity";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { iam, settings } from "~encore/clients";

import { envConfig } from "#lib/env-config";
import { caller, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { getAuth } from "../../identity/services/better-auth.service";
import { unusedBackupCodes } from "../../identity/actions/backup-codes";
import { idempotencyStore } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { laterOf, recoveryEnrolUntilOf } from "../../identity/actions/member-recovery-store";
import { SECOND_FACTOR_REQUIRED } from "../../identity/actions/member-factor-rule";
import { getOrm } from "../../../database/orm";
import {
  historyCountryOf,
  historyMethodOf,
  historyOutcomeOf,
  historySince,
  type SignInOutcome,
} from "../../identity/actions/sign-in-history-rule";
import {
  graceStart,
  resetEnrolUntilOf,
  securityStatusFrom,
  type MySecurityWire,
  type PolicyValues,
} from "../functions/security-status.function";
import { emailCodeBarred, emailStepUpGate } from "../../step_up/actions/step-up.action";
import { emailCodeOffered, type EmailStepUpFacts } from "../../identity/actions/step-up-email-rule";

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

/** Unused backup codes (identity's own table, backup-codes.ts); null when they can't be counted. */
async function backupCodesLeft(userUuid: string): Promise<number | null> {
  try {
    return await unusedBackupCodes(userUuid);
  } catch {
    return null;
  }
}

/**
 * `GET /identity/me/security` — the caller's factors and the active academy's requirement.
 * `lock-open`: the lock screen asks which factors can unlock (session-lock.ts).
 */
export const mySecurity = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/identity/me/security",
    tags: ["lock-open"],
  },
  async (): Promise<MySecurityWire> =>
    guard(async () => {
      const a = caller();
      const uid = fromPublicId("user", a.userID);
      const row = await db.queryRow<{
        passkeys: number;
        totp: boolean | null;
        password: boolean;
      }>`
        SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${uid}) AS passkeys,
               (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${uid}) AS totp,
               EXISTS (SELECT 1 FROM account WHERE "userId" = ${uid}
                         AND "providerId" = 'credential' AND password IS NOT NULL) AS password`;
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
      // An academy's reset of this member (ACA-2767): its set-up window, read only while they have
      // no factor (an enrolled member has nothing to set up).
      // A completed self-serve recovery (ACA-2768) opens the same kind of window, account-wide.
      const resetEnrolUntil =
        a.tenantID && factors.passkeys === 0 && !factors.totp
          ? laterOf(await resetEnrolUntilOf(a.userID, a.tenantID), await recoveryEnrolUntilOf(uid))
          : null;
      return {
        ...securityStatusFrom({
          roles,
          policy,
          graceStartedAt,
          factors,
          backupCodesRemaining:
            factors.totp || factors.passkeys > 0 ? await backupCodesLeft(uid) : null,
          now: new Date(Math.max(Date.now(), graceStartedAt?.getTime() ?? 0)),
          resetEnrolUntil,
        }),
        hasPassword: row?.password === true,
        // The same rule as the step-up endpoints, per action (CTO ruling 30 Nov); never for an
        // operator (ACA-2901 f3). A "Confirm it's you" reads `emailCode`, the lock screen
        // `emailCodeUnlock` (a passkey-only member's escape, whatever the flag).
        ...(await emailCodeAnswers({
          operator: Boolean(a.operator),
          barred: emailCodeBarred(a),
          enrolled: factors.totp || factors.passkeys > 0,
          passkeyOnly: factors.passkeys > 0 && !factors.totp,
        })),
      };
    }),
);

/**
 * The two emailed-code answers of `GET /identity/me/security` (CTO ruling 30 Nov): a step-up's and
 * the lock screen's. The flag is read at most once.
 */
async function emailCodeAnswers(
  f: Omit<EmailStepUpFacts, "forEnrolled" | "unlocking">,
): Promise<{ emailCode: boolean; emailCodeUnlock: boolean }> {
  let flag: Promise<boolean> | null = null;
  const readFlag = () => (flag ??= emailStepUpGate.read());
  return {
    emailCode: await emailCodeOffered({ ...f, unlocking: false }, readFlag),
    emailCodeUnlock: await emailCodeOffered({ ...f, unlocking: true }, readFlag),
  };
}

/**
 * Internal: whether the caller's account has a second factor enrolled — a passkey or two-step
 * verification (row 20.7). Money moments ask it through platform/service-kit/step-up.ts
 * `requireEnrolledSecondFactor` when the session itself carries no factor; never cached, so
 * enrolling unblocks the very next request. The user is AuthData's, never a parameter.
 */
export const secondFactorEnrolled = api(
  { expose: false, auth: true, method: "GET", path: "/internal/identity/me/second-factor" },
  async (): Promise<{ enrolled: boolean }> =>
    guard(async () => {
      const uid = fromPublicId("user", caller().userID);
      const row = await db.queryRow<{ passkeys: number; totp: boolean | null }>`
        SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${uid}) AS passkeys,
               (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${uid}) AS totp`;
      return { enrolled: (row?.passkeys ?? 0) > 0 || row?.totp === true };
    }),
);

// --- sign-in history (BL 12.10; ACA-2771) ----------------------------------------------------

export interface SignInEventWire {
  /** ISO time of the sign-in. */
  at: string;
  /** Coarse labels only ("Chrome", "macOS"); never a user agent or IP. */
  browser: string | null;
  os: string | null;
  /** First time this device signed in to the account. */
  newDevice: boolean;
}

/** One row of the person's own history: a sign-in, or a refused password try (ACA-2771). */
export interface MySignInEventWire extends SignInEventWire {
  /** How it was made (`password`, `passkey`, `email_link`, `email_code`, `google`, `apple`, `uae_pass`, `sso`); null when not recorded. */
  method: string | null;
  /** The edge's ISO 3166 country code (a country only: never a city or an IP); null when unknown. */
  country: string | null;
  /** `succeeded`; `password_failed` (a wrong password); `locked` (the try that paused password sign-in). */
  outcome: SignInOutcome;
}

export interface SignInHistoryRequest {
  limit?: number;
  /** `nextCursor` of the previous page. */
  cursor?: string;
}

export interface SignInHistoryResponse {
  items: MySignInEventWire[];
  nextCursor: string | null;
}

/**
 * `GET /identity/me/security/history` — the caller's own sign-ins and refused password tries of the
 * last 90 days, newest first (device label, method, country, outcome).
 */
export const mySignInHistory = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/identity/me/security/history",
  },
  async (req: SignInHistoryRequest): Promise<SignInHistoryResponse> =>
    guard(async () => {
      const uid = fromPublicId("user", caller().userID);
      const limit = Math.min(Math.max(req.limit ?? 20, 1), 100);
      const before = req.cursor ? new Date(req.cursor) : null;
      if (before && Number.isNaN(before.getTime()))
        throw coded.invalidArgument("identity_invalid_cursor", "invalid cursor");
      const since = historySince(Date.now());
      const rows: {
        at: Date;
        browser: string | null;
        os: string | null;
        newDevice: boolean;
        method: string | null;
        country: string | null;
        outcome: string;
      }[] = [];
      for await (const r of db.query<(typeof rows)[number]>`
        SELECT occurred_at AS "at", browser, os, new_device AS "newDevice", method, country, outcome
        FROM sign_in_events
        WHERE user_id = ${uid} AND occurred_at >= ${since}
          AND (${before}::timestamptz IS NULL OR occurred_at < ${before})
        ORDER BY occurred_at DESC LIMIT ${limit + 1}`)
        rows.push(r);
      const page = rows.slice(0, limit).map((r) => ({
        at: r.at.toISOString(),
        browser: r.browser,
        os: r.os,
        newDevice: r.newDevice,
        method: historyMethodOf(r.method),
        country: historyCountryOf(r.country),
        outcome: historyOutcomeOf(r.outcome),
      }));
      const last = page.at(-1);
      return { items: page, nextCursor: rows.length > limit && last ? last.at : null };
    }),
);

// --- academy sign-ins (row 12.33) -----------------------------------------------------------

export interface AcademySignInWire extends SignInEventWire {
  /** The member who signed in (`usr_…`) and their display name. */
  userId: string;
  name: string;
}

export interface AcademySignInsResponse {
  items: AcademySignInWire[];
  nextCursor: string | null;
}

/**
 * `GET /identity/security/sign-ins` — recent sign-ins of the active academy's members, newest
 * first (Settings → Security). `audit.view` (owner / admin). The academy comes from AuthData;
 * memberships RLS plus the explicit tenant filter keep other academies' members out. Same
 * coarse device labels as the member's own history — never a user agent or IP.
 */
export const academySignIns = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/identity/security/sign-ins" },
  async (req: SignInHistoryRequest): Promise<AcademySignInsResponse> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "audit.view", null);
      const limit = Math.min(Math.max(req.limit ?? 20, 1), 100);
      const before = req.cursor ? new Date(req.cursor) : null;
      if (before && Number.isNaN(before.getTime()))
        throw coded.invalidArgument("identity_invalid_cursor", "invalid cursor");
      type Row = {
        at: Date | string;
        browser: string | null;
        os: string | null;
        newDevice: boolean;
        userId: string;
        name: string | null;
      };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<Row[]>(
          `SELECT e.occurred_at AS "at", e.browser, e.os, e.new_device AS "newDevice",
                  e.user_id AS "userId", u.name
             FROM sign_in_events e
             JOIN memberships m ON m.user_id::text = e.user_id
             JOIN "user" u ON u.id = e.user_id
            WHERE m.tenant_id = ?::uuid AND m.status = 'active' AND e.outcome = 'succeeded'
              AND (?::timestamptz IS NULL OR e.occurred_at < ?::timestamptz)
            ORDER BY e.occurred_at DESC LIMIT ?`,
          [fromPublicId("tenant", a.tenantID), before, before, limit + 1],
        ),
      );
      const page = rows.slice(0, limit).map((r) => ({
        at: new Date(r.at).toISOString(),
        browser: r.browser,
        os: r.os,
        newDevice: r.newDevice,
        userId: toPublicId("user", r.userId),
        name: r.name ?? "",
      }));
      return { items: page, nextCursor: rows.length > limit ? page[limit - 1]!.at : null };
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

/**
 * The passkey the platform created, plus (ACA-2764) the backup codes issued with it: ten new
 * codes when the account had none left or enrolled through recovery, else none. Shown once by the
 * app; a replayed request (same idempotency key) answers without them, so they are never kept.
 */
export interface NativePasskeyVerifyResponse extends PasskeySummaryWire {
  backupCodes: string[];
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
  // ACA-2437: the account already has a second factor and this session proved none. The app opens
  // "Confirm it's you" (step-up, or a passkey sign-in) and tries again.
  if (status === 403 && (e as { body?: { code?: unknown } }).body?.code === SECOND_FACTOR_REQUIRED)
    throw coded.permissionDenied(
      "identity_second_factor_required",
      "confirm it's you first: use your authenticator, or sign in again with your passkey",
    );
  if (status === 401)
    throw coded.unauthenticated(
      "identity_sign_in_again_to_add_passkey",
      "sign in again to add a passkey",
    );
  if (status === 403)
    throw coded.permissionDenied(
      "identity_sign_in_again_to_add_passkey",
      "sign in again to add a passkey",
    );
  throw coded.invalidArgument(
    "identity_passkey_could_not_be_verified_try",
    "the passkey couldn't be verified; try again",
  );
}

/** `POST /identity/me/passkeys/native/options` — creation options for the platform ceremony. */
export const nativePasskeyOptions = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/me/passkeys/native/options",
    sensitive: true,
  },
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
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/me/passkeys/native/verify",
    sensitive: true,
  },
  async (req: NativePasskeyVerifyRequest): Promise<NativePasskeyVerifyResponse> =>
    guard(async () => {
      const a = caller();
      if (!CHALLENGE.test(req.challenge))
        throw coded.invalidArgument("identity_challenge_is_invalid", "challenge is invalid");
      const name = req.name?.trim().slice(0, 60) || undefined;
      const origin = nativeOriginOf(
        req.response.response.clientDataJSON,
        envConfig().passkeyNativeOrigins,
      );
      if (!origin) throw coded.failedPrecondition("identity_not_configured", NOT_CONFIGURED);
      // The codes leave only in this answer: they stay out of the idempotency record (a replay
      // answers with the passkey and no codes; the person makes new ones if they lost them).
      let backupCodes: string[] = [];
      const passkey = await idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `nativePasskeyVerify:${a.userID}`,
          key: req.idempotencyKey,
        },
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
          const issued: unknown = Reflect.get(pk, "backupCodes");
          backupCodes = Array.isArray(issued)
            ? issued.filter((c): c is string => typeof c === "string")
            : [];
          return {
            id: pk.id,
            name: pk.name ?? null,
            createdAt: pk.createdAt ? new Date(pk.createdAt).toISOString() : "",
            deviceType: pk.deviceType ?? null,
          };
        },
      );
      return { ...passkey, backupCodes };
    }),
);
