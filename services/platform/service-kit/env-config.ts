import {
  activeCloudRegion,
  isSelfhostMarker,
  SELFHOST_MARKER_NAME,
  DATA_REGION_REGISTRY,
  hostedRegistry,
  regionForEncoreEnv,
  WHATSAPP_PHONE_NUMBER_ID,
  type DataRegion,
  type ProviderTier,
} from "@academorix/domain";
import { appMeta } from "encore.dev";

import { isPreview } from "./seed/policy";
import { readSelfhostRegion } from "./selfhost-region";

/*
 * Per-environment configuration — NON-secret values only, in code.
 *
 * Encore Cloud does not hand arbitrary process environment variables to a deployed service, so
 * nothing here reads `process.env` (the self-hosted image's few host variables are read in their own
 * files: ./selfhost-region.ts, ./runtime-memory.ts). Secrets stay in Encore `secret(…)` declarations
 * (a human sets each value); everything else that differs per environment lives in this one file,
 * selected by `appMeta().environment`:
 *
 *   cloud "local"            -> "local"       (`encore run`)
 *   type  "test"             -> "test"        (`encore test`; same values as local)
 *   type  "production"       -> "production"
 *   anything else on a cloud -> "staging"     (staging, staging-aws, dev, previews)
 *
 * The AWS environments (apps/academorix/docs/src/internal/runbooks/aws-migration.md) follow their type: `staging-aws`
 * (development) gets the staging values, `production-aws` (production) the production values.
 *
 * HOSTS are chosen apart from the values (`hostSetFor`, owner direction 2026-11-13,
 * apps/academorix/docs/src/internal/runbooks/review-loop.md), by the Encore environment's NAME:
 *
 *   production   production-aws / production     academorix.com host map (ADR 0014)
 *   staging      `staging` (Encore Cloud)  today's staging hosts, unchanged: staging.console.,
 *                and any other name        staging.ops., staging.api., staging.academorix.com
 *   stagingAws   `staging-aws` (UAE)       the production host map on academorix.online: app.,
 *                                          auth., ops., api. (Encore custom domain), <slug>.
 *   dev          `dev` (Encore Cloud)      no custom domain: its own encr.app API and the
 *                                          `academorix-<app>-dev` Workers on workers.dev; tracks
 *                                          `integrate/launch`
 *   preview      `pr<N>` (one per pull     its own encr.app API and the `pr-<N>` aliases of the
 *                request)                  `academorix-<app>-preview` Workers on workers.dev
 *   local        `encore run`, `encore test`
 *
 * On workers.dev the console and the ops console reach the API through their own Worker
 * (same-origin `/api` proxy), so the session cookie stays first-party and host-only.
 *
 * A value the owner has not supplied yet is "" — an empty client id means "provider off" and the
 * feature reports "not configured", exactly like an empty secret. Fill the named constants below.
 */

export type EnvName = "local" | "test" | "staging" | "production";

export interface EnvConfig {
  readonly name: EnvName;
  /**
   * The ONE active cloud region of this cell (ACA-3982, `activeCloudRegion` in @academorix/domain):
   * every runtime region here (`email.ses.region`) derives from it. Null on a self-hosted cell whose
   * host region (`ACADEMORIX_SELFHOST_REGION`) is unset or unknown: email is then refused
   * (`region_unknown`), never sent from a default region.
   */
  readonly activeRegion: string | null;
  /**
   * This environment's public API origin, no trailing slash: the custom domain when one is set
   * (PUBLIC_API_ORIGIN — same site as the console, so Better Auth's session cookie is first-party),
   * else Encore's own `apiBaseUrl`. Better Auth's baseURL, JWT issuer/audience, OAuth callbacks
   * and emailed links all use it.
   */
  readonly apiBaseUrl: string;
  /** The console web app's origin (calendar connect returns here): `app.` in production (ADR 0014). */
  readonly consoleUrl: string;
  /** Where every sign-in screen lives (ADR 0014 §1): reset-password links open here. */
  readonly authUrl: string;
  /** The ops console's origin (ADR-0015): the other place a reset link may open. "" = none. */
  readonly opsUrl: string;
  /**
   * Every web origin Better Auth trusts in THIS environment, and nothing of another one (ACA-2766):
   * there is no shared static list, so production never trusts a staging host and staging never
   * trusts a production host. Never a wildcard on a shared suffix (workers.dev, encr.app): exact
   * origins there. The local dev servers and the app scheme are added by identity on top
   * (`sign-in-hosts.ts`).
   */
  readonly trustedOrigins: readonly string[];
  /**
   * Better Auth's `useSecureCookies` (ACA-2766): every cookie is `Secure` and named with the
   * `__Secure-` prefix, so a browser only ever sends it over HTTPS and a plain-HTTP page can't
   * plant or overwrite one under that name. The prefix does NOT stop a sibling HTTPS host under the
   * same registrable domain from setting a `Domain=` cookie of the same name, and the browser sends
   * production's `Domain=academorix.com` cookie to every staging host too; that is what
   * `cookiePrefix` is for. On in every environment served over HTTPS (staging included, host-only
   * or not); off only for a local run and `encore test` (plain `http://localhost`).
   */
  readonly secureCookies: boolean;
  /**
   * Better Auth's `cookiePrefix` (ACA-2766): the part of every cookie name before the dot
   * (`__Secure-<prefix>.session_token`). Production keeps Better Auth's default `better-auth`, so
   * no production session is lost. The Encore Cloud staging environment is `academorix-staging`:
   * its hosts sit under academorix.com, where the browser also sends production's
   * `Domain=academorix.com` cookies, and Better Auth keeps the last value of a repeated name, so
   * one shared name would let staging read production's token or lose its own session to it.
   * staging-aws (academorix.online), dev and previews (workers.dev, a public suffix) and a local
   * run are on other sites, where production's cookie never arrives.
   */
  readonly cookiePrefix: string;
  /**
   * Hosts (and every host under them) refused as an origin or a sign-in return address even when a
   * wildcard in `trustedOrigins` would match them: the internal sites behind Access that share the
   * staging-aws apex (`STAGING_AWS_DENIED_HOSTS`). Checked before the wildcard. [] = none.
   */
  readonly untrustedHosts: readonly string[];
  /**
   * The session cookie's `Domain` (ADR 0014 §4): `academorix.com` in production so `auth.`, `app.`
   * and every `<slug>.` host share one sign-in. "" = host-only — staging shares the registrable
   * domain with production until it has its own (§3), so its cookie must never widen.
   */
  readonly sessionCookieDomain: string;
  /** The public landing's origin, which serves `/s/<token>` share pages. */
  readonly siteUrl: string;
  /**
   * The WebAuthn relying-party id for passkeys: the registrable domain the console runs on, so
   * a passkey made on `staging.console.` or a workspace host is valid there. Never the API host —
   * the browser rejects an RP id that isn't a suffix of the page's own host.
   */
  readonly passkeyRpId: string;
  /**
   * The WebAuthn origins the mobile app's native passkey ceremony reports (identity/security.ts):
   * iOS `https://<passkeyRpId>`; Android `android:apk-key-hash:<signing cert SHA-256>` once the
   * release certificate's fingerprint is filled in below.
   */
  readonly passkeyNativeOrigins: readonly string[];
  readonly footbar: {
    /** The public OAuth client id; "" = Footbar not configured here. */
    readonly clientId: string;
    /** The registered https callback — it must match Footbar's app settings exactly. */
    readonly redirectUri: string;
    readonly tier: ProviderTier;
    /** Override of the Footbar API base (sandbox); undefined = the provider default. */
    readonly baseUrl: string | undefined;
    /** No real Footbar app: the flow runs against recorded / sandbox responses. */
    readonly sandbox: boolean;
  };
  /** Sign-in (Better Auth) client ids. "" = that provider is off. */
  readonly signIn: { readonly google: string; readonly microsoft: string; readonly apple: string };
  /** Calendar-sync client ids. "" = that provider is off. */
  readonly calendar: { readonly google: string; readonly microsoft: string };
  /**
   * The Meta ad-account connector (ACA-1521): the public id of the Meta app that asks an academy
   * for `ads_management`. "" = the connector is not configured here (connect answers
   * `marketing_meta_ads_not_configured`). Its pair is the secret `MetaAdsAppSecret`.
   */
  readonly metaAds: { readonly appId: string };
  /** The cross-academy person registry (blocked on the data-residency decision). */
  readonly personRegistryEnabled: boolean;
  /**
   * The sandbox override of the sign-up policy (ACA-2135): true locally and in tests, where sign-up
   * is always open. false in staging and production, where the Ops-global setting
   * `signup.inviteOnly` (off by default) decides (identity/signup-policy.ts `signupInviteOnly`).
   */
  readonly signupOpen: boolean;
  /**
   * Stripe publishable key (`pk_test_…` / `pk_live_…`) — public by design, served to clients in
   * the Member Config (spec 042). "" = card payments not configured for clients here. Its pair,
   * `StripeSecretKey`, is a secret() and never appears in this file.
   */
  readonly stripePublishableKey: string;
  /**
   * WhatsApp Cloud API (Meta), Academorix's managed WhatsApp Business number. Public ids only;
   * the access token and app secret are secrets (`WhatsAppAccessToken`, `WhatsAppAppSecret`,
   * `WhatsAppWebhookVerifyToken`). "" phone number id = WhatsApp not configured here.
   */
  readonly whatsapp: {
    /** The sending number's Phone Number ID (WhatsApp Manager → API setup). */
    readonly phoneNumberId: string;
    /**
     * The Academorix Assistant's own sending number (ACA-2733): a second Phone Number ID on the same
     * Meta app, kept apart from the academy messaging number above. Inbound messages to it go only to
     * the assistant channel adapter, never to a staff-family message thread. Its token is the secret
     * `WhatsAppAssistantAccessToken`; the app secret and the webhook are shared. "" = no assistant
     * sender here (an inbound message naming the messaging number, or none, is messaging's; one
     * naming any other number is dropped, never relayed). Never equal to
     * `phoneNumberId` (an equal id counts as not configured).
     */
    readonly assistantPhoneNumberId: string;
    /**
     * ACA-2748: the assistant number above as people dial it, international digits without "+"
     * (`https://wa.me/<number>`): the WhatsApp connect button opens a chat with it. Public, not a
     * secret. "" = no WhatsApp button here.
     */
    readonly assistantNumber: string;
    /** The WhatsApp Business Account id (WhatsApp Manager): its template catalogue is synced (13.5). */
    readonly businessAccountId: string;
    /** The approved utility template used outside the 24-hour window: {{1}} academy, {{2}} text. */
    readonly templateName: string;
    /** Languages that template is approved in (the first is the fallback). */
    readonly templateLanguages: readonly string[];
    /**
     * Whether the hourly template-catalogue sync runs (13.5). An explicit switch, separate from
     * the ids: off in every environment until the template is approved in WhatsApp Manager.
     */
    readonly templateSync: boolean;
  };
  /**
   * ACA-2737 / ACA-2748: the Academorix Assistant's Telegram bot. Its token and webhook secret are
   * secrets (`TelegramAssistantBotToken`, `TelegramAssistantWebhookSecret`); its username is public
   * (`https://t.me/<username>`): the Telegram connect button opens a chat with it. "" = no Telegram
   * button here.
   */
  readonly telegram: {
    /** The bot's username, without "@" (BotFather; it ends in "bot"). */
    readonly assistantBotUsername: string;
  };
  /**
   * The host an academy's custom domain points its CNAME at (Settings → Domains, ADR 0014 §7:
   * the Cloudflare for SaaS fallback origin, so custom domains land on the console's edge).
   */
  readonly customDomainTarget: string;
  /**
   * The Cloudflare zone holding Custom Hostnames (Cloudflare for SaaS, ADR 0014 §7) — an id,
   * not a secret. "" = not enabled: domains stop at "DNS verified" and no certificate is ordered.
   */
  readonly cloudflareZoneId: string;
  /**
   * Academy websites (ADR-0021): `<slug>.<sites.apex>` serves an academy's public site (or
   * `<slug><sites.apex>` on one DNS label when the apex starts with "-", a join apex: staging's
   * `<slug>-sites-staging.academorix.com`, ACA-2171; `siteSlugHost` in platform/service-kit/site-hosts.ts), and a
   * website custom domain CNAMEs to `sites.domainTarget`. `apex: ""` = slug hosts off (row 3.14).
   * `purgeOrigin` is the `apps/sites/sites` Worker's own origin (ours, never an academy's domain):
   * marketing posts a publish purge to `<purgeOrigin>/api/revalidate`. "" = no purge call.
   * `formerApexes`: apexes slug hosts used to live under. `<slug>.<former apex>` still resolves
   * to the academy, and the site answers a permanent redirect to its primary host (ADR-0021 §4).
   */
  readonly sites: {
    readonly apex: string;
    readonly formerApexes: readonly string[];
    readonly domainTarget: string;
    readonly purgeOrigin: string;
    /**
     * A second apex for a developer's own machine only (`local`): `<slug>.localhost` (any port)
     * reads Encore directly, so the sites app on `http://elite.localhost:3160` needs no stand-in
     * API. Empty everywhere else. It is NOT in `ALL_SITE_APEXES`: the console itself runs on
     * `localhost`, which must stay a trusted sign-in origin.
     */
    readonly localApex: string;
  };
  /**
   * #15: the one branded short-link origin for every public link (SMS / WhatsApp / push, QR,
   * marketing), e.g. `https://go.academorix.com`. A Cloudflare rewrite sends
   * `<origin>/<path>` to the API's `/go/<path>`. "" = not set up: links use `<api>/go/…`.
   */
  readonly shortLinkOrigin: string;
  /**
   * Server-side ad conversions (row 20.16; marketing `ad-conversions.ts`): the Meta pixel id and
   * the GA4 measurement id (`G-…`), both public. Pairs: secrets `MetaConversionsApiToken` and
   * `Ga4MeasurementProtocolSecret`. "" = that provider off.
   *
   * Google Ads offline conversions: the customer id that owns the sign-up conversion action,
   * that action's numeric id, the manager account the OAuth user works through ("" = none) and
   * the OAuth client id (public). Pairs: secrets `GoogleAdsDeveloperToken`,
   * `GoogleAdsOAuthClientSecret`, `GoogleAdsRefreshToken`. Any of them missing = Google Ads off.
   */
  readonly adConversions: {
    readonly metaPixelId: string;
    readonly ga4MeasurementId: string;
    readonly googleAdsCustomerId: string;
    readonly googleAdsConversionActionId: string;
    readonly googleAdsLoginCustomerId: string;
    readonly googleAdsOAuthClientId: string;
  };
  /**
   * Row 20.28: sandbox academies take card payments on Stripe TEST mode (`paymentProviderFor`,
   * secrets `StripeTestSecretKey`, `StripeTestWebhookSecret`, `StripeTestConnectWebhookSecret`).
   * false = off: a sandbox academy takes no card payments and cannot connect Stripe, and the
   * test-mode webhook secrets are ignored. On locally and in tests (the fake provider).
   */
  readonly stripeSandboxRouting: boolean;
  /**
   * Row 17.4: read the people a KYB result names (registry / document sources) from the
   * provider's webhook and add them to the business case as parties (`verification/webhook.ts`).
   * false = off: the webhook still lands the case result, the people in it are ignored and
   * parties are only the ones an owner / admin declares. On locally and in tests.
   */
  readonly kybPartySources: boolean;
  /**
   * Oversight's approvals engine (ACA-1539, OV-P6, HIGH, flag key `oversightApprovals`): the five approval
   * routes of `services/oversight` and the governing of an authority's writes. false = off: every route
   * answers `not_found` and nothing is held for approval (a governed write applies at once, as before).
   * On locally, in tests and in staging; always off in production until the owner turns it on.
   */
  readonly oversightApprovals: boolean;
  /**
   * Which service sends email (`channels.ts`), per environment: `resend` | `ses`. Not a secret and
   * not a code path: this one value is the switch. Default `resend` everywhere until the owner has
   * verified the sending domain in SES and moved the account out of the sandbox
   * (apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md, "Amazon SES"). Choosing `ses` never falls back to
   * Resend: a send SES cannot take fails with a provider error.
   */
  readonly email: {
    readonly provider: EmailProviderId;
    /**
     * The bare From addresses (no display name), the only place a sender address is written
     * (`EMAIL_ACADEMY_DOMAIN` below; guard test `platform/service-kit/__tests__/mail-sender-guard.test.ts`).
     *  - `account`: Academorix's own mail (sign-in, verification, founder, billing to an academy), on the root domain.
     *  - `academy`: mail sent for an academy (notifications, digests, campaigns, lead and family mail),
     *    on the sending subdomain, so a spam complaint can't reach root-domain mail (ACA-2163).
     */
    readonly from: { readonly account: string; readonly academy: string };
    readonly ses: {
      /** The AWS region of the SES identity (`email.ses.region`). Nothing assumes SES exists there. */
      readonly region: string;
      /** The SES configuration set whose event destination is the SNS topic ("" = none: no bounce events). */
      readonly configurationSet: string;
      /** The AWS account id that owns the SNS topic; with `region` it is the only topic the webhook trusts. "" = webhook answers 503. */
      readonly accountId: string;
      /** The SNS topic name the webhook trusts ("" = any topic of the account; "" in sandbox). */
      readonly topic: string;
    };
    /**
     * ACA-2738 / ACA-3137, the Academorix Assistant by email: `address` is where people write to the
     * assistant, and the Reply-To of its answers. SES Mail Manager in the configured self-host region
     * receives it (an
     * OPEN ingress point whose traffic policy admits that address only) and its rule set's one
     * action writes the raw message to the private bucket NAMED `bucket` under `prefix`
     * (infra/selfhost/src/mail-ingress.ts); the assistant polls that prefix and deletes each object
     * after its parse, in the ACTIVE self-host region (`activeSelfHostRegion`: the host's
     * `ACADEMORIX_SELFHOST_REGION`, `AWS_REGION` only as a check that must agree, ACA-3982; unset,
     * unknown or disagreeing = off). Any "" = off (no mail
     * is read; the assistant answers none). Names only, not secrets.
     */
    readonly assistantInbound: {
      readonly address: string;
      readonly bucket: string;
      readonly prefix: string;
    };
  };
}

export type EmailProviderId = "resend" | "ses";

// --- Email provider (owner switch, one line per environment) -------------------------------
/**
 * The email switch is keyed on the ENCORE ENVIRONMENT NAME, so the AWS environments move alone:
 * `staging-aws` and `production-aws` each have a line of their own, apart from Encore Cloud's `staging`
 * and `production` (and dev / preview, which follow `staging`). Local and test are never keyed
 * here: they stay on "resend" with nothing set (test never reaches a provider; local uses Mailpit).
 */
export type EmailEnvKey = "staging" | "production" | "stagingAws" | "prodAws";
const PROD_AWS_ENCORE_ENV = "production-aws";
export function emailEnvKey(name: EnvName, encoreEnvName: string): EmailEnvKey {
  const env = encoreEnvName.trim().toLowerCase();
  if (env === STAGING_AWS_ENCORE_ENV) return "stagingAws";
  if (env === PROD_AWS_ENCORE_ENV) return "prodAws";
  return name === "production" ? "production" : "staging";
}
/** `email.provider`: "resend" | "ses". Change one line and deploy to move that environment's email. */
const EMAIL_PROVIDER: Record<EmailEnvKey, EmailProviderId> = {
  staging: "resend",
  production: "resend",
  stagingAws: "resend",
  prodAws: "resend",
};
/** The local part of every From address. */
const EMAIL_FROM_LOCAL = "notifications";
/** The root domain: account mail (sign-in, verification, billing to an academy) always sends from it. */
const EMAIL_ACCOUNT_DOMAIN = "academorix.com";
/** The sending subdomain for academy mail (verified in Resend, eu-west-1, 23 Nov 2026). */
const EMAIL_SENDING_DOMAIN = "mail.academorix.com";
/**
 * `email.from.academy`: the domain academy mail sends from, per environment (ACA-2163). Every
 * environment is on the sending subdomain, so a spam complaint cannot reach root-domain mail.
 * ROLLBACK, one line per environment: set it to `EMAIL_ACCOUNT_DOMAIN` (the root) and deploy.
 * (apps/academorix/docs/src/internal/runbooks/email-sending-domain.md.) `stagingAws` / `prodAws` use Resend too (`EMAIL_PROVIDER`);
 * moving one of them to SES needs an SES sender identity for the subdomain first.
 */
const EMAIL_ACADEMY_DOMAIN: Record<EmailEnvKey, string> = {
  staging: EMAIL_SENDING_DOMAIN,
  production: EMAIL_SENDING_DOMAIN,
  stagingAws: EMAIL_SENDING_DOMAIN,
  prodAws: EMAIL_SENDING_DOMAIN,
};
/*
 * `email.ses.region` is the cell's active region (ACA-3982, `EnvConfig.activeRegion`), never a fixed
 * one: production-selfhost in eu-south-1 sends from eu-south-1 (SES sending and Mail Manager are both
 * offered there), a cell with no known region sends nothing (`ses:bad_region`, and `sendEmail` refuses
 * `region_unknown` first).
 */
/** `email.ses.configurationSet`: the SES configuration set that publishes Bounce / Complaint / Delivery to SNS. */
const EMAIL_SES_CONFIGURATION_SET: Record<EmailEnvKey, string> = {
  staging: "",
  production: "",
  stagingAws: "",
  prodAws: "",
};
/** The AWS account id (12 digits, not a secret) that owns the SES SNS topic, per environment. "" = off. */
const EMAIL_SES_ACCOUNT_ID: Record<EmailEnvKey, string> = {
  staging: "",
  production: "",
  stagingAws: "",
  prodAws: "",
};
/** The SNS topic NAME the webhook trusts, per environment. "" = any topic of the account. */
const EMAIL_SES_TOPIC: Record<EmailEnvKey, string> = {
  staging: "",
  production: "",
  stagingAws: "",
  prodAws: "",
};
/**
 * `email.assistantInbound` (ACA-2738, ACA-3137): the assistant's inbound address, the NAME of the
 * private bucket SES Mail Manager writes to (in the configured self-host region) and the rule's prefix, per environment
 * (the CDK app's outputs `AssistantMailBucket` / `AssistantMailPrefix`, infra/selfhost/RUNBOOK-PROD.md
 * §11). "" = off. The owner fills them once the self-host mail ingress is applied; production stays
 * off while `ai.channels.email` is off.
 */
const EMAIL_ASSISTANT_INBOUND: Record<
  EmailEnvKey,
  { address: string; bucket: string; prefix: string }
> = {
  staging: { address: "", bucket: "", prefix: "" },
  production: { address: "", bucket: "", prefix: "" },
  stagingAws: { address: "", bucket: "", prefix: "" },
  prodAws: { address: "", bucket: "", prefix: "" },
};

// --- Values the owner fills in (empty = off) -----------------------------------------------

/**
 * The vision GPU Cloud Run jobs (ADR 0073 addendum; `infra/gcp-vision/gpu.tf`), per Encore environment
 * NAME: public ids only (the GCP project id, its project number and the job name, the same name in the
 * EU and the US region). The regions are fixed by the video service (europe-west4, and us-central1 for
 * the declared fallback), never set here. An environment without an entry refuses the "cloudrun-gpu"
 * runner, whatever its flags say.
 *
 * `staging-gcp` (ACA-2506), the Encore environment that runs in academorix-staging: from the Terraform
 * config, not from an apply: `project` in `infra/gcp-vision/envs/staging.tfvars`, `local.gpu_job_name` in
 * `gpu.tf` (the job exists once stage 2 of apps/academorix/docs/src/internal/runbooks/gcp-vision.md section 5 is applied). The project
 * number is academorix-staging's, confirmed in GCP 28 Nov (CTO, `gcloud projects describe`); it is also the
 * numeric prefix of its OAuth client ids below (Google names a client `<project number>-…`). Production
 * stays EMPTY until its DPIA and the EU / US processing addendum are signed.
 *
 * ACA-3996 (CTO ruling 3 Dec 2026): EMPTY in every environment. No video job, frame, clip or URL goes
 * to Google Cloud; the `staging-gcp` entry was removed, and the video service refuses any entry put
 * back here (`cloudRunDispatchTarget`, worker-target.function.ts) until the Milan video lane lands its
 * own target.
 */
export interface VideoGpuJobIds {
  /** The GCP project id. */
  project: string;
  /** The GCP project number (Cloud Run may name executions by it). */
  projectNumber: string;
  /** The Cloud Run job's name (`academorix-vision-gpu`). */
  job: string;
}
export const VIDEO_GPU_JOBS_BY_ENV_NAME: Readonly<Record<string, VideoGpuJobIds>> = {};

/**
 * Google sign-in OAuth client ids (public), per environment: staging from GCP project
 * academorix-staging ("Academorix Sign-in (staging)"), production from project academorix
 * ("Academorix Sign-in (production)", 2026-10-14). Pair: secret `GoogleClientSecret` (set per environment).
 */
const GOOGLE_SIGN_IN_CLIENT_ID = {
  staging: "689451457252-jhves0lc8uu512jfdtf73n1lck1iq1ul.apps.googleusercontent.com",
  production: "526761810384-n0pho34v4bt5habgumkv4ddak6elek49.apps.googleusercontent.com",
} as const;
/**
 * The Android app's release signing certificate SHA-256 fingerprint (public: EAS → Credentials →
 * Android → "SHA-256 Fingerprint", `AA:BB:…`). It becomes the passkey origin Android reports
 * (`android:apk-key-hash:…`) and belongs in academorix.com's `assetlinks.json` too.
 * "" = native passkeys on Android answer "not configured".
 */
const ANDROID_SIGNING_CERT_SHA256 = "";
/** Microsoft sign-in client id (public). Pair: secret `MicrosoftClientSecret`. */
const MICROSOFT_SIGN_IN_CLIENT_ID = "";
/**
 * Sign in with Apple services id (public). Pair: secret `AppleClientSecret`, a token signed with
 * key 5N7FA2XD53 that expires 2027-04-01 (Apple caps it at ~6 months; regenerate before then).
 * Registered on the temporary Apple team X9L33G82W3 (owner, 2026-10-03); moves to the Figentra
 * team before the public App Store release.
 */
const APPLE_SIGN_IN_CLIENT_ID = "app.academorix.signin";
/**
 * Google Calendar OAuth client ids (public), per environment: staging from academorix-staging
 * ("Academorix Calendar (staging)"), production from academorix ("Academorix Calendar
 * (production)", created 2026-11-12; redirect https://api.academorix.com/integrations/calendar/
 * google/callback). Google's sensitive-scope verification for `calendar.events` is pending: until
 * it passes, the production app is limited to 100 users and shows the unverified-app screen.
 * Pair: secret `GoogleCalendarClientSecret` (Infisical prod, set by the owner).
 */
const GOOGLE_CALENDAR_CLIENT_ID = {
  staging: "689451457252-tasgisch92t67e1ltmrvh9vgkngpepi4.apps.googleusercontent.com",
  production: "526761810384-dpf2m3i0q2gh63b4idtj9lso3nrgjsqu.apps.googleusercontent.com",
} as const;
/**
 * Microsoft Calendar client id (public), one value for every environment: Entra app "Academorix
 * Calendar" (created 2026-11-12; any Entra tenant + personal Microsoft accounts; Web redirects
 * https://api.academorix.com/integrations/calendar/microsoft/callback and
 * https://staging.api.academorix.com/integrations/calendar/microsoft/callback; Graph delegated
 * Calendars.ReadWrite + offline_access). Publisher verification is pending. Pair: secret
 * `MicrosoftCalendarClientSecret` (Infisical staging + prod, set by the owner).
 */
const MICROSOFT_CALENDAR_CLIENT_ID = "bf43b1f7-80cf-4605-afd5-132335a1289d";

/**
 * The Meta app of the ad-account connector (ACA-1521), per environment: its public app id, or ""
 * while the owner has not registered it (Meta app "Academorix Ads", Marketing API with
 * ads_management, ads_read, business_management, pages_show_list and pages_manage_ads; redirect
 * `<apiBaseUrl>/integrations/meta-ads/callback`). The owner writes the id here and sets the secret
 * `MetaAdsAppSecret` and the keyring `MetaAdsTokenEncryptionKey` (Infisical); until then the
 * connector says it is not set up, whatever the Ops switch says.
 */
const META_ADS_APP_ID = { staging: "", production: "" } satisfies Record<string, string>;
/** The local / test sandbox app id (no real Meta app; every Graph call goes to the fake). */
const META_ADS_LOCAL_APP_ID = "academorix-local-meta-ads";

/** Footbar app "Academorix Staging" (public client id; its secret is `FootbarClientSecret`). */
const FOOTBAR_STAGING_CLIENT_ID = "EO37vO3tAGpFOSdL3pkh6ojxj24EZGMI0dlHBfnh";
/**
 * Footbar app "Academorix" (app 1305, registered 2026-11-28; public client id). Redirect
 * https://api.academorix.com/integrations/footbar/callback. Its client secret is the Encore secret
 * `FootbarClientSecret`, set for production by the owner. This makes Footbar configured, not on:
 * the `wearables` module stays in `PILOT_OFF_MODULES` until an operator turns it on per academy.
 */
const FOOTBAR_PRODUCTION_CLIENT_ID = "zbqoXIB62hkn8LBczih8lbQxCCHbb1iASxY30zAI";
/** The local / test sandbox client id (no real Footbar app). */
const FOOTBAR_LOCAL_CLIENT_ID = "academorix-local";

/** staging-aws's base domain (zone on Cloudflare; DNS records are made by the owner). */
export const STAGING_AWS_APEX = "academorix.online";

/**
 * Internal sites behind Cloudflare Access (360 = the internal hub, pitch = the pitch site) that
 * share staging-aws's apex. They are not academy hosts, so `https://*.academorix.online` must not
 * make them a trusted origin; their slugs are in `RESERVED_WORKSPACE_SLUGS` too. staging-aws only.
 */
export const STAGING_AWS_DENIED_HOSTS: readonly string[] = [
  `360.${STAGING_AWS_APEX}`,
  `pitch.${STAGING_AWS_APEX}`,
];

/**
 * ACA-3137 FLAG 1: academorix.online stopped being a site apex (staging-aws's platform domain), which
 * took it out of every environment's refused hosts. Production and the Encore `staging` environment
 * keep refusing everything under it, as before, as an Origin and as a return address: it is another
 * environment's domain, and their own trusted origins never named it.
 */
export const OTHER_ENV_DENIED_HOSTS: readonly string[] = [STAGING_AWS_APEX];

/**
 * Seeded demo academies whose slug is older than the slug rules (the demo world's `ace`, 3
 * characters): the wildcard covers workspace slugs only, so their hosts are named exactly, on
 * staging-aws only (services/encore.app already lists them for CORS). Lead F45, Wave 6.
 */
export const STAGING_AWS_DEMO_ORIGINS: readonly string[] = [`https://ace.${STAGING_AWS_APEX}`];

/**
 * Custom API domains (Encore → Settings → Custom Domains, CNAME → custom-domain.encr.app). The
 * browser console needs the API on the same site as itself: a cookie set by *.encr.app is a
 * third-party cookie and is blocked. "" = Encore's own URL (dev and previews, which the console
 * reaches through its Worker's same-origin proxy instead).
 */
const PUBLIC_API_ORIGIN = {
  local: "",
  staging: "https://staging.api.academorix.com",
  stagingAws: `https://api.${STAGING_AWS_APEX}`,
  production: "https://api.academorix.com",
  dev: "",
  preview: "",
} as const;

/**
 * The Encore Cloud environment that tracks `integrate/launch` (backend.yml rolls it out after CI
 * passes, then seeds the demo world; repository variable DEV_ENCORE_ENV). Only an environment of
 * exactly this name gets the dev hosts: `staging` keeps its own.
 */
export const DEV_ENCORE_ENV = "dev";
/** staging on AWS (UAE): the release candidate once the owner cuts over (STAGING_ENCORE_ENV). */
export const STAGING_AWS_ENCORE_ENV = "staging-aws";

/**
 * The Cloudflare account's workers.dev subdomain (Workers → Settings; an address, not a secret).
 * Dev and preview frontends live under it: `<worker>.academorix.workers.dev` and
 * `pr-<N>-<worker>.academorix.workers.dev` (packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh uses the same).
 */
export const WORKERS_DEV = "academorix.workers.dev";
const workerOrigin = (worker: string, alias = "") =>
  `https://${alias ? `${alias}-` : ""}${worker}.${WORKERS_DEV}`;

/**
 * A preview's pull request number: from its Encore environment name (`pr123`; `pr:123` and
 * `pr-123` are read too), else from its own API host (`https://pr123-<app>.encr.app`), or null.
 */
export function previewNumber(encoreEnvName: string, apiBaseUrl = ""): number | null {
  const m =
    /^pr[-:_]?(\d{1,7})$/.exec(encoreEnvName.trim().toLowerCase()) ??
    /^https:\/\/pr(\d{1,7})-[a-z0-9-]+\.encr\.app\/?$/.exec(apiBaseUrl.trim().toLowerCase());
  return m ? Number(m[1]) : null;
}

/** Which host set an environment serves (see the table at the top). */
export type HostSet = "local" | "staging" | "stagingAws" | "production" | "dev" | "preview";
export function hostSetFor(name: EnvName, encoreEnvName = "", preview = false): HostSet {
  if (name === "test" || name === "local") return "local";
  if (name === "production") return "production";
  if (preview) return "preview";
  const env = encoreEnvName.trim().toLowerCase();
  if (env === DEV_ENCORE_ENV) return "dev";
  if (env === STAGING_AWS_ENCORE_ENV) return "stagingAws";
  // `staging`, and any other name: today's staging hosts.
  return "staging";
}

/**
 * Stripe publishable keys (public, not secrets), per environment. The owner fills them from the
 * Stripe dashboard (test mode for staging). "" = clients get `publishableKey: null`.
 */
const STRIPE_PUBLISHABLE_KEY = {
  staging:
    "pk_test_51ULBRTDmTrZ35Pgoc0WgsJJcc71Izv284w02WG9smbm6Fc16f1v8iay88qDgyx7KnxGb0cEjqEg1u9CJYHO7qo6B00L3aNbJZQ",
  production:
    "pk_live_51ULBRTDmTrZ35PgoichSV4gSxKY7DI0VfLPg7ePaEqBnIsb9B76qtTWoXOTXSGWqaRfqkHyZfBT4MMMChYBv2amK009jkdJ9sS",
} as const;

/*
 * WhatsApp Cloud API Phone Number IDs (public Meta ids, not secrets), per environment:
 * `WHATSAPP_PHONE_NUMBER_ID` in `@academorix/domain` (add-on-availability.ts), imported above, so
 * the Apps store and the add-on rules read the very values this file selects (ACA-2971 lt5).
 * Staging is Meta's test number; production stays "" until the real number is registered.
 */
/**
 * The Academorix Assistant's own WhatsApp Phone Number IDs (ACA-2733; public Meta ids, not
 * secrets), per environment. The owner sets each value: staging gets a number added to the test
 * account (Meta's test number above stays the academy messaging sender), production waits for the
 * production assistant number (owner step ACA-2758). "" = no assistant sender in that environment.
 */
const WHATSAPP_ASSISTANT_PHONE_NUMBER_ID = { staging: "", production: "" } as const;
/**
 * ACA-2748: the assistant numbers above as people dial them (international digits, no "+"), per
 * environment, for the WhatsApp connect button. Public, not secrets; the owner sets each value with
 * its Phone Number ID (owner step ACA-2758). "" = no WhatsApp button in that environment.
 */
const WHATSAPP_ASSISTANT_NUMBER = { staging: "", production: "" } as const;
/**
 * ACA-2737 / ACA-2748: the assistant's Telegram bot username per environment (public; the owner
 * creates the bot and sets its token, owner step ACA-2759). "" = no Telegram button there.
 */
const TELEGRAM_ASSISTANT_BOT_USERNAME = { staging: "", production: "" } as const;
/**
 * The WhatsApp Business Account ids (public Meta ids, not secrets). Staging is the test account
 * (owner, 27 Nov); production stays "" until the real account is registered.
 */
const WHATSAPP_BUSINESS_ACCOUNT_ID = { staging: "1591689239740605", production: "" } as const;
/**
 * The template-catalogue sync switch, off in every environment: on once `academy_update` is
 * approved in WhatsApp Manager. The access token, app secret and verify token are secrets the owner
 * sets in Infisical, never here.
 */
const WHATSAPP_TEMPLATE_SYNC = false;
/** The utility template (submit it in WhatsApp Manager; text in services/platform/notifications/README.md). */
const WHATSAPP_TEMPLATE = { name: "academy_update", languages: ["en", "ar"] } as const;

/** Residency decision pending: the registry stays off everywhere (tests enable it themselves). */
const PERSON_REGISTRY_ENABLED = false;

/** CNAME target of academy custom domains, per environment (Settings → Domains). */
const CUSTOM_DOMAIN_TARGET = {
  local: "tenants.academorix.test",
  // ADR 0014 §3: staging moves to its own domain once staging-aws takes over.
  staging: "tenants.staging.academorix.com",
  // Shown in Settings → Domains; custom domains stay off there (no zone id below).
  stagingAws: `tenants.${STAGING_AWS_APEX}`,
  production: "tenants.academorix.com",
  dev: "tenants.academorix.test",
  preview: "tenants.academorix.test",
} as const;

/**
 * The academorix.com zone id per environment (not a secret). Cloudflare for SaaS is on in
 * production (fallback origin tenants.academorix.com); staging stays off — one fallback origin
 * per zone, so staging hostnames would land on production — until staging has its own zone.
 */
const CLOUDFLARE_ZONE_ID = {
  local: "",
  staging: "",
  stagingAws: "",
  production: "92ee59481d0f70511e94ad46d7a09332",
  dev: "",
  preview: "",
} as const;

/**
 * Cloudflare Access in front of the test environments' consoles (owner, 26 Nov: Dev tools on dev,
 * staging and every preview, all behind Access). The test-environment developer endpoints
 * (`testEnvOnly`, platform/service-kit/test-env-only.ts) admit a call outside a local run only with a valid
 * `Cf-Access-Jwt-Assertion` signed by this team and addressed to one of the listed Access
 * applications. Not secrets: a team name and Access application AUD tags (Zero Trust → Access →
 * Applications → <app> → Overview → "Application Audience (AUD) Tag").
 *
 * Config keys (set by Idris / the owner; "" or [] = unset, and an unset value FAILS CLOSED: every
 * such call answers `not_found`):
 *   - `cfAccess.teamDomain`         the Zero Trust team, `<team>` of `<team>.cloudflareaccess.com`
 *   - `cfAccess.audiences.dev`      AUD tags of the dev console / ops console Access apps
 *   - `cfAccess.audiences.preview`  AUD tags of the preview consoles' Access apps
 *   - `cfAccess.audiences.staging`  AUD tags of the staging (staging-gcp, staging-aws) console / ops apps
 * Production has no key on purpose: these endpoints never answer there, whatever is presented.
 *
 * Set by the CTO / Idris, 27 Nov (public AUD tags, not secrets):
 *   - staging: Access app "Academorix console dev routes (staging)", covering `/api/dev/*` and
 *     `/api/auth/dev/*` on staging.console.academorix.com. Both staging environments (`staging-gcp`,
 *     `staging-aws`) resolve to this key (`testEnvKind` → "staging").
 *   - preview: none (CTO, 27 Nov: previews are retiring), so previews have no Dev tools: every
 *     call there fails closed.
 *   - dev: none yet (local only), so a dev call outside a local run fails closed.
 * The staging console Worker checks the same staging AUD itself before forwarding
 * (apps/academorix/console/src/worker/access-jwt.ts; its `CF_ACCESS_AUD` var comes from Infisical `/ci` at deploy
 * time, packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh); the API checks again.
 */
export const CF_ACCESS_TEAM_DOMAIN = "academorix.cloudflareaccess.com";
export type CfAccessEnvKey = "dev" | "preview" | "staging";
export const CF_ACCESS_AUDIENCES: Readonly<Record<CfAccessEnvKey, readonly string[]>> = {
  dev: [],
  preview: [],
  staging: ["4d0495d8462c3f90da96c761e2d2c4e9b32056fcbf3480144c28e14d100ab668"],
};

/** The Access verification settings of a test environment (`cfAccess.*` above). */
export interface CfAccessConfig {
  readonly teamDomain: string;
  readonly audiences: readonly string[];
}

export function cfAccessConfig(key: CfAccessEnvKey): CfAccessConfig {
  return {
    teamDomain: CF_ACCESS_TEAM_DOMAIN,
    audiences: CF_ACCESS_AUDIENCES[key].filter((a) => a.trim() !== ""),
  };
}

/**
 * Academy website hosts (ADR-0021 §4). Production's slug hosts live on a domain of their own
 * (owner decision A, 22 Nov, ACA-2095; moved at the 25 Nov launch): `<slug>.academorix.site`, so
 * a public site shares no cookie or wildcard with the signed-in console. Staging's primary host is
 * `<slug>-sites-staging.academorix.com` (ACA-2171, CTO 27 Nov), a join apex (leading "-": the
 * slug and the suffix share one DNS label, so the Universal SSL `*.academorix.com` certificate
 * covers it; platform/service-kit/site-hosts.ts). Its 25 Nov `<slug>.academorix.online` previews are no
 * site apex any more (ACA-3137 FLAG 1, CTO 3 Dec): academorix.online is staging-aws's platform domain
 * (console., auth., `<slug>.` workspace hosts), and its academy websites live under
 * `sites.academorix.online`, which stays a site apex. The interim hosts of 2026-11-11 under `academorix.com` (`<slug>.sites.academorix.com`,
 * `<slug>.sites-staging.academorix.com`) are `formerApexes` too: they still find the academy and
 * answer a permanent redirect to the primary host. The labels `sites` and `sites-staging` and
 * every `-staging` label stay reserved workspace slugs, and `apps/sites/sites` still drops Cookie /
 * Authorization at its edge (those hosts sit inside production's `Domain=academorix.com`).
 *
 * Moving again: set `apex` to the new one and add the old one to `formerApexes`; old hosts then
 * redirect permanently and `primaryHost` names the new host.
 */
const SITES = {
  local: {
    apex: "sites.academorix.test",
    formerApexes: [],
    domainTarget: "sites.academorix.test",
    purgeOrigin: "http://localhost:3010",
    localApex: "localhost",
  },
  // purgeOrigin: the Worker's address on a host we own — its workers.dev URL, or
  // `https://<domainTarget>` once the fallback origin exists. "" = a publish shows within 60 s.
  // domainTarget "": website custom domains stay off (tenancy refuses them) until the zone
  // routes an academy's own domain to the sites Worker; today it would reach the console.
  // ACA-2171 (CTO 27 Nov): the staging primary host is `<slug>-sites-staging.academorix.com` (one
  // label under academorix.com, Universal SSL; the staging edge owns `*-sites-staging.academorix.com/*`
  // and hands it to the staging sites Worker). The never-certified two-level
  // `<slug>.sites-staging.academorix.com` still finds its academy and answers a permanent redirect
  // to the primary host until it retires; it stays a site apex (ALL_SITE_APEXES), so no host under
  // it is ever a trusted origin. ACA-3137 FLAG 1 (CTO 3 Dec): the 25 Nov `<slug>.academorix.online`
  // previews are NOT a former apex any more. academorix.online is staging-aws's own platform domain
  // (console., auth., `<slug>.` workspace hosts, trusted by its `https://*.academorix.online`);
  // as a site apex it made every one of those hosts a site host, so staging-aws sign-in refused its
  // own console. Its academy websites stay refused under `sites.academorix.online` (stagingAws).
  staging: {
    apex: "-sites-staging.academorix.com",
    formerApexes: ["sites-staging.academorix.com"],
    domainTarget: "",
    purgeOrigin: "",
    localApex: "",
  },
  // staging-aws mirrors production on its own domain: `<slug>.sites.academorix.online` (apps/sites/sites
  // env.staging-aws route; a second-level wildcard needs its own certificate, review-loop.md §4.1).
  stagingAws: {
    apex: `sites.${STAGING_AWS_APEX}`,
    formerApexes: [],
    domainTarget: "",
    purgeOrigin: "",
    localApex: "",
  },
  // 25 Nov launch: production sites moved to the separate domain `<slug>.academorix.site` (ADR-0021
  // §4 "moving to the separate domain"); `<slug>.sites.academorix.com` redirects permanently.
  production: {
    apex: "academorix.site",
    formerApexes: ["sites.academorix.com"],
    domainTarget: "",
    purgeOrigin: "",
    localApex: "",
  },
  // workers.dev can't carry `<slug>.` hosts: no slug hosts on dev or previews.
  dev: { apex: "", formerApexes: [], domainTarget: "", purgeOrigin: "", localApex: "" },
  preview: { apex: "", formerApexes: [], domainTarget: "", purgeOrigin: "", localApex: "" },
} as const;

/**
 * Every apex academy websites live or lived under, in every environment. A host equal to or
 * under one of them is public, academy-written content: never a trusted origin of sign-in or
 * of the API (`isSiteHost`, ADR-0021 §4), whichever environment it belongs to.
 */
export const ALL_SITE_APEXES: readonly string[] = [
  ...new Set(
    Object.values(SITES).flatMap((s) => [s.apex, ...(s.formerApexes as readonly string[])]),
  ),
].filter(Boolean);

/**
 * #15: the short-link origin per environment (owner: DNS + Cloudflare rewrite, and a no-Worker
 * route so the console's catch-all never takes it). Any base domain works; staging stays on the
 * API host until its own domain exists.
 */
const SHORT_LINK_ORIGIN = { staging: "", production: "https://go.academorix.com" } as const;

/** Landing ad accounts (owner fills them; the same ids as the landing's NEXT_PUBLIC_ values). */
const AD_CONVERSIONS_OFF = {
  metaPixelId: "",
  ga4MeasurementId: "",
  googleAdsCustomerId: "",
  googleAdsConversionActionId: "",
  googleAdsLoginCustomerId: "",
  googleAdsOAuthClientId: "",
} as const;
const AD_CONVERSIONS = {
  staging: AD_CONVERSIONS_OFF,
  production: AD_CONVERSIONS_OFF,
} as const;

/**
 * Stripe test-mode routing for sandbox academies (row 20.28). OFF in staging and production
 * until the owner has set the three test-mode secrets and turns it on here.
 */
const STRIPE_SANDBOX_ROUTING = { staging: false, production: false } as const;

/**
 * KYB registry / document party sources (row 17.4). OFF in staging and production: the shape of
 * the provider's people list is assumed (`providers/didit.ts`) and must be checked against a real
 * KYB result before the owner turns it on here.
 */
const KYB_PARTY_SOURCES = { staging: false, production: false } as const;

/**
 * Oversight's approvals engine (ACA-1539, HIGH, flag key `oversightApprovals`): on in staging, OFF in
 * production. The routes and the governing stay dark there until the owner says go.
 */
const OVERSIGHT_APPROVALS = { staging: true, production: false } as const;

interface Origins {
  consoleUrl: string;
  authUrl: string;
  opsUrl: string;
  siteUrl: string;
  sessionCookieDomain: string;
  /** The WebAuthn relying-party id: the registrable domain the console runs on. */
  rpId: string;
  trustedOrigins: readonly string[];
  untrustedHosts: readonly string[];
  secureCookies: boolean;
  cookiePrefix: string;
}

/*
 * ACA-2766: each environment's trusted origins, complete. Before, one static list in
 * `@academorix/identity` trusted production's AND staging's hosts in every environment (and the
 * dev and preview Workers added theirs on top of it), so a staging page was a trusted origin of
 * production. Now an environment names only its own hosts.
 */

/**
 * Production (ADR 0014): the academy hosts (`https://*.<apex>` names one workspace-slug label
 * only: sign-in-hosts.ts, lead F45), the product hosts named exactly, the workspace console hosts
 * `<slug>.console.` and the former `*.academorix.app` while old links still point there. Never a
 * staging host: `staging.console.` and `staging.ops.` are two labels deep, so the academy rule
 * refuses them, and `staging.` itself is a reserved slug.
 */
export const PRODUCTION_TRUSTED_ORIGINS: readonly string[] = [
  "https://*.academorix.com",
  "https://app.academorix.com",
  "https://auth.academorix.com",
  "https://console.academorix.com",
  "https://*.console.academorix.com",
  "https://*.academorix.app",
  // The ops console (ADR-0015): its Worker forwards the browser's Origin on sign-in.
  "https://ops.academorix.com",
];

/**
 * The Encore Cloud `staging` environment: its console and its ops console, exactly. Staging has
 * no academy hosts (workers/platform/edge/src/functions/table.function.ts: no slug hosts, no custom domains), so no wildcard.
 */
export const STAGING_TRUSTED_ORIGINS: readonly string[] = [
  "https://staging.console.academorix.com",
  "https://staging.ops.academorix.com",
];

/**
 * Better Auth's default cookie prefix: production's cookie names (`__Secure-better-auth.…`), kept so
 * no production session is lost; also every environment production's cookie never reaches.
 */
export const DEFAULT_COOKIE_PREFIX = "better-auth";

/**
 * The Encore Cloud `staging` environment's cookie prefix (ACA-2766): its hosts are under
 * academorix.com, where the browser also sends production's `Domain=academorix.com` cookies, so no
 * staging cookie may carry a production cookie's name.
 */
export const STAGING_COOKIE_PREFIX = "academorix-staging";

const DEV_CONSOLE = workerOrigin("academorix-console-dev");
const DEV_OPS = workerOrigin("academorix-operator-dev");

/** Each host set's web origins (a preview's are made from its pull request number). */
function originsFor(hosts: HostSet, encoreEnvName: string, apiBaseUrl: string): Origins {
  switch (hosts) {
    case "local":
      return {
        consoleUrl: "http://localhost:3200",
        authUrl: "http://localhost:3200",
        opsUrl: "http://localhost:3300",
        siteUrl: "http://localhost:3000",
        sessionCookieDomain: "",
        rpId: "localhost",
        trustedOrigins: [],
        untrustedHosts: [],
        // Plain http://localhost: a `Secure` cookie would not be kept there.
        secureCookies: false,
        cookiePrefix: DEFAULT_COOKIE_PREFIX,
      };
    // ADR 0014 §3: staging keeps today's hosts (host-only cookie: it shares the registrable
    // domain with production, so its cookie must never widen). ACA-2766: it trusts only its own
    // two hosts, and its cookies are `Secure` and `__Secure-` named, under its own prefix. Its passkey
    // rp id is still production's (`academorix.com`, the only suffix staging.console. and
    // staging.ops. share) until the owner picks staging's own suffix (ACA-2790 step 3).
    case "staging":
      return {
        consoleUrl: "https://staging.console.academorix.com",
        authUrl: "https://staging.console.academorix.com",
        opsUrl: "https://staging.ops.academorix.com",
        siteUrl: "https://staging.academorix.com",
        sessionCookieDomain: "",
        rpId: "academorix.com",
        trustedOrigins: STAGING_TRUSTED_ORIGINS,
        untrustedHosts: OTHER_ENV_DENIED_HOSTS,
        secureCookies: true,
        // Its own cookie names: production's domain-wide cookies reach staging's hosts too.
        cookiePrefix: STAGING_COOKIE_PREFIX,
      };
    // The production host map on its own registrable domain (owner direction 2026-11-13): the
    // session cookie is `Domain=academorix.online`, shared by `auth.`, `console.` and `<slug>.`, and
    // never reaches academorix.com (another site). Academy websites under `sites.` stay refused
    // (isTrustedCallbackURL / site-origin-guard). ACA-3137 FLAG 3 (CTO 3 Dec): `console.` is the
    // console here too, as in production; the retired `app.` only 301s to it (the console Worker's
    // hosts.ts) and stays a named trusted origin, like production's `app.`, for links already out.
    case "stagingAws":
      return {
        consoleUrl: `https://console.${STAGING_AWS_APEX}`,
        authUrl: `https://auth.${STAGING_AWS_APEX}`,
        opsUrl: `https://ops.${STAGING_AWS_APEX}`,
        siteUrl: `https://${STAGING_AWS_APEX}`,
        sessionCookieDomain: STAGING_AWS_APEX,
        rpId: STAGING_AWS_APEX,
        trustedOrigins: [
          `https://*.${STAGING_AWS_APEX}`,
          `https://app.${STAGING_AWS_APEX}`,
          ...STAGING_AWS_DEMO_ORIGINS,
        ],
        untrustedHosts: STAGING_AWS_DENIED_HOSTS,
        secureCookies: true,
        // Another site (academorix.online): production's cookies never arrive here.
        cookiePrefix: DEFAULT_COOKIE_PREFIX,
      };
    // ADR 0014 §1, owner 25 Nov: `console.` is the console; the retired `app.` only 301s to it
    // (apps/academorix/console/src/worker/hosts.ts). Every sign-in screen lives on `auth.`.
    case "production":
      return {
        consoleUrl: "https://console.academorix.com",
        authUrl: "https://auth.academorix.com",
        opsUrl: "https://ops.academorix.com",
        siteUrl: "https://academorix.com",
        sessionCookieDomain: "academorix.com",
        rpId: "academorix.com",
        trustedOrigins: PRODUCTION_TRUSTED_ORIGINS,
        untrustedHosts: OTHER_ENV_DENIED_HOSTS,
        secureCookies: true,
        cookiePrefix: DEFAULT_COOKIE_PREFIX,
      };
    // workers.dev is a public suffix: host-only cookies, the console's own host as the passkey
    // RP id, and exact origins only.
    case "dev":
      return {
        consoleUrl: DEV_CONSOLE,
        authUrl: DEV_CONSOLE,
        opsUrl: DEV_OPS,
        siteUrl: workerOrigin("academorix-web-dev"),
        sessionCookieDomain: "",
        rpId: new URL(DEV_CONSOLE).hostname,
        trustedOrigins: [DEV_CONSOLE, DEV_OPS],
        untrustedHosts: [],
        secureCookies: true,
        cookiePrefix: DEFAULT_COOKIE_PREFIX,
      };
    case "preview": {
      const n = previewNumber(encoreEnvName, apiBaseUrl);
      const alias = n === null ? "" : `pr-${n}`;
      const app = n === null ? DEV_CONSOLE : workerOrigin("academorix-console-preview", alias);
      return {
        consoleUrl: app,
        authUrl: app,
        opsUrl: "",
        siteUrl:
          n === null
            ? workerOrigin("academorix-web-dev")
            : workerOrigin("academorix-web-preview", alias),
        sessionCookieDomain: "",
        rpId: new URL(app).hostname,
        trustedOrigins: n === null ? [] : [app],
        untrustedHosts: [],
        secureCookies: true,
        cookiePrefix: DEFAULT_COOKIE_PREFIX,
      };
    }
  }
}

export interface EnvironmentLike {
  readonly name: string;
  readonly type: string;
  readonly cloud: string;
}

/** Environment names that are production whatever their Encore type says (fail safe). */
const PRODUCTION_NAMES = new Set(["prod", "production-aws", "production"]);

/**
 * Which configuration an Encore environment gets. Production is recognised by type and by name,
 * so an environment named `production-aws` never reads the staging column even if its type were not
 * `production`.
 */
export function selectEnvName(env: EnvironmentLike): EnvName {
  if (env.type === "test") return "test";
  if (PRODUCTION_NAMES.has(env.name)) return "production";
  if (env.cloud === "local") return "local";
  if (env.type === "production") return "production";
  return "staging";
}

/** `AA:BB:…` (a cert's SHA-256 fingerprint) → the WebAuthn origin Android reports for the app. */
export function androidApkKeyHashOrigin(fingerprint: string): string {
  return `android:apk-key-hash:${Buffer.from(fingerprint.replace(/:/g, ""), "hex").toString("base64url")}`;
}

/**
 * The configuration for an environment name and API origin (pure; `envConfig()` calls it).
 * `encoreEnvName` is the Encore environment's own name (`staging-aws`, …); it only matters for
 * the host set (`hostSetFor`). `ownOrigin`: the environment serves its API on its own origin whatever
 * its configuration — a preview (one per pull request, row 14.25) mints links, OAuth callbacks and
 * the URL a provider signs (Twilio) on its own `pr<N>-….encr.app` host, never staging's, and
 * its links open its own `pr-<N>` console alias. The dev environment (DEV_ENCORE_ENV) serves on
 * its own origin too; `staging` keeps staging.api.academorix.com. `production-aws` takes over `api.academorix.com` at the cutover.
 */
export function configFor(
  name: EnvName,
  apiBaseUrl: string,
  encoreEnvName = "",
  ownOrigin = false,
  activeRegion: string | null = activeRegionFor(encoreEnvName),
): EnvConfig {
  const hosts = hostSetFor(name, encoreEnvName, ownOrigin);
  const api = (PUBLIC_API_ORIGIN[hosts] || apiBaseUrl).replace(/\/+$/, "");
  const origins = originsFor(hosts, encoreEnvName, apiBaseUrl);
  const sandbox = name === "local" || name === "test";
  const emailKey = emailEnvKey(name, encoreEnvName);
  const footbarClientId = sandbox
    ? FOOTBAR_LOCAL_CLIENT_ID
    : name === "staging"
      ? FOOTBAR_STAGING_CLIENT_ID
      : FOOTBAR_PRODUCTION_CLIENT_ID;
  return {
    name,
    activeRegion,
    apiBaseUrl: api,
    consoleUrl: origins.consoleUrl,
    authUrl: origins.authUrl,
    opsUrl: origins.opsUrl,
    trustedOrigins: origins.trustedOrigins,
    untrustedHosts: origins.untrustedHosts,
    secureCookies: origins.secureCookies,
    cookiePrefix: origins.cookiePrefix,
    sessionCookieDomain: origins.sessionCookieDomain,
    siteUrl: origins.siteUrl,
    passkeyRpId: origins.rpId,
    passkeyNativeOrigins: [
      `https://${origins.rpId}`,
      ...(ANDROID_SIGNING_CERT_SHA256
        ? [androidApkKeyHashOrigin(ANDROID_SIGNING_CERT_SHA256)]
        : []),
    ],
    footbar: {
      clientId: footbarClientId,
      redirectUri: `${api}/integrations/footbar/callback`,
      // Staging and production run on Footbar's free Discovery plan (100 players, no EPTS).
      tier: sandbox ? "starter" : "discovery",
      baseUrl: undefined,
      sandbox,
    },
    signIn: {
      google: sandbox
        ? ""
        : GOOGLE_SIGN_IN_CLIENT_ID[name === "production" ? "production" : "staging"],
      microsoft: MICROSOFT_SIGN_IN_CLIENT_ID,
      apple: APPLE_SIGN_IN_CLIENT_ID,
    },
    calendar: {
      google: sandbox
        ? "academorix-local-google"
        : GOOGLE_CALENDAR_CLIENT_ID[name === "production" ? "production" : "staging"],
      microsoft: sandbox ? "academorix-local-microsoft" : MICROSOFT_CALENDAR_CLIENT_ID,
    },
    metaAds: {
      appId: sandbox
        ? META_ADS_LOCAL_APP_ID
        : META_ADS_APP_ID[name === "production" ? "production" : "staging"],
    },
    personRegistryEnabled: PERSON_REGISTRY_ENABLED,
    // Open in every environment, by the owner's decision of 23 Nov (ACA-2170).
    signupOpen: sandbox,
    stripePublishableKey: sandbox
      ? ""
      : STRIPE_PUBLISHABLE_KEY[name === "production" ? "production" : "staging"],
    whatsapp: {
      phoneNumberId: sandbox
        ? ""
        : WHATSAPP_PHONE_NUMBER_ID[name === "production" ? "production" : "staging"],
      assistantPhoneNumberId: sandbox
        ? ""
        : WHATSAPP_ASSISTANT_PHONE_NUMBER_ID[name === "production" ? "production" : "staging"],
      assistantNumber: sandbox
        ? ""
        : WHATSAPP_ASSISTANT_NUMBER[name === "production" ? "production" : "staging"],
      businessAccountId: sandbox
        ? ""
        : WHATSAPP_BUSINESS_ACCOUNT_ID[name === "production" ? "production" : "staging"],
      templateName: WHATSAPP_TEMPLATE.name,
      templateLanguages: WHATSAPP_TEMPLATE.languages,
      templateSync: WHATSAPP_TEMPLATE_SYNC,
    },
    telegram: {
      assistantBotUsername: sandbox
        ? ""
        : TELEGRAM_ASSISTANT_BOT_USERNAME[name === "production" ? "production" : "staging"],
    },
    customDomainTarget: CUSTOM_DOMAIN_TARGET[hosts],
    cloudflareZoneId: CLOUDFLARE_ZONE_ID[hosts],
    sites: SITES[hosts],
    shortLinkOrigin: sandbox
      ? ""
      : SHORT_LINK_ORIGIN[name === "production" ? "production" : "staging"],
    stripeSandboxRouting:
      sandbox || STRIPE_SANDBOX_ROUTING[name === "production" ? "production" : "staging"],
    kybPartySources: sandbox || KYB_PARTY_SOURCES[name === "production" ? "production" : "staging"],
    oversightApprovals:
      sandbox || OVERSIGHT_APPROVALS[name === "production" ? "production" : "staging"],
    email: {
      provider: sandbox ? "resend" : EMAIL_PROVIDER[emailKey],
      from: {
        account: `${EMAIL_FROM_LOCAL}@${EMAIL_ACCOUNT_DOMAIN}`,
        // Local and test keep the root: nothing reaches a provider there.
        academy: `${EMAIL_FROM_LOCAL}@${sandbox ? EMAIL_ACCOUNT_DOMAIN : EMAIL_ACADEMY_DOMAIN[emailKey]}`,
      },
      ses: {
        region: activeRegion ?? "",
        configurationSet: sandbox ? "" : EMAIL_SES_CONFIGURATION_SET[emailKey],
        accountId: sandbox ? "" : EMAIL_SES_ACCOUNT_ID[emailKey],
        topic: sandbox ? "" : EMAIL_SES_TOPIC[emailKey],
      },
      assistantInbound: sandbox
        ? { address: "", bucket: "", prefix: "" }
        : { ...EMAIL_ASSISTANT_INBOUND[emailKey] },
    },
    // Never from a developer machine or a test run.
    adConversions: sandbox
      ? AD_CONVERSIONS_OFF
      : AD_CONVERSIONS[name === "production" ? "production" : "staging"],
  };
}

/** `<short-link origin>/<path>`: the one public address for a short code (#15). */
export function shortLinkUrl(c: Pick<EnvConfig, "shortLinkOrigin" | "apiBaseUrl">, path: string) {
  return `${c.shortLinkOrigin || `${c.apiBaseUrl}/go`}/${path}`;
}

/**
 * ADR 0046 (regional cells, Phase 0): the data region an Encore environment serves, from the
 * region registry in `@academorix/domain` (`DATA_REGION_REGISTRY`). Every UAE environment
 * (`staging-aws`, `production-aws`, and Encore Cloud's `staging` demo and `prod` legacy ones) is the
 * UAE; local runs, `encore test` and previews resolve to the default region, so with one region
 * every value is today's. `registry` is for tests (a two-region registry).
 */
export function regionFor(
  encoreEnvName: string,
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
  selfhostRegion?: string | null,
): DataRegion {
  return regionForEncoreEnv(encoreEnvName, registry, selfhostRegion);
}

/**
 * The region this cell serves. A cell only ever holds its own region's academies and accounts:
 * `provisionTenant` refuses any other region, and sign-up accepts only this one.
 *
 * A self-hosted cell whose host runs in an interim place (ACA-3137: `ACADEMORIX_SELFHOST_REGION`
 * eu-south-1 or eu-west-3, ./selfhost-region.ts) reports the same region id with the interim cloud
 * region, hosting place and processor policy (`regionForEncoreEnv`): Milan or Paris never reports as
 * me-central-1 or Doha. Everywhere else the host says nothing and the answer is as before.
 */
export function currentRegion(): DataRegion {
  return regionFor(appMeta().environment.name, DATA_REGION_REGISTRY, readSelfhostRegion());
}

/**
 * The active cloud region of a cell running under `encoreEnvName` here (ACA-3982): the region model's
 * one answer (`activeCloudRegion`) from the environment name, the host's `ACADEMORIX_SELFHOST_REGION`
 * and the self-host marker (a marked container is self-hosted whatever its name). Null = unknown on a
 * self-host: the caller refuses (`region_unknown`), it never picks a region.
 */
export function activeRegionFor(encoreEnvName: string): string | null {
  return activeCloudRegion(encoreEnvName, readSelfhostRegion(), {
    selfHosted: isSelfhostMarker(process.env[SELFHOST_MARKER_NAME]),
  });
}

/** This process's active cloud region (`activeRegionFor` the running Encore environment). */
export function currentActiveRegion(): string | null {
  return activeRegionFor(appMeta().environment.name);
}

/**
 * The region registry as this cell reports it (ACA-3137): its own region as `currentRegion()` answers
 * it (an interim EU cell names Milan or Paris), every other region as registered (`hostedRegistry`).
 * The registry itself everywhere else.
 */
export function currentRegistry(): readonly DataRegion[] {
  return hostedRegistry(currentRegion());
}

/** The running environment's configuration. */
export function envConfig(): EnvConfig {
  const meta = appMeta();
  return configFor(
    selectEnvName(meta.environment),
    meta.apiBaseUrl,
    meta.environment.name,
    isPreview(meta.environment),
  );
}
