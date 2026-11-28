import facts from "./product-facts.generated.json" with { type: "json" };

/**
 * The Help Centre's products and where each stands (docs plan section 4, owner decisions 3 and 4,
 * 28 Nov 2026), and the two facts a page reads from the code instead of typing them: its status
 * badge (from packages/academorix/api/src/flags.ts) and its "Needs:" permission (from
 * packages/academorix/iam/src/permissions.ts). Both arrive through lib/product-facts.generated.json
 * (`pnpm --filter @academorix/docs facts:gen`). Data only: the page parts that show them come later.
 *
 * Plain TypeScript a Node script can run as it is (scripts/check-publish.mjs and the tests import
 * it): no enums, no namespaces, imports with their extension.
 */

/**
 * Where a product stands, by owner decision; flags.ts knows modules, not products.
 *
 * - `live`: on for academies now. A page's own module can still make it "Turned on by your
 *   academy" (a module that is off by default in production, `pilot: false`).
 * - `beta`: public pages with a Beta badge (decision 4).
 * - `invitation`: Beta by invitation; its pages carry `noindex` (decision 4: Oversight).
 * - `coming`: not built. No how-to pages: only its `overview` section may hold a page.
 */
export type ProductStage = "live" | "beta" | "invitation" | "coming";

export const PRODUCT_STAGES = {
  start: "live",
  academorix: "live",
  app: "live",
  desk: "live",
  care: "live",
  pay: "live",
  shop: "live",
  sites: "live",
  venue: "live",
  studio: "beta",
  competitions: "beta",
  community: "beta",
  showcase: "beta",
  workforce: "beta",
  vision: "beta",
  oversight: "invitation",
  planner: "coming",
  developers: "coming",
} as const satisfies Record<string, ProductStage>;

export type Product = keyof typeof PRODUCT_STAGES;

export const PRODUCTS: readonly string[] = Object.keys(PRODUCT_STAGES);

export function isProduct(value: string): value is Product {
  return Object.hasOwn(PRODUCT_STAGES, value);
}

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
 * wins (a Beta product is Beta whatever its modules say); a live product's page is "Turned on by
 * your academy" when its module is off by default in production (`pilot: false` in flags.ts),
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
