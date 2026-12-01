// Academorix file contract:
// Purpose: Builds the Add to Google Wallet link as a savetopay JWT signed by the issuer's service account.
// Boundary: what google-wallet.driver declares and nothing the rest of the wallet module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { importPKCS8, SignJWT } from "jose";

import { googleSavePayload, type PassFace } from "../functions/domain.function";
import type { GoogleWalletConfig } from "../services/secrets.service";

/** The "Add to Google Wallet" link: a `savetopay` JWT signed by the issuer's service account. */
export async function googleSaveUrl(face: PassFace, cfg: GoogleWalletConfig): Promise<string> {
  const key = await importPKCS8(cfg.privateKeyPem, "RS256");
  const jwt = await new SignJWT({
    typ: "savetopay",
    origins: [],
    payload: googleSavePayload(face, cfg.issuerId),
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(cfg.serviceAccountEmail)
    .setAudience("google")
    .setIssuedAt()
    .sign(key);
  return `https://pay.google.com/gp/v/save/${jwt}`;
}
