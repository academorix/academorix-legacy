import facts from "./product-facts.generated.json" with { type: "json" };
import { isProduct, PRODUCT_STAGES, type Product, type ProductStage } from "./product-stages.ts";

/**
 * The Help Centre's products and where each stands (docs plan section 4, owner decisions 3 and 4,
 * 28 Nov 2026), and the two facts a page reads from the code instead of typing them: its status
 * badge (from packages/academorix/api/src/core/flags.ts) and its "Needs:" permission (from
 * packages/academorix/iam/src/core/permissions/permissions.ts). Both arrive through lib/product-facts.generated.json
 * (`pnpm --filter @academorix/docs facts:gen`). Data only: the page parts that show them come later.
 *
 * Plain TypeScript a Node script can run as it is (scripts/check-publish.mjs and the tests import
 * it): no enums, no namespaces, imports with their extension.
 */

export {
  isProduct,
  PRODUCT_STAGES,
  PRODUCTS,
  type Product,
  type ProductStage,
} from "./product-stages.ts";

/**
 * Care and money pages publish only after a person has read them (owner decision 7): the publish
 * build refuses any page of these products whose frontmatter still says `review: pending`
 * (scripts/check-publish.mjs).
 */
export const REVIEWED_PRODUCTS: readonly Product[] = ["care", "pay", "shop"];

/** The section of a Coming product that may hold a page (what it will be, never how to use it). */
export const COMING_SECTION = "overview";

/** `status: none`: a page about no single module (sign-in, privacy, a role path). */
export const NO_MODULE = "none";

/** `permission: none`: anyone the page is for can do it, with no permission to name. */
export const NO_PERMISSION = "none";

const MODULES: Readonly<Record<string, { label: string; pilot: boolean }>> = facts.modules;

const PERMISSIONS: Readonly<Record<string, { label: string; group: string; restricted: boolean }>> =
  facts.permissions;

export function isModuleKey(value: string): boolean {
  return Object.hasOwn(MODULES, value);
}

export function isPermissionKey(value: string): boolean {
  return Object.hasOwn(PERMISSIONS, value);
}

/** What a page's status badge says. */
export type StatusKind = "live" | "academy" | "beta" | "invitation" | "coming";

export interface PageStatus {
  kind: StatusKind;
  /** Keep the page out of search engines (by-invitation products). */
  noindex: boolean;
}

/**
 * A page's status, worked out from its product's stage and its module's flag. The product's stage
 * wins (a Beta product is Beta whatever its modules say); a live product's page is "Off until your
 * academy asks" when its module is off by default in production (`pilot: false` in flags.ts),
 * else Live. `null` when the product or the module is unknown (the frontmatter check names it).
 */
export function pageStatus(product: string, status: string): PageStatus | null {
  if (!isProduct(product)) return null;
  const stage: ProductStage = PRODUCT_STAGES[product];
  if (stage === "invitation") return { kind: "invitation", noindex: true };
  if (stage === "coming") return { kind: "coming", noindex: false };
  if (status !== NO_MODULE && !isModuleKey(status)) return null;
  if (stage === "beta") return { kind: "beta", noindex: false };
  const module = status === NO_MODULE ? undefined : MODULES[status];
  return { kind: module && !module.pilot ? "academy" : "live", noindex: false };
}

/**
 * The role pages (Start here, Choose your role) that front a product of their own: the role works
 * only in that product, so its page takes that product's stage for its badge and its search rule
 * (Help canvas v3 HelpV2Home: the Authority tile says "Beta, by invitation"). The page itself stays
 * under Start here (`product: start`), as the Start here sidebar lists it.
 */
export const ROLE_PAGE_PRODUCTS: Readonly<Record<string, Product>> = {
  authority: "oversight",
};

/**
 * The product a page fronts when its address is such a role page
 * (`start/choose-your-role/authority` → `oversight`), else `undefined`.
 *
 * @param slug - The page's address without the language, as segments.
 */
export function frontedProduct(slug: readonly string[] | undefined): Product | undefined {
  if (!slug || slug.length !== 3 || slug[0] !== "start" || slug[1] !== "choose-your-role") {
    return undefined;
  }
  const role = slug[2] ?? "";
  return Object.hasOwn(ROLE_PAGE_PRODUCTS, role) ? ROLE_PAGE_PRODUCTS[role] : undefined;
}

/**
 * Whether a product's pages stay out of search engines. The Help canvas v3 "states" board promises
 * it under the "Beta, by invitation" badge ("These pages are not in search engines"), so every page
 * of a by-invitation product (Oversight), its tab and its sections are `noindex`, left out of the
 * sitemap and served as Markdown with `X-Robots-Tag: noindex` (ACA-2691).
 */
export function keptOutOfSearch(product: string): boolean {
  return isProduct(product) && PRODUCT_STAGES[product] === "invitation";
}

export interface PermissionFact {
  key: string;
  /** The iam catalogue's label, word for word. The catalogue is English only. */
  label: string;
  /** The language the label is written in (the console shows the same English words). */
  labelLang: "en";
  group: string;
  restricted: boolean;
}

/** The permission a page names, from the iam catalogue; `null` for `none` or an unknown key. */
export function permissionFact(key: string): PermissionFact | null {
  if (key === NO_PERMISSION || !isPermissionKey(key)) return null;
  const p = PERMISSIONS[key];
  if (!p) return null;
  return { key, label: p.label, labelLang: "en", group: p.group, restricted: p.restricted };
}
