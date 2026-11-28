/**
 * Website control (Ops > Website) — services/platform/website. Promotions, status chips, providers
 * and the versioned price catalogue (operator), plus the public reads the marketing site uses.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
const only = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export const WEBSITE_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  // --- promotions ------------------------------------------------------------------------------
  websitePromotions: {
    service: "website",
    endpoint: "GET /website/operator/promotions",
    impl: (c) => (q) => wire(c.enc.website.websitePromotions(only({ ...q }))),
  },
  websitePromotion: {
    service: "website",
    endpoint: "GET /website/operator/promotions/:id",
    impl: (c) => (id) => wire(c.enc.website.websitePromotion(id)),
  },
  websitePromotionHistory: {
    service: "website",
    endpoint: "GET /website/operator/promotions/:id/history",
    impl: (c) => (id) => wire(c.enc.website.websitePromotionHistory(id)),
  },
  websitePlaceholders: {
    service: "website",
    endpoint: "GET /website/operator/placeholders",
    impl: (c) => (q) => wire(c.enc.website.websitePlaceholders(only({ ...q }))),
  },
  createWebsitePromotion: {
    service: "website",
    endpoint: "POST /website/operator/promotions",
    impl: (c) => (i) => wire(c.enc.website.createWebsitePromotion(only({ ...i }))),
  },
  updateWebsitePromotion: {
    service: "website",
    endpoint: "PUT /website/operator/promotions/:id",
    impl: (c) => (i) => {
      const { id, ...rest } = i;
      return wire(c.enc.website.updateWebsitePromotion(id, only(rest)));
    },
  },
  submitWebsitePromotion: {
    service: "website",
    endpoint: "POST /website/operator/promotions/:id/submit",
    impl: (c) => (i) =>
      wire(c.enc.website.submitWebsitePromotion(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  approveWebsitePromotion: {
    service: "website",
    endpoint: "POST /website/operator/promotions/:id/approve",
    impl: (c) => (i) =>
      wire(
        c.enc.website.approveWebsitePromotion(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  rejectWebsitePromotion: {
    service: "website",
    endpoint: "POST /website/operator/promotions/:id/reject",
    impl: (c) => (i) =>
      wire(
        c.enc.website.rejectWebsitePromotion(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  pauseWebsitePromotion: {
    service: "website",
    endpoint: "POST /website/operator/promotions/:id/pause",
    impl: (c) => (i) =>
      wire(
        c.enc.website.pauseWebsitePromotion(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  resumeWebsitePromotion: {
    service: "website",
    endpoint: "POST /website/operator/promotions/:id/resume",
    impl: (c) => (i) =>
      wire(
        c.enc.website.resumeWebsitePromotion(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  endWebsitePromotion: {
    service: "website",
    endpoint: "POST /website/operator/promotions/:id/end",
    impl: (c) => (i) =>
      wire(
        c.enc.website.endWebsitePromotion(i.id, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  // --- status chips ----------------------------------------------------------------------------
  websiteStatuses: {
    service: "website",
    endpoint: "GET /website/operator/status",
    impl: (c) => () => wire(c.enc.website.websiteStatuses()),
  },
  setWebsiteStatus: {
    service: "website",
    endpoint: "PUT /website/operator/status",
    impl: (c) => (i) => wire(c.enc.website.setWebsiteStatus(only({ ...i }))),
  },
  websiteStatusHistory: {
    service: "website",
    endpoint: "GET /website/operator/status/history",
    impl: (c) => (q) => wire(c.enc.website.websiteStatusHistory(only({ ...q }))),
  },
  // --- providers -------------------------------------------------------------------------------
  websiteProviders: {
    service: "website",
    endpoint: "GET /website/operator/providers",
    impl: (c) => () => wire(c.enc.website.websiteProviders()),
  },
  setWebsiteProvider: {
    service: "website",
    endpoint: "PUT /website/operator/providers/:key",
    impl: (c) => (i) => {
      const { key, ...rest } = i;
      return wire(c.enc.website.setWebsiteProvider(key, only(rest)));
    },
  },
  websiteProviderHistory: {
    service: "website",
    endpoint: "GET /website/operator/providers-history",
    impl: (c) => (q) => wire(c.enc.website.websiteProviderHistory(only({ ...q }))),
  },
  // --- the price catalogue ---------------------------------------------------------------------
  websiteCatalogue: {
    service: "website",
    endpoint: "GET /website/operator/catalogue",
    impl: (c) => () => wire(c.enc.website.websiteCatalogue()),
  },
  websiteCatalogueVersion: {
    service: "website",
    endpoint: "GET /website/operator/catalogue/versions/:version",
    impl: (c) => (version) => wire(c.enc.website.websiteCatalogueVersion(version)),
  },
  importWebsiteCatalogue: {
    service: "website",
    endpoint: "POST /website/operator/catalogue/import",
    impl: (c) => (i) => wire(c.enc.website.importWebsiteCatalogue(only({ ...i }))),
  },
  createWebsiteCatalogueVersion: {
    service: "website",
    endpoint: "POST /website/operator/catalogue/versions",
    impl: (c) => (i) => wire(c.enc.website.createWebsiteCatalogueVersion(only({ ...i }))),
  },
  updateWebsiteCatalogueVersion: {
    service: "website",
    endpoint: "PUT /website/operator/catalogue/versions/:version",
    impl: (c) => (i) => {
      const { version, ...rest } = i;
      return wire(c.enc.website.updateWebsiteCatalogueVersion(version, only(rest)));
    },
  },
  websiteCatalogueDiff: {
    service: "website",
    endpoint: "GET /website/operator/catalogue/versions/:version/diff",
    impl: (c) => (i) =>
      wire(
        c.enc.website.websiteCatalogueDiff(
          i.version,
          i.against !== undefined ? { against: i.against } : {},
        ),
      ),
  },
  websiteCatalogueChecks: {
    service: "website",
    endpoint: "GET /website/operator/catalogue/versions/:version/checks",
    impl: (c) => (i) =>
      wire(
        c.enc.website.websiteCatalogueChecks(
          i.version,
          i.effectiveAt !== undefined ? { effectiveAt: i.effectiveAt } : {},
        ),
      ),
  },
  websiteCatalogueValidate: {
    service: "website",
    endpoint: "GET /website/operator/catalogue/versions/:version/validate",
    impl: (c) => (version) => wire(c.enc.website.websiteCatalogueValidate(version)),
  },
  websiteCatalogueStripeDryRun: {
    service: "website",
    endpoint: "GET /website/operator/catalogue/versions/:version/stripe-dry-run",
    impl: (c) => (version) => wire(c.enc.website.websiteCatalogueStripeDryRun(version)),
  },
  submitWebsiteCatalogueVersion: {
    service: "website",
    endpoint: "POST /website/operator/catalogue/versions/:version/submit",
    impl: (c) => (i) =>
      wire(
        c.enc.website.submitWebsiteCatalogueVersion(i.version, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  approveWebsiteCatalogueVersion: {
    service: "website",
    endpoint: "POST /website/operator/catalogue/versions/:version/approve",
    impl: (c) => (i) =>
      wire(
        c.enc.website.approveWebsiteCatalogueVersion(i.version, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  rejectWebsiteCatalogueVersion: {
    service: "website",
    endpoint: "POST /website/operator/catalogue/versions/:version/reject",
    impl: (c) => (i) =>
      wire(
        c.enc.website.rejectWebsiteCatalogueVersion(i.version, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  scheduleWebsiteCatalogueVersion: {
    service: "website",
    endpoint: "POST /website/operator/catalogue/versions/:version/schedule",
    impl: (c) => (i) =>
      wire(
        c.enc.website.scheduleWebsiteCatalogueVersion(i.version, {
          idempotencyKey: i.idempotencyKey,
          effectiveAt: i.effectiveAt,
          reason: i.reason,
        }),
      ),
  },
  cancelWebsiteCatalogueSchedule: {
    service: "website",
    endpoint: "POST /website/operator/catalogue/versions/:version/cancel",
    impl: (c) => (i) =>
      wire(
        c.enc.website.cancelWebsiteCatalogueSchedule(i.version, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  websiteCatalogueHistory: {
    service: "website",
    endpoint: "GET /website/operator/catalogue/history",
    impl: (c) => (q) => wire(c.enc.website.websiteCatalogueHistory(only({ ...q }))),
  },
  // --- public reads (no sign-in) ---------------------------------------------------------------
  publicWebsitePromotions: {
    service: "website",
    endpoint: "GET /website/public/promotions",
    impl: (c) => (q) => wire(c.enc.website.publicWebsitePromotions(only({ ...q }))),
  },
  publicWebsiteCatalogue: {
    service: "website",
    endpoint: "GET /website/public/catalogue",
    impl: (c) => () => wire(c.enc.website.publicWebsiteCatalogue()),
  },
  publicWebsiteStatuses: {
    service: "website",
    endpoint: "GET /website/public/status",
    impl: (c) => () => wire(c.enc.website.publicWebsiteStatuses()),
  },
  publicWebsiteProviders: {
    service: "website",
    endpoint: "GET /website/public/providers",
    impl: (c) => () => wire(c.enc.website.publicWebsiteProviders()),
  },
  publicWebsitePrivacyLead: {
    service: "website",
    endpoint: "GET /website/public/privacy-lead",
    impl: (c) => () => wire(c.enc.website.publicWebsitePrivacyLead()),
  },
};
