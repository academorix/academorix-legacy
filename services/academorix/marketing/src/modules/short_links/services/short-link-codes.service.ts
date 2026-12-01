import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { appMeta } from "encore.dev";

import { readAppSecret } from "#lib/secrets";
import { shortLinkSigningKey as signingKey } from "../../../infra/secrets";

const BODY_LEN = 8;
const SIG_LEN = 6;
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const CODE = new RegExp(`^[0-9A-Za-z]{${BODY_LEN}}[A-Za-z0-9_-]{${SIG_LEN}}$`);

function keyValue(): string {
  const v = readAppSecret(signingKey);
  if (v) return v;
  const env = appMeta().environment;
  if (env.cloud === "local" || env.type === "test") return "academorix-local-short-link-key";
  throw new Error("ShortLinkSigningKey is not set for this environment");
}

const mac = (body: string) =>
  createHmac("sha256", keyValue()).update(`slk:${body}`).digest("base64url").slice(0, SIG_LEN);

/** A fresh signed code. */
export function newShortCode(): string {
  // 62 * 4 = 248 < 256: bytes >= 248 are rejected so every character is equally likely.
  let body = "";
  while (body.length < BODY_LEN) {
    for (const b of randomBytes(BODY_LEN * 2)) {
      if (b < 248 && body.length < BODY_LEN) body += ALPHABET[b % 62];
    }
  }
  return body + mac(body);
}

/** Whether `code` is well-formed and carries our signature. */
export function isSignedShortCode(code: string): boolean {
  if (!CODE.test(code)) return false;
  const want = Buffer.from(mac(code.slice(0, BODY_LEN)));
  const got = Buffer.from(code.slice(BODY_LEN));
  return got.length === want.length && timingSafeEqual(got, want);
}
