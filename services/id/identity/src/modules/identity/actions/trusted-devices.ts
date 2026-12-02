import { fromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { caller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { refuseNonPerson } from "./account-changes-flag";
import { db } from "../../../database/database";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { rotationCarrier } from "./session-rotation-rule";
import { deviceLabel } from "../../sign_in/services/sign-in-alert.service";
import { trustedCookieName } from "./trusted-device-plugin";
import { trustedDevicesOn, trustPolicyFor } from "./trusted-device-policy";
import {
  cookieMaxAge,
  deviceTokenFromCookies,
  isDeviceToken,
  labelTrustable,
  rememberProof,
  trustedDeviceClearCookie,
  trustedDeviceSetCookie,
  type DeviceClient,
} from "./trusted-device-rule";
import {
  deviceByToken,
  devicesOf,
  forgetAllDevices,
  forgetDevice,
  trustDevice,
} from "./trusted-device-store";
import { sessionIdOf } from "./session-ref";

/*
 * The person's trusted devices (ACA-2770; rules and threat model in trusted-device-rule.ts). The
 * sign-in that USES one is Better Auth's route (trusted-device-plugin.ts).
 *
 *   POST   /identity/me/trusted-devices       trust THIS device ("Don't ask again on this device"):
 *          only from the session a sign-in with the authenticator app made, within ten minutes, once
 *          per session, and only while the policy offers it (never an operator, an official or an
 *          "always ask" role; the platform's and the academies' days). A browser gets the `__Host-`
 *          cookie in the answer's Set-Cookie; the phone app gets `deviceToken` for its secure storage.
 *          Behind `identity.trustedDevices`.
 *   GET    /identity/me/trusted-devices       the list (Sign-in and security): coarse label, kind of
 *          client, made, last used, until when, and which one is this device; and how many days the
 *          policy offers now.
 *   DELETE /identity/me/trusted-devices/:id   "Forget this device".
 *   DELETE /identity/me/trusted-devices       "Forget all devices".
 *
 * The list and forgetting are never behind the flag: switching it off must not strand a trusted device
 * where its owner can't see or forget it. All four are the person's own, signed in: never in a support
 * session, with an API key or for a job (`refuseNonPerson`). Repeating a write is safe without a stored
 * answer: a session trusts one device at most (a second call is refused), and forgetting what is gone
 * forgets nothing. The token is never stored, logged or kept in an idempotency answer.
 */

export interface TrustThisDeviceRequest {
  idempotencyKey: Header<"Idempotency-Key">;
}

export interface TrustedThisDeviceWire {
  /** When this device stops being trusted (ISO). */
  expiresAt: string;
  days: number;
  /** A browser's cookie (`__Host-`, HttpOnly): its script never sees the token. */
  setCookie?: Header<"Set-Cookie">;
  /** The phone app's token, for its secure storage (never for a browser). */
  deviceToken?: string;
}

export interface TrustedDeviceWire {
  id: string;
  /** Coarse: "Chrome", "Academorix app". */
  browser: string;
  /** Coarse: "macOS", "iOS"; null when unknown. */
  os: string | null;
  client: DeviceClient;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  /** The device this request came from. */
  current: boolean;
}

export interface MyTrustedDevicesRequest {
  cookie?: Header<"Cookie">;
  /** The phone app shows its own token so the list can say which row is this phone. */
  deviceToken?: Header<"X-Trusted-Device">;
}

export interface MyTrustedDevicesWire {
  devices: TrustedDeviceWire[];
  /** How many days the box offers this account now (0: the policy does not offer it). */
  offerDays: number;
}

export interface ForgetTrustedDeviceRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  cookie?: Header<"Cookie">;
}

export interface ForgetOneTrustedDeviceRequest {
  /** The device's id, from the list. */
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  cookie?: Header<"Cookie">;
}

export interface ForgottenTrustedDeviceWire {
  forgotten: boolean;
  /** Clears this browser's cookie when the device forgotten was this one. */
  setCookie?: Header<"Set-Cookie">;
}

export interface ForgottenTrustedDevicesWire {
  forgotten: number;
  setCookie?: Header<"Set-Cookie">;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const notOffered = () =>
  coded.failedPrecondition(
    "identity_trusted_device_not_offered",
    "this device can't be trusted for your account",
  );

/** Which kind of client the caller is, from how it authenticated (a cookie is a browser). */
function clientOfCaller(a: Pick<AuthData, "method" | "sessionRef" | "actingFor">): DeviceClient {
  const carrier = rotationCarrier(a);
  if (carrier === "cookie") return "web";
  if (carrier === "token") return "app";
  throw coded.failedPrecondition("identity_sign_in_again_to_confirm", "sign in again to confirm");
}

/** The device this request shows: a browser's cookie, or the app's header. */
function shownByRequest(
  client: DeviceClient,
  cookie: string | undefined,
  header: string | undefined,
): string | null {
  if (client === "web") return deviceTokenFromCookies(cookie, trustedCookieName());
  return isDeviceToken(header) ? header : null;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** `POST /identity/me/trusted-devices` — see the header. */
export const trustThisDevice = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/me/trusted-devices",
    sensitive: true,
  },
  async (_req: TrustThisDeviceRequest): Promise<TrustedThisDeviceWire> =>
    guard(async () => {
      if (!(await trustedDevicesOn()))
        throw coded.notFound("identity_trusted_devices_unavailable", "not found");
      const a = caller();
      refuseNonPerson(a);
      // An operator's session never trusts a device (T4), whatever the roster read below says.
      if (a.operator) throw notOffered();
      const client = clientOfCaller(a);
      const sessionId = sessionIdOf(a);
      if (!sessionId)
        throw coded.failedPrecondition(
          "identity_sign_in_again_to_confirm",
          "sign in again to confirm",
        );
      const uid = fromPublicId("user", a.userID);
      const session = await db.queryRow<{
        createdAt: Date;
        secondFactor: string | null;
        secondFactorAt: Date | null;
        signInMethod: string | null;
        userAgent: string | null;
      }>`
        SELECT "createdAt", "secondFactor", "secondFactorAt", "signInMethod", "userAgent"
        FROM "session"
        WHERE id = ${sessionId} AND "userId" = ${uid} AND "expiresAt" > now()`;
      if (!session)
        throw coded.unauthenticated(
          "identity_session_has_ended_sign_in_again",
          "the session has ended; sign in again",
        );
      const proof = rememberProof(
        {
          secondFactor: session.secondFactor,
          secondFactorAt: session.secondFactorAt ? new Date(session.secondFactorAt) : null,
          createdAt: new Date(session.createdAt),
          signInMethod: session.signInMethod,
        },
        Date.now(),
      );
      if (proof !== "ok")
        throw coded.failedPrecondition(
          "identity_trusted_device_sign_in_only",
          "a device can be trusted only right after you sign in with your authenticator app",
        );
      // The device that signed in (its coarse label, from the sign-in's own user agent) is the one
      // trusted; its later sign-ins must show the same label (T1).
      const label = deviceLabel(session.userAgent);
      if (!labelTrustable(label)) throw notOffered();
      const policy = await trustPolicyFor(uid);
      if (policy.refusal !== null) {
        await recordSecurityEvent({
          action: "trusted_device.refused",
          actorId: a.userID,
          details: { reason: "policy", policy: policy.refusal },
        });
        throw notOffered();
      }
      const made = await trustDevice({
        userUuid: uid,
        sessionId,
        client,
        browser: label.browser ?? "",
        os: label.os,
        days: policy.days,
      });
      if (!made)
        throw coded.failedPrecondition(
          "identity_trusted_device_already",
          "this sign-in already trusted its device",
        );
      await recordSecurityEvent({
        action: "trusted_device.added",
        actorId: a.userID,
        details: { client, days: policy.days },
      });
      const out = { expiresAt: made.expiresAt.toISOString(), days: policy.days };
      return client === "web"
        ? {
            ...out,
            setCookie: trustedDeviceSetCookie(
              trustedCookieName(),
              made.token,
              cookieMaxAge(made.expiresAt, Date.now()),
            ),
          }
        : { ...out, deviceToken: made.token };
    }),
);

/** `GET /identity/me/trusted-devices` — see the header. */
export const myTrustedDevices = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/identity/me/trusted-devices",
    sensitive: true,
  },
  async (req: MyTrustedDevicesRequest): Promise<MyTrustedDevicesWire> =>
    guard(async () => {
      const a = caller();
      refuseNonPerson(a);
      const uid = fromPublicId("user", a.userID);
      const client = rotationCarrier(a) === "cookie" ? "web" : "app";
      const shown = shownByRequest(client, req.cookie, req.deviceToken);
      const current = shown ? await deviceByToken(shown) : null;
      const [rows, policy] = await Promise.all([devicesOf(uid), trustPolicyFor(uid)]);
      return {
        devices: rows.map((d) => ({
          id: d.id,
          browser: d.browser,
          os: d.os,
          client: d.client,
          createdAt: d.createdAt.toISOString(),
          lastUsedAt: iso(d.lastUsedAt),
          expiresAt: d.expiresAt.toISOString(),
          current: current !== null && current.id === d.id && current.userId === uid,
        })),
        offerDays: policy.days,
      };
    }),
);

/** `DELETE /identity/me/trusted-devices/:id` — "Forget this device". */
export const forgetMyTrustedDevice = api(
  {
    expose: true,
    auth: true,
    method: "DELETE",
    path: "/identity/me/trusted-devices/:id",
    sensitive: true,
  },
  async (req: ForgetOneTrustedDeviceRequest): Promise<ForgottenTrustedDeviceWire> =>
    guard(async () => {
      const a = caller();
      refuseNonPerson(a);
      if (typeof req.id !== "string" || !UUID.test(req.id))
        throw coded.notFound(
          "identity_trusted_device_not_found",
          "that device is not on your list",
        );
      const uid = fromPublicId("user", a.userID);
      const shown =
        rotationCarrier(a) === "cookie"
          ? deviceTokenFromCookies(req.cookie, trustedCookieName())
          : null;
      const here = shown ? await deviceByToken(shown) : null;
      const forgotten = await forgetDevice(uid, req.id);
      if (forgotten)
        await recordSecurityEvent({
          action: "trusted_device.forgotten",
          actorId: a.userID,
          details: { count: 1, via: "one" },
        });
      return {
        forgotten,
        ...(here && here.id === req.id
          ? { setCookie: trustedDeviceClearCookie(trustedCookieName()) }
          : {}),
      };
    }),
);

/** `DELETE /identity/me/trusted-devices` — "Forget all devices". */
export const forgetMyTrustedDevices = api(
  {
    expose: true,
    auth: true,
    method: "DELETE",
    path: "/identity/me/trusted-devices",
    sensitive: true,
  },
  async (_req: ForgetTrustedDeviceRequest): Promise<ForgottenTrustedDevicesWire> =>
    guard(async () => {
      const a = caller();
      refuseNonPerson(a);
      const forgotten = await forgetAllDevices(fromPublicId("user", a.userID));
      await recordSecurityEvent({
        action: "trusted_device.forgotten",
        actorId: a.userID,
        details: { count: forgotten, via: "all" },
      });
      return {
        forgotten,
        ...(rotationCarrier(a) === "cookie"
          ? { setCookie: trustedDeviceClearCookie(trustedCookieName()) }
          : {}),
      };
    }),
);
