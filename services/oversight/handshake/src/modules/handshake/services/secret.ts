import { appMeta } from "encore.dev";

import { readAppSecret } from "../../../../../../platform/service-kit/secrets";
import { inspectionHandshakeSecret } from "../../../infra/secrets";

const LOCAL_KEY = "academorix-local-inspection-handshake-key";

export function handshakeKey(): Buffer {
  const v = readAppSecret(inspectionHandshakeSecret);
  if (v) return Buffer.from(v, "utf8");
  const env = appMeta().environment;
  if (env.cloud === "local" || env.type === "test") return Buffer.from(LOCAL_KEY, "utf8");
  throw new Error("InspectionHandshakeSecret is not set for this environment");
}
