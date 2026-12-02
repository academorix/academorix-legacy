// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

export const opsClaimSecret = secret("OpsClaimSecret");

/*
 * Application secrets — names only. A human sets each value per environment:
 *   encore secret set --type <local|dev|prod> BetterAuthSecret
 * Never in a file, test, fixture, log or chat. Tests run with none of them set.
 */
export const betterAuthSecret = secret("BetterAuthSecret");

export const googleClientSecret = secret("GoogleClientSecret");

export const appleClientSecret = secret("AppleClientSecret");

/**
 * Sign in with Apple key (.p8 PEM), its key id and the team id. When all three are set the client
 * secret JWT is minted in code (apple-client-secret.ts) and AppleClientSecret is only a fallback.
 */
export const appleSignInPrivateKey = secret("AppleSignInPrivateKey");

export const appleSignInKeyId = secret("AppleSignInKeyId");

export const appleTeamId = secret("AppleTeamId");

export const microsoftClientSecret = secret("MicrosoftClientSecret");

export const uaePassClientId = secret("UaePassClientId");

export const uaePassClientSecret = secret("UaePassClientSecret");

/** Better Auth Infrastructure (dashboard) project key. Empty = the dashboard plugin is off. */
export const betterAuthApiKey = secret("BetterAuthApiKey");

/**
 * Twilio Verify (backlog 13.3): phone sign-in / verification OTPs. The account credentials are the
 * same secrets notifications declares (Encore secrets are app-wide by name); the Verify service
 * SID is new. Any of the three empty = phone sign-in is off.
 */
export const twilioAccountSid = secret("TwilioAccountSid");

export const twilioAuthToken = secret("TwilioAuthToken");

export const twilioVerifyServiceSid = secret("TwilioVerifyServiceSid");

/**
 * The shared password of the demo-world accounts (identity/demo-accounts.ts), used only where
 * the seed policy allows demo data (local, development, staging). Production holds a throw-away
 * value only so Encore deploys; nothing reads it there. Never logged, returned or stored in a file.
 */
export const demoAccountPassword = secret("DemoAccountPassword");

/**
 * Cloudflare Turnstile secret key (the widget's server half, ACA-2430). Set per environment by a
 * human before `security.turnstile.enforce` is switched on there; with enforcement on and no value
 * the web sign-up is refused (fail closed). Never in a file, log or response.
 */
export const turnstileSecretKey = secret("TurnstileSecretKey");

export const ssoSecretKeyring = secret("SsoSecretKeyring");

/*
 * Proof for the client IP our own Workers forward (`platform/service-kit/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
export const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");

export const betterStackHeartbeatAccountErase = secret("BetterStackHeartbeatAccountErase");

export const oAuthSigningKey = secret("OAuthSigningKey");

export const oAuthSigningKeyPrevious = secret("OAuthSigningKeyPrevious");
