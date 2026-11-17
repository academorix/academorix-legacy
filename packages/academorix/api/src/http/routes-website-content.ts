/**
 * Website content (Ops > Website > Pages, Page detail, Structure, Redirects, Activity) —
 * services/platform/website (`content-*`). The contract is `../website-content`.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
const only = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export const WEBSITE_CONTENT_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  // --- pages -----------------------------------------------------------------------------------
  websitePages: {
    service: "website",
    endpoint: "GET /website/operator/pages",
    impl: (c) => (q) => wire(c.enc.website.websitePages(only({ ...q }))),
  },
  websitePage: {
    service: "website",
    endpoint: "GET /website/operator/pages/:docType/:slug",
    impl: (c) => (i) => wire(c.enc.website.websitePage(i.docType, i.slug)),
  },
  websitePagePublishPreview: {
    service: "website",
    endpoint: "GET /website/operator/pages/:docType/:slug/publish-preview",
    impl: (c) => (i) =>
      wire(
        c.enc.website.websitePagePublishPreview(
          i.docType,
          i.slug,
          i.locales !== undefined ? { locales: i.locales } : {},
        ),
      ),
  },
  publishWebsitePage: {
    service: "website",
    endpoint: "POST /website/operator/pages/:docType/:slug/publish",
    impl: (c) => (i) => {
      const { docType, slug, ...rest } = i;
      return wire(c.enc.website.publishWebsitePage(docType, slug, only(rest)));
    },
  },
  restoreWebsitePageVersion: {
    service: "website",
    endpoint: "POST /website/operator/pages/:docType/:slug/restore",
    impl: (c) => (i) => {
      const { docType, slug, ...rest } = i;
      return wire(c.enc.website.restoreWebsitePageVersion(docType, slug, only(rest)));
    },
  },
  scheduleWebsitePage: {
    service: "website",
    endpoint: "POST /website/operator/pages/:docType/:slug/schedule",
    impl: (c) => (i) => {
      const { docType, slug, ...rest } = i;
      return wire(c.enc.website.scheduleWebsitePage(docType, slug, only(rest)));
    },
  },
  unscheduleWebsitePage: {
    service: "website",
    endpoint: "POST /website/operator/pages/:docType/:slug/unschedule",
    impl: (c) => (i) => {
      const { docType, slug, ...rest } = i;
      return wire(c.enc.website.unscheduleWebsitePage(docType, slug, only(rest)));
    },
  },
  // --- redirects -------------------------------------------------------------------------------
  websiteRedirects: {
    service: "website",
    endpoint: "GET /website/operator/redirects",
    impl: (c) => (q) => wire(c.enc.website.websiteRedirects(only({ ...q }))),
  },
  websiteRedirectCheck: {
    service: "website",
    endpoint: "GET /website/operator/redirects/check",
    impl: (c) => (q) => wire(c.enc.website.websiteRedirectCheck(only({ ...q }))),
  },
  createWebsiteRedirect: {
    service: "website",
    endpoint: "POST /website/operator/redirects",
    impl: (c) => (i) => wire(c.enc.website.createWebsiteRedirect(only({ ...i }))),
  },
  updateWebsiteRedirect: {
    service: "website",
    endpoint: "PUT /website/operator/redirects/:id",
    impl: (c) => (i) => {
      const { id, ...rest } = i;
      return wire(c.enc.website.updateWebsiteRedirect(id, only(rest)));
    },
  },
  deleteWebsiteRedirect: {
    service: "website",
    endpoint: "DELETE /website/operator/redirects/:id",
    impl: (c) => (i) => {
      const { id, ...rest } = i;
      return wire(c.enc.website.deleteWebsiteRedirect(id, only(rest)));
    },
  },
  previewWebsiteRedirectImport: {
    service: "website",
    endpoint: "POST /website/operator/redirects/import-preview",
    impl: (c) => (i) => wire(c.enc.website.previewWebsiteRedirectImport(only({ ...i }))),
  },
  importWebsiteRedirects: {
    service: "website",
    endpoint: "POST /website/operator/redirects/import",
    impl: (c) => (i) => wire(c.enc.website.importWebsiteRedirects(only({ ...i }))),
  },
  // --- structure -------------------------------------------------------------------------------
  websiteStructure: {
    service: "website",
    endpoint: "GET /website/operator/structure",
    impl: (c) => () => wire(c.enc.website.websiteStructure()),
  },
  websiteStructureCheck: {
    service: "website",
    endpoint: "GET /website/operator/structure/check",
    impl: (c) => () => wire(c.enc.website.websiteStructureCheck()),
  },
  saveWebsiteStructure: {
    service: "website",
    endpoint: "PUT /website/operator/structure",
    impl: (c) => (i) => wire(c.enc.website.saveWebsiteStructure(only({ ...i }))),
  },
  publishWebsiteStructure: {
    service: "website",
    endpoint: "POST /website/operator/structure/publish",
    impl: (c) => (i) => wire(c.enc.website.publishWebsiteStructure(only({ ...i }))),
  },
  discardWebsiteStructure: {
    service: "website",
    endpoint: "POST /website/operator/structure/discard",
    impl: (c) => (i) => wire(c.enc.website.discardWebsiteStructure(only({ ...i }))),
  },
  // --- activity, fallbacks, overview -----------------------------------------------------------
  websiteActivity: {
    service: "website",
    endpoint: "GET /website/operator/activity",
    impl: (c) => (q) => wire(c.enc.website.websiteActivity(only({ ...q }))),
  },
  websiteFallbacks: {
    service: "website",
    endpoint: "GET /website/operator/fallbacks",
    impl: (c) => () => wire(c.enc.website.websiteFallbacks()),
  },
  websiteContentOverview: {
    service: "website",
    endpoint: "GET /website/operator/content-overview",
    impl: (c) => () => wire(c.enc.website.websiteContentOverview()),
  },
  // --- public ----------------------------------------------------------------------------------
  publicWebsiteRedirects: {
    service: "website",
    endpoint: "GET /website/public/redirects",
    impl: (c) => () => wire(c.enc.website.publicWebsiteRedirects()),
  },
};
