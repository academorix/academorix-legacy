import { appMeta } from "encore.dev";
import { readAppSecret } from "#lib/secrets";
import { createHmac, timingSafeEqual } from "node:crypto";
import { recordQrSigningKey as signingKey } from "../../../infra/secrets";

function keyValue(): string {
  const v = readAppSecret(signingKey);
  if (v) return v;
  const env = appMeta().environment;
  if (env.cloud === "local" || env.type === "test") return "academorix-local-record-qr-key";
  throw new Error("RecordQrSigningKey is not set for this environment");
}

const mac = (tenantId: string, id: string) =>
  createHmac("sha256", keyValue()).update(`${tenantId}:${id}`).digest("base64url");

export const signQrToken = (tenantId: string, id: string) => `${id}.${mac(tenantId, id)}`;

/** The rqr id inside a token whose signature holds for this tenant; null otherwise. */
export function verifyQrToken(tenantId: string, token: string): string | null {
  const [id, sig, extra] = token.trim().split(".");
  if (!id || !sig || extra !== undefined || !/^rqr_[A-Za-z0-9]+$/.test(id)) return null;
  const want = Buffer.from(mac(tenantId, id));
  const got = Buffer.from(sig);
  return got.length === want.length && timingSafeEqual(got, want) ? id : null;
}
