import { createHmac } from "node:crypto";

import { currentRequest } from "encore.dev";
import { warn } from "encore.dev/log";

import { db } from "../../../infra/database";
import { edgeCountryCode } from "../../../../../../platform/service-kit/edge-country";
import { countryCode } from "../../identity/actions/account-events";
import { sendAuthEmail, type DeviceLabel } from "../../identity/services/mailer.service";
import { authSecret } from "../../identity/services/secrets.service";
import { historyMethodOf, type SignInOutcome } from "../../identity/actions/sign-in-history-rule";

/*
 * New-sign-in security alert. Better Auth's `databaseHooks.session.create.after` calls
 * `noteSignIn` for every new session. The browser / device is reduced to a COARSE label
 * ("Chrome on macOS") and stored only as an HMAC of (user id, label) keyed by the Better Auth
 * secret — never the raw user agent, never an IP (AGENTS.md PII). When an account that already
 * has a known device signs in from a new one, its owner gets the `new-sign-in` email.
 *
 * The very first device (sign-up, first sign-in) is remembered silently. An unverified address
 * gets no alert. Failure never blocks the sign-in.
 */

/** The label of a sign-in from the desktop app (Mac / Windows); the console reads it to know the
 * person uses that app (`apps/academorix/console/src/functions/app-promo.function.ts`). */
export const DESKTOP_APP_LABEL = "Academorix desktop app";

const BROWSERS: [RegExp, string][] = [
  // The desktop shell's token (`apps/academorix/console/src-tauri/src/shell.rs`): before every browser,
  // because its webview is not one. Value-free: the app's name and its own version only.
  [/AcademorixDesktop\//, DESKTOP_APP_LABEL],
  [/Expo|okhttp|CFNetwork|Academorix\//i, "Academorix app"], // MOBILE_APP_LABEL
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad|iPod|iOS|CFNetwork/, "iOS"],
  [/Android/, "Android"],
  [/CrOS/, "ChromeOS"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh|Darwin/, "macOS"],
  [/Linux/, "Linux"],
];

/** A coarse, version-free label for a user agent (exported for tests). */
export function deviceLabel(userAgent: string | null | undefined): DeviceLabel {
  const ua = userAgent ?? "";
  return {
    browser: BROWSERS.find(([re]) => re.test(ua))?.[1] ?? null,
    os: SYSTEMS.find(([re]) => re.test(ua))?.[1] ?? null,
  };
}

/** HMAC of (user, label); the key is the Better Auth secret (a fixed key only in local / test). */
export function deviceHash(userId: string, label: DeviceLabel): string {
  const key = authSecret() ?? "academorix-local-device-key";
  return createHmac("sha256", key)
    .update(`${userId}\n${label.browser ?? "?"}\n${label.os ?? "?"}`)
    .digest("hex");
}

/** The label of a sign-in from the phone app. */
export const MOBILE_APP_LABEL = "Academorix app";

/**
 * Which of our apps a new session belongs to, from its user agent: `mobile` for the phone app,
 * null for anything else (a browser). The desktop app's session is created and marked by
 * desktop-sign-in.ts itself.
 */
export function sessionClientOf(userAgent: string | null | undefined): "mobile" | null {
  return deviceLabel(userAgent).browser === MOBILE_APP_LABEL ? "mobile" : null;
}

/**
 * Records on the session row that it is the phone app's (`session.client`), when it is.
 * Called for every new session (better-auth.ts) and by the native passkey sign-in, whose
 * session is created server-side without the app's user agent. Failure never blocks a sign-in.
 */
export async function markAppSession(
  where: { id: string } | { token: string },
  client: "mobile" | null,
): Promise<void> {
  if (!client) return;
  try {
    if ("id" in where)
      await db.exec`UPDATE "session" SET "client" = ${client} WHERE id = ${where.id}`;
    else await db.exec`UPDATE "session" SET "client" = ${client} WHERE token = ${where.token}`;
  } catch (e) {
    warn("session client not recorded", { error: e instanceof Error ? e.message : String(e) });
  }
}

/**
 * The `new-sign-in` email for a session, whether or not its device label is new. By default the
 * mail's idempotency key is the same as `noteSignIn`'s, so a session is never announced twice. A
 * caller announcing something else about the session passes its own `dedupe` (a refresh-token
 * reuse, refresh-token-store.ts: `reuseAlertDedupe`), so the provider never drops it as a repeat
 * of that day's sign-in email.
 */
export async function sendSignInAlert(
  session: {
    id: string;
    userId: string;
    userAgent?: string | null;
    createdAt?: Date | null;
  },
  dedupe?: string,
): Promise<"alerted" | "skipped"> {
  try {
    const label = deviceLabel(session.userAgent);
    const user = await db.queryRow<{ email: string; name: string; emailVerified: boolean }>`
      SELECT email, name, "emailVerified" FROM "user" WHERE id = ${session.userId}`;
    if (!user?.emailVerified) return "skipped";
    await sendAuthEmail({
      kind: "new_sign_in",
      to: user.email,
      device: label,
      at: session.createdAt ?? new Date(),
      firstName: user.name.trim().split(/\s+/)[0] || null,
      dedupe: dedupe ?? `${deviceHash(session.userId, label)}:${session.id}`,
    });
    return "alerted";
  } catch (e) {
    warn("new-sign-in alert failed", { error: e instanceof Error ? e.message : String(e) });
    return "skipped";
  }
}

/** The calling request's coarse device label, or null outside a request or without a user agent. */
export function requestDeviceLabel(): DeviceLabel | null {
  const req = currentRequest();
  if (!req || req.type !== "api-call") return null;
  const ua = req.headers["user-agent"];
  const value = Array.isArray(ua) ? ua[0] : ua;
  return value ? deviceLabel(value) : null;
}

/**
 * ACA-2771: one refused password try in the person's sign-in history (`outcome` password_failed, or
 * locked for the try that paused password sign-in): the coarse device label and the edge's country of
 * the calling request, no session. Never throws: the history never changes a sign-in's answer.
 */
export async function recordRefusedSignIn(
  userUuid: string,
  outcome: Exclude<SignInOutcome, "succeeded">,
  device: DeviceLabel | null = requestDeviceLabel(),
  country: string | null = countryCode(edgeCountryCode()),
): Promise<void> {
  try {
    await db.exec`
      INSERT INTO sign_in_events (user_id, occurred_at, browser, os, new_device, session_id, method,
                                  country, outcome)
      VALUES (${userUuid}, now(), ${device?.browser ?? null}, ${device?.os ?? null}, false, NULL,
              'password', ${country}, ${outcome})`;
  } catch (e) {
    warn("sign-in history write failed", { error: e instanceof Error ? e.name : "error" });
  }
}

/**
 * Remember this session's device; alert the owner when it's new (exported for tests). The history
 * row also carries how the session was made (`signInMethod`, stamped by better-auth.ts) and the edge's
 * country (`country`, the calling request's by default).
 */
export async function noteSignIn(
  session: {
    id: string;
    userId: string;
    userAgent?: string | null;
    createdAt?: Date | null;
    signInMethod?: unknown;
  },
  country: string | null = countryCode(edgeCountryCode()),
): Promise<"first_device" | "known_device" | "alerted" | "skipped"> {
  try {
    const label = deviceLabel(session.userAgent);
    const hash = deviceHash(session.userId, label);
    const prior = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM known_devices WHERE user_id = ${session.userId}`;
    const row = await db.queryRow<{ inserted: boolean }>`
      INSERT INTO known_devices (user_id, device_hash) VALUES (${session.userId}, ${hash})
      ON CONFLICT (user_id, device_hash) DO UPDATE SET last_seen_at = now()
      RETURNING (xmax = 0) AS inserted`;
    const isNew = row?.inserted === true;
    // History row (BL 12.10); a failed write must not hide the alert below.
    const method = historyMethodOf(session.signInMethod);
    await db.exec`INSERT INTO sign_in_events (user_id, occurred_at, browser, os, new_device, session_id, method, country, outcome)
        VALUES (${session.userId}, ${session.createdAt ?? new Date()}, ${label.browser}, ${label.os}, ${isNew}, ${session.id}, ${method}, ${country}, 'succeeded')`.catch(
      (e) => warn("sign-in history write failed", { error: String(e) }),
    );
    if (!isNew) return "known_device";
    if ((prior?.n ?? 0) === 0) return "first_device";
    const user = await db.queryRow<{ email: string; name: string; emailVerified: boolean }>`
      SELECT email, name, "emailVerified" FROM "user" WHERE id = ${session.userId}`;
    if (!user?.emailVerified) return "skipped";
    await sendAuthEmail({
      kind: "new_sign_in",
      to: user.email,
      device: label,
      at: session.createdAt ?? new Date(),
      firstName: user.name.trim().split(/\s+/)[0] || null,
      dedupe: `${hash}:${session.id}`,
    });
    return "alerted";
  } catch (e) {
    warn("new-sign-in check failed", { error: e instanceof Error ? e.message : String(e) });
    return "skipped";
  }
}
