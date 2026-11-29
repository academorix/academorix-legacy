import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";

import { edgeForwardHeaders } from "../edge-headers";
import {
  checkCertificate as check,
  getCertificateByToken as byToken,
  type CheckOutcome,
  type RecognitionDeps,
} from "./client";

/**
 * Server only. The API origin the way the pay link and the help chat reach it
 * (`src/functions/pay/api.ts`, `ACADEMORIX_API_URL` through `resolveApiMode`), and the visitor's own address
 * forwarded with the edge proof (`src/functions/edge-headers.ts`) so the rate limit counts the visitor, not
 * this Worker. A Worker secret holds the proof; nothing of it is in the repo.
 */
function deps(): RecognitionDeps {
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  return { origin: mode.mode === "http" ? mode.baseURL : null, forward: edgeForwardHeaders };
}

export const checkNumber = (number: string): Promise<CheckOutcome> => check(deps(), number);
export const checkToken = (token: string): Promise<CheckOutcome> => byToken(deps(), token);
