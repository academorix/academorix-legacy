import { createHmac, timingSafeEqual } from "node:crypto";

import { presentSecret } from "../../../../../../../platform/service-kit/secret-sentinel";
import { isControlId, type ControlAction } from "./control-rule";

/*
 * The signature on an email approval link (ACA-2724). The link carries the control's id and an
 * HMAC-SHA256, under the application secret `AssistantApprovalLinkKey`, over the id, the control
 * (approve / change / cancel) and the set's expiry, so a link can't be edited into another control
 * or a later expiry. The id alone is still single use and needs the signed-in member it was sent
 * to (redeem.ts); the signature is the second lock. Pure: the key is passed in.
 *
 * ACA-2736: a key reading the reserved "unset" (lib/secret-sentinel.ts) is no key, here as in
 * `approvalLinkKeyFrom`: it never signs and nothing verifies under it, so a link can't be forged
 * with the sentinel while the feature is off.
 */

/** The fixed, obviously non-secret key of local runs and tests (never a deployed environment). */
export const DEV_APPROVAL_LINK_KEY = "academorix-local-assistant-approval-link-key";

/**
 * The email link key to use: the secret as read when really set (not empty, not the reserved
 * "unset"); else in a local run or a test the development key; else null, and no email link is
 * offered or accepted (the email says to approve in the app).
 */
export function approvalLinkKeyFrom(
  read: string | null | undefined,
  env: { cloud: string; type: string },
): string | null {
  const v = presentSecret(read);
  if (v) return v;
  if (env.cloud === "local" || env.type === "test") return DEV_APPROVAL_LINK_KEY;
  return null;
}

const SIGNATURE = /^[A-Za-z0-9_-]{43}$/;

const payload = (id: string, action: ControlAction, expiresAt: number) =>
  `assistant-approval-link:v1:${id}:${action}:${Math.trunc(expiresAt)}`;

/** The link's signature (43 base64url characters). An empty or "unset" key never signs. */
export function signApprovalLink(
  key: string,
  id: string,
  action: ControlAction,
  expiresAt: number,
): string {
  if (!presentSecret(key)) throw new Error("no approval link key");
  return createHmac("sha256", key)
    .update(payload(id, action, expiresAt))
    .digest("base64url");
}

/** Whether `signature` is this control's, in constant time; anything malformed fails. */
export function approvalLinkSignatureValid(
  key: string,
  id: unknown,
  action: ControlAction,
  expiresAt: number,
  signature: unknown,
): boolean {
  if (
    !presentSecret(key) ||
    !isControlId(id) ||
    typeof signature !== "string" ||
    !SIGNATURE.test(signature)
  )
    return false;
  const want = Buffer.from(signApprovalLink(key, id, action, expiresAt));
  const got = Buffer.from(signature);
  return got.length === want.length && timingSafeEqual(got, want);
}
