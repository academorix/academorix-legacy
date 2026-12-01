import type { HttpRoutes } from "./routes";

/*
 * The platform word catalogue, starter templates, policies and trial / VAT words (`WebsiteWordsApi`,
 * src/core/comms/website-words.ts) over `marketing`. Spread into `HTTP_ROUTES` (routes.ts); its own file so
 * parallel lanes don't edit the same table. Contract inputs use readonly arrays; the generated
 * params are plain, so they are copied at the boundary.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const WEBSITE_WORDS_ROUTES: HttpRoutes = {
  siteWordsView: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/words",
    impl: (c) => () => wire(c.enc.marketing.siteWordsView()),
  },
  saveSiteWord: {
    service: "marketing",
    endpoint: "PUT /marketing/site/v2/words",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.saveSiteWord({
          idempotencyKey: i.idempotencyKey,
          key: i.key,
          locale: i.locale,
          text: i.text,
        }),
      ),
  },
  sitePolicies: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/policies",
    impl: (c) => () => wire(c.enc.marketing.sitePolicies()),
  },
  sitePolicyDetail: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/policies/detail",
    impl: (c) => (kind) => wire(c.enc.marketing.sitePolicyDetail({ kind })),
  },
  startSitePolicy: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/policies/start",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.startSitePolicy({
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          ...(i.from ? { from: i.from } : {}),
        }),
      ),
  },
  saveSitePolicy: {
    service: "marketing",
    endpoint: "PUT /marketing/site/v2/policies/draft",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.saveSitePolicy({
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          content: i.content as never,
        }),
      ),
  },
  publishSitePolicy: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/policies/publish",
    impl: (c) => (i) =>
      wire(c.enc.marketing.publishSitePolicy({ idempotencyKey: i.idempotencyKey, kind: i.kind })),
  },
  discardSitePolicyDraft: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/policies/discard",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.discardSitePolicyDraft({ idempotencyKey: i.idempotencyKey, kind: i.kind }),
      ),
  },
  restoreSitePolicy: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/policies/restore",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.restoreSitePolicy({
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          version: i.version,
        }),
      ),
  },
  reviewSitePolicy: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/policies/review",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.reviewSitePolicy({
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          choices: [...i.choices],
        }),
      ),
  },
  saveSiteTerms: {
    service: "marketing",
    endpoint: "PUT /marketing/site/v2/trial-terms",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.saveSiteTerms({
          idempotencyKey: i.idempotencyKey,
          trial: i.trial,
          vatNote: i.vatNote,
        }),
      ),
  },
  siteTemplates: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/templates",
    impl: (c) => (shape) =>
      wire(
        c.enc.marketing.siteTemplates({
          ...(shape?.branches === undefined ? {} : { branches: shape.branches }),
          ...(shape?.sports === undefined ? {} : { sports: shape.sports }),
        }),
      ),
  },
  useSiteTemplate: {
    service: "marketing",
    endpoint: "POST /marketing/site/v2/templates/use",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.useSiteTemplate({
          idempotencyKey: i.idempotencyKey,
          key: i.key,
          input: i.input as never,
        }),
      ),
  },
  previewSiteTemplate: {
    service: "marketing",
    endpoint: "GET /marketing/site/v2/templates/preview",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.previewSiteTemplate({
          key: i.key,
          defaultLocale: i.input.defaultLocale,
          locales: i.input.locales.join(","),
          preset: i.input.preset,
          mode: i.input.mode,
          headline: i.input.headline,
          ...(i.input.eyebrow.en ? { eyebrowEn: i.input.eyebrow.en } : {}),
          ...(i.input.eyebrow.ar ? { eyebrowAr: i.input.eyebrow.ar } : {}),
          ...(i.input.eyebrow.ru ? { eyebrowRu: i.input.eyebrow.ru } : {}),
          // The other twelve languages travel as one small JSON object (`{"hi":"…"}`).
          ...(() => {
            const rest = Object.fromEntries(
              Object.entries(i.input.eyebrow).filter(
                ([l, v]) => !["en", "ar", "ru"].includes(l) && typeof v === "string" && v,
              ),
            );
            return Object.keys(rest).length ? { eyebrows: JSON.stringify(rest) } : {};
          })(),
          ...(i.input.branchRefs.length ? { branches: i.input.branchRefs.join(",") } : {}),
          ...(i.input.email ? { email: i.input.email } : {}),
          ...(i.input.phone ? { phone: i.input.phone } : {}),
          fees: i.input.fees,
        }),
      ),
  },
  opsPolicyTemplates: {
    service: "marketing",
    endpoint: "GET /marketing/ops/site-policy-templates",
    impl: (c) => () => wire(c.enc.marketing.opsPolicyTemplates()),
  },
  opsPublishPolicyTemplate: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-policy-templates",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsPublishPolicyTemplate({
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          content: i.content as never,
          ...(i.note ? { note: i.note } : {}),
        }),
      ),
  },
};
