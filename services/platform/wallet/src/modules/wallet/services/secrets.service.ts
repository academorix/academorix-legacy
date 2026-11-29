// Academorix file contract:
// Purpose: Declares the eight Apple and Google Wallet secret names and reads them into provider configs, leaving an unset provider out instead of failing.
// Boundary: what secrets.service declares and nothing the rest of the wallet module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { secret } from "encore.dev/config";

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <development|production> AppleWalletCertificate
 * Never in a file, test, fixture, log or chat. Tests run with none set; an unset provider is
 * left out of the issue response (the QR token still works at the desk).
 */

/** Pass Type ID (`pass.com.academorix.membership`) and the Apple team id that owns it. */
const applePassTypeId = secret("AppleWalletPassTypeId");
const appleTeamId = secret("AppleWalletTeamId");
/** The Pass Type ID certificate and its private key (PEM), and Apple's WWDR G4 intermediate (PEM). */
const appleCertificate = secret("AppleWalletCertificate");
const applePrivateKey = secret("AppleWalletPrivateKey");
const appleWwdrCertificate = secret("AppleWalletWwdrCertificate");

/** Google Wallet issuer id and the service account (email + PKCS#8 PEM key) allowed to sign saves. */
const googleIssuerId = secret("GoogleWalletIssuerId");
const googleServiceAccountEmail = secret("GoogleWalletServiceAccountEmail");
const googlePrivateKey = secret("GoogleWalletPrivateKey");

function read(f: () => string): string | undefined {
  try {
    return f() || undefined;
  } catch {
    return undefined;
  }
}

export interface AppleWalletConfig {
  passTypeIdentifier: string;
  teamIdentifier: string;
  certificatePem: string;
  privateKeyPem: string;
  wwdrPem: string;
}

export interface GoogleWalletConfig {
  issuerId: string;
  serviceAccountEmail: string;
  privateKeyPem: string;
}

/** All five values, or null (Apple Wallet not configured in this environment). */
export function appleWalletConfig(): AppleWalletConfig | null {
  const c = {
    passTypeIdentifier: read(applePassTypeId),
    teamIdentifier: read(appleTeamId),
    certificatePem: read(appleCertificate),
    privateKeyPem: read(applePrivateKey),
    wwdrPem: read(appleWwdrCertificate),
  };
  return Object.values(c).every(Boolean) ? (c as AppleWalletConfig) : null;
}

/** All three values, or null (Google Wallet not configured in this environment). */
export function googleWalletConfig(): GoogleWalletConfig | null {
  const c = {
    issuerId: read(googleIssuerId),
    serviceAccountEmail: read(googleServiceAccountEmail),
    privateKeyPem: read(googlePrivateKey),
  };
  return Object.values(c).every(Boolean) ? (c as GoogleWalletConfig) : null;
}
