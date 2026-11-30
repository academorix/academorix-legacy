import { createHmac, timingSafeEqual } from "node:crypto";

import { isControlId, type ControlAction } from "./control-rule";

/*
 * The signature on an email approval link (ACA-2724). The link carries the control's id and an
 * HMAC-SHA256, under the application secret `AssistantApprovalLinkKey`, over the id, the control
 * (approve / change / cancel) and the set's expiry, so a link can't be edited into another control
 * or a later expiry. The id alone is still single use and needs the signed-in member it was sent
 * to (redeem.ts); the signature is the second lock. Pure: the key is passed in.
 */

const SIGNATURE = /^[A-Za-z0-9_-]{43}$/;

const payload = (id: string, action: ControlAction, expiresAt: number) =>
  `assistant-approval-link:v1:${id}:${action}:${Math.trunc(expiresAt)}`;

/** The link's signature (43 base64url characters). An empty key never signs. */
export function signApprovalLink(
  key: string,
  id: string,
  action: ControlAction,
  expiresAt: number,
): string {
  if (!key) throw new Error("no approval link key");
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
  if (!key || !isControlId(id) || typeof signature !== "string" || !SIGNATURE.test(signature))
    return false;
  const want = Buffer.from(signApprovalLink(key, id, action, expiresAt));
  const got = Buffer.from(signature);
  return got.length === want.length && timingSafeEqual(got, want);
}
