import {
  appleWalletCertificate as appleCertificate,
  appleWalletPassTypeId as applePassTypeId,
  appleWalletPrivateKey as applePrivateKey,
  appleWalletTeamId as appleTeamId,
  appleWalletWwdrCertificate as appleWwdrCertificate,
  googleWalletIssuerId as googleIssuerId,
  googleWalletPrivateKey as googlePrivateKey,
  googleWalletServiceAccountEmail as googleServiceAccountEmail,
} from "../../../infra/secrets";
// Academorix file contract:
// Purpose: Declares the eight Apple and Google Wallet secret names and reads them into provider configs, leaving an unset provider out instead of failing.
// Boundary: what secrets.service declares and nothing the rest of the wallet module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <development|production> AppleWalletCertificate
 * Never in a file, test, fixture, log or chat. Tests run with none set; an unset provider is
 * left out of the issue response (the QR token still works at the desk).
 */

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
