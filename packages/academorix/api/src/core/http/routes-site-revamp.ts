import type { HttpRoutes } from "./routes";

/*
 * The academy website revamp (`SiteRevampApi`, src/core/comms/site-revamp.ts) over `marketing`, `competition` and
 * `tenancy`. Spread into `HTTP_ROUTES` (routes.ts) — its own file so parallel lanes don't edit the
 * same table. Contract inputs use readonly arrays and branded ids; the generated params are plain,
 * so they are cast at the boundary as the other tables do.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
const w = <T>(v: T) => v as never;

export const SITE_REVAMP_ROUTES: HttpRoutes = {
  // --- news posts ---------------------------------------------------------------------------------
  listSiteNews: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/news",
    impl: (c) => () => wire(c.enc.marketing.listSiteNews()),
  },
  siteNewsPost: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/news/:id",
    impl: (c) => (id) => wire(c.enc.marketing.siteNewsPost(id)),
  },
  createSiteNews: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/news",
    impl: (c) => (i) =>
      wire(c.enc.marketing.createSiteNews({ idempotencyKey: i.idempotencyKey, post: w(i.post) })),
  },
  saveSiteNews: {
    service: "marketing",
    endpoint: "PUT /marketing/site/v2/news/:id",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.saveSiteNews(i.id, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          post: w(i.post),
        }),
      ),
  },
  publishSiteNews: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/news/:id/publish",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.publishSiteNews(i.id, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          at: i.at,
        }),
      ),
  },
  unpublishSiteNews: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/news/:id/unpublish",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.unpublishSiteNews(i.id, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
        }),
      ),
  },
  deleteSiteNews: {
    service: "marketing",
    endpoint: "DELETE /marketing/site/v2/news/:id",
    impl: (c) => (i) =>
      wire(c.enc.marketing.deleteSiteNews(i.id, { idempotencyKey: i.idempotencyKey })),
  },

  // --- the Assistant's drafts ---------------------------------------------------------------------
  siteAssistantDrafts: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/assistant/drafts",
    impl: (c) => () => wire(c.enc.marketing.siteAssistantDrafts()),
  },
  draftSiteSection: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/assistant/section-drafts",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.draftSiteSection({
          idempotencyKey: i.idempotencyKey,
          pageId: i.pageId,
          sectionId: i.sectionId,
          locale: i.locale,
          ask: i.ask,
        }),
      ),
  },
  draftSiteTranslation: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/assistant/translation-drafts",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.draftSiteTranslation({
          idempotencyKey: i.idempotencyKey,
          pageId: i.pageId,
          locale: i.locale,
        }),
      ),
  },
  placeSiteDraft: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/assistant/drafts/:id/place",
    impl: (c) => (i) =>
      wire(c.enc.marketing.placeSiteDraft(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  approveSiteDraft: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/assistant/drafts/:id/approve",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.approveSiteDraft(i.id, {
          idempotencyKey: i.idempotencyKey,
          readerLocale: i.readerLocale,
        }),
      ),
  },
  discardSiteDraft: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/assistant/drafts/:id/discard",
    impl: (c) => (i) =>
      wire(c.enc.marketing.discardSiteDraft(i.id, { idempotencyKey: i.idempotencyKey })),
  },

  // --- scheduled publishing -----------------------------------------------------------------------
  siteSchedule: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/schedule",
    impl: (c) => () => wire(c.enc.marketing.siteSchedule()),
  },
  setSiteSchedule: {
    service: "marketing",
    endpoint: "PUT /marketing/site/v2/schedule",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.setSiteSchedule({
          idempotencyKey: i.idempotencyKey,
          runAt: i.runAt,
          version: i.version,
        }),
      ),
  },
  includeInSiteSchedule: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/schedule/include",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.includeInSiteSchedule({
          idempotencyKey: i.idempotencyKey,
          version: i.version,
        }),
      ),
  },
  cancelSiteSchedule: {
    service: "marketing",
    endpoint: "DELETE /marketing/site/v2/schedule",
    impl: (c) => (i) =>
      wire(c.enc.marketing.cancelSiteSchedule({ idempotencyKey: i.idempotencyKey })),
  },
  restoreSiteSchedule: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/schedule/:id/restore",
    impl: (c) => (i) =>
      wire(c.enc.marketing.restoreSiteSchedule(i.id, { idempotencyKey: i.idempotencyKey })),
  },

  // --- who sees the website (Website → Visibility) ---------------------------------------------------
  siteVisibility: {
    service: "marketing",
    endpoint: "GET /marketing/site/visibility",
    impl: (c) => () => wire(c.enc.marketing.siteVisibility()),
  },
  saveSiteVisibility: {
    service: "marketing",
    endpoint: "PUT /marketing/site/visibility",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.saveSiteVisibility({
          idempotencyKey: i.idempotencyKey,
          mode: i.mode,
          ...(i.password ? { password: i.password } : {}),
          ...(i.maintenanceUntil !== undefined ? { maintenanceUntil: i.maintenanceUntil } : {}),
          ...(i.contactPhone !== undefined ? { contactPhone: i.contactPhone } : {}),
          ...(i.contactEmail !== undefined ? { contactEmail: i.contactEmail } : {}),
        }),
      ),
  },

  // --- booking form settings ----------------------------------------------------------------------
  siteFormSettings: {
    service: "marketing",
    endpoint: "GET /marketing/site/forms",
    impl: (c) => () => wire(c.enc.marketing.siteFormSettings()),
  },
  saveSiteFormSettings: {
    service: "marketing",
    endpoint: "PUT /marketing/site/forms",
    impl: (c) => (settings) =>
      wire(c.enc.marketing.saveSiteFormSettings({ settings: w(settings) })),
  },

  // --- publishable widget keys --------------------------------------------------------------------
  listWidgetKeys: {
    service: "marketing",
    endpoint: "GET /marketing/site/widget-keys",
    impl: (c) => () => wire(c.enc.marketing.listWidgetKeys()),
  },
  createWidgetKey: {
    service: "marketing",
    endpoint: "POST /marketing/site/widget-keys",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.createWidgetKey({
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          kind: i.kind,
          sites: [...i.sites],
        }),
      ),
  },
  changeWidgetKeySites: {
    service: "marketing",
    endpoint: "PATCH /marketing/site/widget-keys/:id/sites",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.changeWidgetKeySites(i.id, {
          idempotencyKey: i.idempotencyKey,
          ...(i.add ? { add: i.add } : {}),
          ...(i.remove ? { remove: i.remove } : {}),
        }),
      ),
  },
  rotateWidgetKey: {
    service: "marketing",
    endpoint: "POST /marketing/site/widget-keys/:id/rotate",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.rotateWidgetKey(i.id, { idempotencyKey: i.idempotencyKey, grace: i.grace }),
      ),
  },
  revokeWidgetKey: {
    service: "marketing",
    endpoint: "POST /marketing/site/widget-keys/:id/revoke",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.revokeWidgetKey(i.id, {
          idempotencyKey: i.idempotencyKey,
          ...(i.reason ? { reason: i.reason } : {}),
        }),
      ),
  },
  dismissWidgetHost: {
    service: "marketing",
    endpoint: "POST /marketing/site/widget-keys/:id/dismiss",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.dismissWidgetHost(i.id, { idempotencyKey: i.idempotencyKey, host: i.host }),
      ),
  },
  checkWidgetPage: {
    service: "marketing",
    endpoint: "POST /marketing/site/widget-check",
    impl: (c) => (url) => wire(c.enc.marketing.checkWidgetPage({ url })),
  },
  widgetUsage: {
    service: "marketing",
    endpoint: "GET /marketing/site/widget-usage",
    impl: (c) => (days) => wire(c.enc.marketing.widgetUsage({ days: String(days) })),
  },

  // --- connecting a plugin or an app ----------------------------------------------------------------
  previewWidgetConnect: {
    service: "marketing",
    endpoint: "POST /marketing/site/widget-connect/preview",
    impl: (c) => (code) => wire(c.enc.marketing.previewWidgetConnect({ code })),
  },
  approveWidgetConnect: {
    service: "marketing",
    endpoint: "POST /marketing/site/widget-connect/approve",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.approveWidgetConnect({
          idempotencyKey: i.idempotencyKey,
          code: i.code,
          showApproverName: i.showApproverName === true,
        }),
      ),
  },
  declineWidgetConnect: {
    service: "marketing",
    endpoint: "POST /marketing/site/widget-connect/decline",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.declineWidgetConnect({ idempotencyKey: i.idempotencyKey, code: i.code }),
      ),
  },
  disconnectWidgetConnection: {
    service: "marketing",
    endpoint: "POST /marketing/site/widget-connections/:id/disconnect",
    impl: (c) => (i) =>
      wire(c.enc.marketing.disconnectWidgetConnection(i.id, { idempotencyKey: i.idempotencyKey })),
  },

  // --- saved widgets ------------------------------------------------------------------------------
  listSavedWidgets: {
    service: "marketing",
    endpoint: "GET /marketing/site/widgets",
    impl: (c) => () => wire(c.enc.marketing.listSavedWidgets()),
  },
  createSavedWidget: {
    service: "marketing",
    endpoint: "POST /marketing/site/widgets",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.createSavedWidget({
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          widget: i.widget,
          settings: { ...i.settings },
        }),
      ),
  },
  saveSavedWidget: {
    service: "marketing",
    endpoint: "PUT /marketing/site/widgets/:id",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.saveSavedWidget(i.id, {
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          widget: i.widget,
          settings: { ...i.settings },
        }),
      ),
  },
  deleteSavedWidget: {
    service: "marketing",
    endpoint: "DELETE /marketing/site/widgets/:id",
    impl: (c) => (i) =>
      wire(c.enc.marketing.deleteSavedWidget(i.id, { idempotencyKey: i.idempotencyKey })),
  },

  // --- the site's pictures ------------------------------------------------------------------------
  listSiteImages: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/images",
    impl: (c) => () => wire(c.enc.marketing.listSiteImages()),
  },
  registerSiteImage: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/images",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.registerSiteImage({
          idempotencyKey: i.idempotencyKey,
          fileId: i.fileId,
          people: i.people,
          ...(i.athletes?.length ? { athletes: [...i.athletes] } : {}),
        }),
      ),
  },
  updateSiteImage: {
    service: "marketing",
    endpoint: "PATCH /marketing/site/v2/images/:key",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.updateSiteImage(i.key, {
          idempotencyKey: i.idempotencyKey,
          people: i.people,
          ...(i.athletes?.length ? { athletes: [...i.athletes] } : {}),
        }),
      ),
  },
  siteImagePreviewUrl: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/images/:key/url",
    impl: (c) => (key, width) =>
      wire(c.enc.marketing.siteImagePreviewUrl(key, { w: String(width) })),
  },
  copySiteLinkPicture: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/link-picture",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.copyLinkPicture({
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          url: i.url,
          people: i.people,
          ...(i.athletes?.length ? { athletes: [...i.athletes] } : {}),
        }),
      ),
  },

  // --- the site's PDFs ----------------------------------------------------------------------------
  listSiteDownloads: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/downloads",
    impl: (c) => () => wire(c.enc.marketing.listSiteDownloads()),
  },
  registerSiteDownload: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/downloads",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.registerSiteDownload({
          idempotencyKey: i.idempotencyKey,
          fileId: i.fileId,
          name: i.name,
        }),
      ),
  },

  // --- coaches' own answers, unsaved previews -----------------------------------------------------
  siteCoachAnswers: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/coaches/answers",
    impl: (c) => (refs) => wire(c.enc.marketing.siteCoachAnswers({ refs: refs.join(",") })),
  },
  mintSitePreviewDocument: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/preview/document",
    impl: (c) => (token, document) =>
      wire(c.enc.marketing.mintPreviewDocument({ token, document: w(document) })),
  },

  // --- results (competition) ----------------------------------------------------------------------
  siteResultTeams: {
    service: "competition",
    endpoint: "GET /competition/site/teams",
    impl: (c) => () => wire(c.enc.competition.siteResultTeams()),
  },
  teamSite: {
    service: "competition",
    endpoint: "GET /competition/teams/:teamId/site",
    impl: (c) => (teamId) => wire(c.enc.competition.teamSite(teamId)),
  },
  saveTeamSite: {
    service: "competition",
    endpoint: "PUT /competition/teams/:teamId/site",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.saveTeamSite(i.teamId, {
          idempotencyKey: i.idempotencyKey,
          showResults: i.showResults,
          hideScores: i.hideScores,
        }),
      ),
  },

  // --- an organisation's website hub (tenancy) ----------------------------------------------------
  orgSiteHub: {
    service: "tenancy",
    endpoint: "GET /organizations/:id/website-hub",
    impl: (c) => (id) => wire(c.enc.tenancy.orgSiteHub(id)),
  },
  saveOrgSiteHub: {
    service: "tenancy",
    endpoint: "PUT /organizations/:id/website-hub",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.saveOrgSiteHub(i.organizationId, {
          idempotencyKey: i.idempotencyKey,
          enabled: i.enabled,
          slug: i.slug,
          academyIds: [...i.academyIds],
        }),
      ),
  },
};
