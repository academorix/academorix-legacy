// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

/** Pass Type ID (`pass.com.academorix.membership`) and the Apple team id that owns it. */
export const appleWalletPassTypeId = secret("AppleWalletPassTypeId");

export const appleWalletTeamId = secret("AppleWalletTeamId");

/** The Pass Type ID certificate and its private key (PEM), and Apple's WWDR G4 intermediate (PEM). */
export const appleWalletCertificate = secret("AppleWalletCertificate");

export const appleWalletPrivateKey = secret("AppleWalletPrivateKey");

export const appleWalletWwdrCertificate = secret("AppleWalletWwdrCertificate");

/** Google Wallet issuer id and the service account (email + PKCS#8 PEM key) allowed to sign saves. */
export const googleWalletIssuerId = secret("GoogleWalletIssuerId");

export const googleWalletServiceAccountEmail = secret("GoogleWalletServiceAccountEmail");

export const googleWalletPrivateKey = secret("GoogleWalletPrivateKey");
