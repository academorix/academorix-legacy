import type { SitePreviewToken, SitePreviewView } from "../marketing";
import type { ThemeDraftView } from "../theming";
import type { HttpRoutes } from "./routes";

/*
 * The hand-written half of the marketing route table. `routes-marketing.ts` is generated (from
 * tools/scripts/data/contract-parts/marketing.json); these entries stay by hand because they do
 * not fit its forms: the site preview calls answer a typed token or no body, `siteReferences`
 * returns the service answer as is, and the three theme draft routes belong to the theming
 * contract (served by `tenancy`). Spread into `HTTP_ROUTES` (routes.ts) beside `MARKETING_ROUTES`.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
/** Contract inputs use readonly arrays and branded ids; the generated params are plain. */
const w = <T>(v: T) => v as never;

export const MARKETING_CUSTOM_ROUTES: HttpRoutes = {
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
};
