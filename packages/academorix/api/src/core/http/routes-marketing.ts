import type { SitePreviewToken, SitePreviewView } from "../comms/marketing";
import type { ThemeDraftView } from "../platform/theming";
import type { HttpRoutes } from "./routes";

/*
 * Marketing (`MarketingApi`, spec 048) over the `marketing` service, plus the SMS provider
 * routes `notifications` serves. Spread into `HTTP_ROUTES` (routes.ts) — its own file so
 * parallel lanes don't edit the same table. The wire casts are made honest by
 * `services/platform/service-kit/contracts-marketing.test.ts`.
 *
 * The SMS provider methods ride the `notifications` switch (already on by default); the rest
 * ride `marketing` (on by default; the console gates the area with the `marketing` module flag).
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
/** Contract inputs use readonly arrays and branded ids; the generated params are plain. */
const w = <T>(v: T) => v as never;

/** A boost transition's body: the version guard and the idempotency key, nothing else. */
const transition = (i: { version: number; idempotencyKey: string }) => ({
  version: i.version,
  idempotencyKey: i.idempotencyKey,
});

export const MARKETING_ROUTES: HttpRoutes = {
  marketingOverview: {
    service: "marketing",
    endpoint: "GET /marketing/overview",
    impl: (c) => () => wire(c.enc.marketing.marketingOverview()),
  },
  campaigns: {
    service: "marketing",
    endpoint: "GET /marketing/campaigns",
    impl: (c) => (q) =>
      wire(c.enc.marketing.campaigns({ state: q?.state, cursor: q?.cursor, limit: q?.limit })),
  },
  campaign: {
    service: "marketing",
    endpoint: "GET /marketing/campaigns/:campaignId",
    impl: (c) => (id) => wire(c.enc.marketing.campaign(id)),
  },
  createCampaign: {
    service: "marketing",
    endpoint: "POST /marketing/campaigns",
    impl: (c) => (i) => wire(c.enc.marketing.createCampaign(w(i))),
  },
  updateCampaign: {
    service: "marketing",
    endpoint: "PATCH /marketing/campaigns/:campaignId",
    impl: (c) => (i) => wire(c.enc.marketing.updateCampaign(i.campaignId, w(i))),
  },
  scheduleCampaign: {
    service: "marketing",
    endpoint: "PUT /marketing/campaigns/:campaignId/schedule",
    impl: (c) => (i) => wire(c.enc.marketing.scheduleCampaign(i.campaignId, w(i))),
  },
  inAppCampaigns: {
    service: "marketing",
    endpoint: "GET /marketing/in-app",
    impl: (c) => () => wire(c.enc.marketing.inAppCampaigns()),
  },
  inAppResults: {
    service: "marketing",
    endpoint: "GET /marketing/campaigns/:campaignId/in-app-results",
    impl: (c) => (id) => wire(c.enc.marketing.inAppResults(id)),
  },
  myInAppMessage: {
    service: "marketing",
    endpoint: "GET /me/marketing/in-app",
    impl: (c) => (format) => wire(c.enc.marketing.myInAppMessage({ format })),
  },
  recordInAppEvent: {
    service: "marketing",
    endpoint: "POST /me/marketing/in-app/:sendId/events",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.recordInAppEvent(i.sendId, {
          kind: i.kind,
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  approveCampaign: {
    service: "marketing",
    endpoint: "PUT /marketing/campaigns/:campaignId/approve",
    impl: (c) => (i) => wire(c.enc.marketing.approveCampaign(i.campaignId, w(i))),
  },
  cancelCampaign: {
    service: "marketing",
    endpoint: "PUT /marketing/campaigns/:campaignId/cancel",
    impl: (c) => (i) => wire(c.enc.marketing.cancelCampaign(i.campaignId, w(i))),
  },
  testSendCampaign: {
    service: "marketing",
    endpoint: "POST /marketing/campaigns/:campaignId/test-send",
    impl: (c) => (i) => wire(c.enc.marketing.testSendCampaign(i.campaignId, w(i))),
  },
  campaignResults: {
    service: "marketing",
    endpoint: "GET /marketing/campaigns/:campaignId/results",
    impl: (c) => (id) => wire(c.enc.marketing.campaignResults(id)),
  },
  contactImports: {
    service: "marketing",
    endpoint: "GET /marketing/imports",
    impl: (c) => () => wire(c.enc.marketing.contactImports()),
  },
  importContacts: {
    service: "marketing",
    endpoint: "POST /marketing/imports",
    impl: (c) => (i) => wire(c.enc.marketing.importContacts(w(i))),
  },
  audiences: {
    service: "marketing",
    endpoint: "GET /marketing/audiences",
    impl: (c) => () => wire(c.enc.marketing.audiences()),
  },
  audienceOptions: {
    service: "marketing",
    endpoint: "GET /marketing/audience-options",
    impl: (c) => () => wire(c.enc.marketing.audienceOptions()),
  },
  createAudience: {
    service: "marketing",
    endpoint: "POST /marketing/audiences",
    impl: (c) => (i) => wire(c.enc.marketing.createAudience(w(i))),
  },
  updateAudience: {
    service: "marketing",
    endpoint: "PATCH /marketing/audiences/:audienceId",
    impl: (c) => (i) => wire(c.enc.marketing.updateAudience(i.audienceId, w(i))),
  },
  previewMarketingAudience: {
    service: "marketing",
    endpoint: "POST /marketing/audiences/preview",
    impl: (c) => (i) => wire(c.enc.marketing.previewMarketingAudience(w(i))),
  },
  automations: {
    service: "marketing",
    endpoint: "GET /marketing/automations",
    impl: (c) => () => wire(c.enc.marketing.automations()),
  },
  createAutomation: {
    service: "marketing",
    endpoint: "POST /marketing/automations",
    impl: (c) => (i) => wire(c.enc.marketing.createAutomation(w(i))),
  },
  updateAutomation: {
    service: "marketing",
    endpoint: "PATCH /marketing/automations/:automationId",
    impl: (c) => (i) => wire(c.enc.marketing.updateAutomation(i.automationId, w(i))),
  },
  setAutomationStatus: {
    service: "marketing",
    endpoint: "PUT /marketing/automations/:automationId/status",
    impl: (c) => (i) => wire(c.enc.marketing.setAutomationStatus(i.automationId, w(i))),
  },
  marketingTemplates: {
    service: "marketing",
    endpoint: "GET /marketing/templates",
    impl: (c) => () => wire(c.enc.marketing.marketingTemplates()),
  },
  createMarketingTemplate: {
    service: "marketing",
    endpoint: "POST /marketing/templates",
    impl: (c) => (i) => wire(c.enc.marketing.createMarketingTemplate(w(i))),
  },
  updateMarketingTemplate: {
    service: "marketing",
    endpoint: "PATCH /marketing/templates/:templateId",
    impl: (c) => (i) => wire(c.enc.marketing.updateMarketingTemplate(i.templateId, w(i))),
  },
  marketingReport: {
    service: "marketing",
    endpoint: "GET /marketing/reports",
    impl: (c) => (q) => wire(c.enc.marketing.marketingReport({ from: q?.from, to: q?.to })),
  },
  marketingReportCsv: {
    service: "marketing",
    endpoint: "GET /marketing/reports/export",
    impl: (c) => (q) => wire(c.enc.marketing.marketingReportCsv({ from: q?.from, to: q?.to })),
  },
  referrals: {
    service: "marketing",
    endpoint: "GET /marketing/referrals",
    impl: (c) => (q) =>
      wire(
        c.enc.marketing.referrals({
          status: q?.status,
          cursor: q?.cursor,
          limit: q?.limit === undefined ? undefined : String(q.limit),
        }),
      ),
  },
  applyReferralReward: {
    service: "marketing",
    endpoint: "PUT /marketing/referrals/:referralId/reward",
    impl: (c) => (i) => wire(c.enc.marketing.applyReferralReward(i.referralId, w(i))),
  },
  shortLinks: {
    service: "marketing",
    endpoint: "GET /marketing/short-links",
    impl: (c) => () => wire(c.enc.marketing.shortLinks()),
  },
  createShortLink: {
    service: "marketing",
    endpoint: "POST /marketing/short-links",
    impl: (c) => (i) => wire(c.enc.marketing.createShortLink(w(i))),
  },
  revokeShortLink: {
    service: "marketing",
    endpoint: "PUT /marketing/short-links/:linkId/revoke",
    impl: (c) => (i) =>
      wire(c.enc.marketing.revokeShortLink(i.linkId, { idempotencyKey: i.idempotencyKey })),
  },
  shortLinkScans: {
    service: "marketing",
    endpoint: "GET /marketing/short-links/:linkId/scans",
    impl: (c) => (linkId, days) => wire(c.enc.marketing.shortLinkScans(linkId, { days })),
  },
  myReferral: {
    service: "marketing",
    endpoint: "GET /me/referral",
    impl: (c) => () => wire(c.enc.marketing.myReferral()),
  },
  marketingSettings: {
    service: "marketing",
    endpoint: "GET /marketing/settings",
    impl: (c) => () => wire(c.enc.marketing.marketingSettings()),
  },
  updateMarketingSettings: {
    service: "marketing",
    endpoint: "PATCH /marketing/settings",
    impl: (c) => (i) => wire(c.enc.marketing.updateMarketingSettings(w(i))),
  },
  siteEditor: {
    service: "marketing",
    endpoint: "GET /marketing/site",
    impl: (c) => () => wire(c.enc.marketing.siteEditor()),
  },
  saveSite: {
    service: "marketing",
    endpoint: "PUT /marketing/site",
    impl: (c) => (i) => wire(c.enc.marketing.saveSite(w(i))),
  },
  publishSite: {
    service: "marketing",
    endpoint: "PUT /marketing/site/publish",
    impl: (c) => (i) =>
      wire(c.enc.marketing.publishSite({ idempotencyKey: i.idempotencyKey, version: i.version })),
  },
  attachSiteShareImage: {
    service: "marketing",
    endpoint: "POST /marketing/site/share-image",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.attachSiteShareImage({
          idempotencyKey: i.idempotencyKey,
          fileId: i.fileId,
        }),
      ),
  },
  siteEditorV2: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2",
    impl: (c) => () => wire(c.enc.marketing.siteEditorV2()),
  },
  saveSiteV2: {
    service: "marketing",
    endpoint: "PUT /marketing/site/v2",
    impl: (c) => (i) => wire(c.enc.marketing.saveSiteV2(w(i))),
  },
  publishSiteV2: {
    service: "marketing",
    endpoint: "PUT /marketing/site/v2/publish",
    impl: (c) => (i) =>
      wire(c.enc.marketing.publishSiteV2({ idempotencyKey: i.idempotencyKey, version: i.version })),
  },
  revertSiteV2: {
    service: "marketing",
    endpoint: "PUT /marketing/site/v2/revert",
    impl: (c) => (i) => wire(c.enc.marketing.revertSite({ idempotencyKey: i.idempotencyKey })),
  },
  siteVersions: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/versions",
    impl: (c) => () => wire(c.enc.marketing.siteVersions()),
  },
  siteVersion: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/versions/:id",
    impl: (c) => (id) => wire(c.enc.marketing.siteVersion(id)),
  },
  restoreSiteVersion: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/versions/:id/restore",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.restoreSiteVersion(i.id, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
        }),
      ),
  },
  unpublishSite: {
    service: "marketing",
    endpoint: "PUT /marketing/site/unpublish",
    impl: (c) => (i) => wire(c.enc.marketing.unpublishSite({ idempotencyKey: i.idempotencyKey })),
  },
  mintSitePreview: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/preview",
    // To renew, the current token goes in `X-Preview-Token`: the same grant is extended. The
    // browser sets `Origin` itself.
    impl: (c) => (renewToken) =>
      wire<SitePreviewToken>(c.enc.marketing.mintSitePreview({ current: renewToken ?? undefined })),
  },
  mintSitePreviewView: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/preview/view",
    impl: (c) => (token) => wire<SitePreviewView>(c.enc.marketing.mintPreviewView({ token })),
  },
  endSitePreview: {
    service: "marketing",
    endpoint: "DELETE /marketing/site/v2/preview",
    impl: (c) => () => c.enc.marketing.endSitePreview(),
  },
  siteReferences: {
    service: "marketing",
    endpoint: "GET /marketing/site/references",
    impl: (c) => (kind) => c.enc.marketing.siteReferences({ kind }),
  },
  // The Website editor's staged brand (tenancy, sites-builder §7.2).
  themeDraft: {
    service: "tenancy",
    endpoint: "GET /tenancy/theme/draft",
    impl: (c) => () => wire<ThemeDraftView>(c.enc.tenancy.themeDraft()),
  },
  stageThemeDraft: {
    service: "tenancy",
    endpoint: "PATCH /tenancy/theme/draft",
    impl: (c) => (i) =>
      wire<ThemeDraftView>(
        c.enc.tenancy.stageThemeDraft({
          idempotencyKey: i.idempotencyKey,
          theme: w({ ...i.theme, logo: { ...i.theme.logo } }),
          baseVersion: i.baseVersion,
        }),
      ),
  },
  discardThemeDraft: {
    service: "tenancy",
    endpoint: "DELETE /tenancy/theme/draft",
    impl: (c) => (i) =>
      wire<ThemeDraftView>(c.enc.tenancy.discardThemeDraft({ idempotencyKey: i.idempotencyKey })),
  },
  marketingConsentLedger: {
    service: "marketing",
    endpoint: "GET /marketing/consent",
    impl: (c) => (q) =>
      wire(
        c.enc.marketing.marketingConsentLedger({
          channel: q?.channel,
          value: q?.value,
          source: q?.source,
          search: q?.search,
          cursor: q?.cursor,
          limit: q?.limit,
        }),
      ),
  },
  personMarketingConsent: {
    service: "marketing",
    endpoint: "GET /marketing/consent/:userId",
    impl: (c) => (userId) => wire(c.enc.marketing.personMarketingConsent(userId)),
  },
  recordMarketingConsent: {
    service: "marketing",
    endpoint: "POST /marketing/consent",
    impl: (c) => (i) => wire(c.enc.marketing.recordMarketingConsent(w(i))),
  },
  myMarketingConsent: {
    service: "marketing",
    endpoint: "GET /me/marketing-consent",
    impl: (c) => () => wire(c.enc.marketing.myMarketingConsent()),
  },
  setMyMarketingConsent: {
    service: "marketing",
    endpoint: "PUT /me/marketing-consent",
    impl: (c) => (i) => wire(c.enc.marketing.setMyMarketingConsent(w(i))),
  },
  smsProvider: {
    service: "notifications",
    endpoint: "GET /notifications/admin/providers/sms",
    impl: (c) => () => wire(c.enc.notifications.smsProviderConfig()),
  },
  updateSmsProvider: {
    service: "notifications",
    endpoint: "PUT /notifications/admin/providers/sms",
    impl: (c) => (i) => wire(c.enc.notifications.updateSmsProviderConfig(w(i))),
  },
  setSmsCredentials: {
    service: "notifications",
    endpoint: "PUT /notifications/admin/providers/sms/credentials",
    impl: (c) => (i) => wire(c.enc.notifications.setSmsProviderCredentials(w(i))),
  },
  verifySmsProvider: {
    service: "notifications",
    endpoint: "POST /notifications/admin/providers/sms/verify",
    impl: (c) => (i) => wire(c.enc.notifications.verifySmsProviderConfig(w(i))),
  },
  // The Meta ad-account connector and Boost (ACA-1521). Off in production (`marketing.metaAds`,
  // `marketing.boost`); the server answers `available: false` and refuses writes while they are off.
  metaAdsConnection: {
    service: "marketing",
    endpoint: "GET /marketing/meta-ads",
    impl: (c) => () => wire(c.enc.marketing.metaAdsConnection()),
  },
  connectMetaAds: {
    service: "marketing",
    endpoint: "POST /marketing/meta-ads/connect",
    impl: (c) => (i) => wire(c.enc.marketing.connectMetaAds({ idempotencyKey: i.idempotencyKey })),
  },
  chooseMetaAdAccount: {
    service: "marketing",
    endpoint: "POST /marketing/meta-ads/account",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.chooseMetaAdAccount({
          accountChoice: i.accountChoice,
          pageChoice: i.pageChoice,
          version: i.version,
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  disconnectMetaAds: {
    service: "marketing",
    endpoint: "POST /marketing/meta-ads/disconnect",
    impl: (c) => (i) =>
      wire(c.enc.marketing.disconnectMetaAds({ idempotencyKey: i.idempotencyKey })),
  },
  boosts: {
    service: "marketing",
    endpoint: "GET /marketing/boosts",
    impl: (c) => (q) => wire(c.enc.marketing.boosts({ limit: q?.limit })),
  },
  boost: {
    service: "marketing",
    endpoint: "GET /marketing/boosts/:boostId",
    impl: (c) => (id) => wire(c.enc.marketing.boost(id)),
  },
  boostPictures: {
    service: "marketing",
    endpoint: "GET /marketing/boost-pictures",
    impl: (c) => () => wire(c.enc.marketing.boostPictures()),
  },
  createBoost: {
    service: "marketing",
    endpoint: "POST /marketing/boosts",
    impl: (c) => (i) => wire(c.enc.marketing.createBoost(w(i))),
  },
  updateBoost: {
    service: "marketing",
    endpoint: "PATCH /marketing/boosts/:boostId",
    impl: (c) => (i) => wire(c.enc.marketing.updateBoost(i.boostId, w(i))),
  },
  submitBoost: {
    service: "marketing",
    endpoint: "PUT /marketing/boosts/:boostId/submit",
    impl: (c) => (i) => wire(c.enc.marketing.submitBoost(i.boostId, transition(i))),
  },
  returnBoost: {
    service: "marketing",
    endpoint: "PUT /marketing/boosts/:boostId/return",
    impl: (c) => (i) => wire(c.enc.marketing.returnBoost(i.boostId, transition(i))),
  },
  cancelBoost: {
    service: "marketing",
    endpoint: "PUT /marketing/boosts/:boostId/cancel",
    impl: (c) => (i) => wire(c.enc.marketing.cancelBoost(i.boostId, transition(i))),
  },
  approveBoost: {
    service: "marketing",
    endpoint: "PUT /marketing/boosts/:boostId/approve",
    impl: (c) => (i) => wire(c.enc.marketing.approveBoost(i.boostId, transition(i))),
  },
  pauseBoost: {
    service: "marketing",
    endpoint: "PUT /marketing/boosts/:boostId/pause",
    impl: (c) => (i) => wire(c.enc.marketing.pauseBoost(i.boostId, transition(i))),
  },
  resumeBoost: {
    service: "marketing",
    endpoint: "PUT /marketing/boosts/:boostId/resume",
    impl: (c) => (i) => wire(c.enc.marketing.resumeBoost(i.boostId, transition(i))),
  },
  endBoost: {
    service: "marketing",
    endpoint: "PUT /marketing/boosts/:boostId/end",
    impl: (c) => (i) => wire(c.enc.marketing.endBoost(i.boostId, transition(i))),
  },
};
