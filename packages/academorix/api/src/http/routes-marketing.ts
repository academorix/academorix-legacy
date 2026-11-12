import type { SitePreviewToken, SitePreviewView } from "../marketing";
import type { ThemeDraftView } from "../theming";
import type { HttpRoutes, RouteContext } from "./routes";

/*
 * Marketing (`MarketingApi`, spec 048) over the `marketing` service, plus the SMS provider
 * routes `notifications` serves. Spread into `HTTP_ROUTES` (routes.ts) — its own file so
 * parallel lanes don't edit the same table. The wire casts are made honest by
 * `services/lib/contracts-marketing.test.ts`.
 *
 * The SMS provider methods ride the `notifications` switch (already on by default); the rest
 * ride `marketing` (on by default; the console gates the area with the `marketing` module flag).
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
/** Contract inputs use readonly arrays and branded ids; the generated params are plain. */
const w = <T>(v: T) => v as never;

/**
 * The Website editor's preview endpoints (sites-builder §10) are newer than the generated
 * client: they are called by path through the same base client (same fetcher, auth, tenant
 * hint and error mapping) until it is regenerated; then these become
 * `c.enc.marketing.<function>()` like the rest.
 */
interface PathCaller {
  callTypedAPI(
    method: string,
    path: string,
    body?: string,
    params?: { headers?: Record<string, string>; query?: Record<string, string> },
  ): Promise<Response>;
}
const byPath = (c: RouteContext): PathCaller =>
  (c.enc.marketing as unknown as { baseClient: PathCaller }).baseClient;
/** A by-path call's JSON answer (errors are mapped by the base client before this). */
const json = async <T>(r: Promise<Response>): Promise<T> => (await (await r).json()) as T;
const key = (idempotencyKey: string) => ({ headers: { "idempotency-key": idempotencyKey } });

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
  unpublishSite: {
    service: "marketing",
    endpoint: "PUT /marketing/site/unpublish",
    impl: (c) => (i) => wire(c.enc.marketing.unpublishSite({ idempotencyKey: i.idempotencyKey })),
  },
  mintSitePreview: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/preview",
    // To renew, the current token goes in `X-Preview-Token`: the same grant is extended.
    impl: (c) => async (renewToken) =>
      json<SitePreviewToken>(
        byPath(c).callTypedAPI(
          "POST",
          "/marketing/site/v2/preview",
          "{}",
          renewToken ? { headers: { "x-preview-token": renewToken } } : undefined,
        ),
      ),
  },
  mintSitePreviewView: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/preview/view",
    impl: (c) => (token) =>
      json<SitePreviewView>(
        byPath(c).callTypedAPI("POST", "/marketing/site/v2/preview/view", "{}", {
          headers: { "x-preview-token": token },
        }),
      ),
  },
  endSitePreview: {
    service: "marketing",
    endpoint: "DELETE /marketing/site/v2/preview",
    impl: (c) => async () => {
      await byPath(c).callTypedAPI("DELETE", "/marketing/site/v2/preview");
    },
  },
  siteReferences: {
    service: "marketing",
    endpoint: "GET /marketing/site/references",
    impl: (c) => (kind) =>
      json<{ ids: string[] }>(
        byPath(c).callTypedAPI("GET", "/marketing/site/references", undefined, {
          query: { kind },
        }),
      ),
  },
  // The Website editor's staged brand (tenancy, sites-builder §7.2): by path for the same reason.
  themeDraft: {
    service: "tenancy",
    endpoint: "GET /tenancy/theme/draft",
    impl: (c) => () => json<ThemeDraftView>(byPath(c).callTypedAPI("GET", "/tenancy/theme/draft")),
  },
  stageThemeDraft: {
    service: "tenancy",
    endpoint: "PATCH /tenancy/theme/draft",
    impl: (c) => (i) =>
      json<ThemeDraftView>(
        byPath(c).callTypedAPI(
          "PATCH",
          "/tenancy/theme/draft",
          JSON.stringify({
            theme: { ...i.theme, logo: { ...i.theme.logo } },
            baseVersion: i.baseVersion,
          }),
          key(i.idempotencyKey),
        ),
      ),
  },
  discardThemeDraft: {
    service: "tenancy",
    endpoint: "DELETE /tenancy/theme/draft",
    impl: (c) => (i) =>
      json<ThemeDraftView>(
        byPath(c).callTypedAPI("DELETE", "/tenancy/theme/draft", undefined, key(i.idempotencyKey)),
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
};
