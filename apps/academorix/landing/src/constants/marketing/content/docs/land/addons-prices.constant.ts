/**
 * What an add-on page says about money and about whether it can be had today: the price capsule,
 * the "Price by plan" table and the status. The structure (which plans sell it, which include it,
 * what it needs) is read from the price book (`@academorix/domain` `ADD_ONS`); every amount is a
 * price TOKEN (`{{price:addon.<id>.<plan>}}`, `src/constants/marketing/prices/tokens.constant.ts`) that the content
 * loader fills from the public catalogue in the visitor's currency. No amount is formatted or typed
 * here. The design lane's content files carry price lines too: the generator
 * (`scripts/land-addons-docs.mjs`) writes tokens into them, and `scripts/__tests__/prices-in-content.test.mjs`
 * fails when a literal amount comes back.
 *
 * The words of the grammar ("a month on", "Needs Pro or higher") are the page's own text, in
 * English; the numbers are never typed.
 */
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  ADD_ONS,
  METERS,
  PLAN_CATALOGUE,
  VIDEO_PACKS,
  isAddOnComing,
  type AcademyPlanId,
  type AddOnId,
} from "../../../../../functions/marketing/plan-facts.function";

import { planValue } from "../../../prices/plan-tokens.constant";
import { NOT_ON_SALE_TEXT } from "../../../prices/book.constant";
import {
  PRODUCTION_ADD_ON_CONFIG,
  isAddOnNotConfigured,
  type AddOnEnvConfig,
} from "../../../../../functions/marketing/production-config.function";
import { CURRENCY, price } from "../../../prices/tokens.constant";
import type { AoPriceCell, AoPriceTable, ShipStatus } from "../../schema";

/** The sixteen add-on pages, in the order of the design lane's hand-off. */
export const ADDON_SLUGS = [
  "own-domain",
  "white-label",
  "email-sender",
  "whatsapp-number",
  "sms-sender",
  "store-app",
  "video-analysis",
  "payroll-wps",
  "e-signatures",
  "developer-api",
  "live-streaming",
  "ads-connector",
  "background-check",
  "showcase-studio",
  "shop",
  "workforce",
] as const;
export type AddOnSlug = (typeof ADDON_SLUGS)[number];

/**
 * The price-book entry behind a page (null: the page's add-on is not in the price book). Every page
 * has one since ACA-754 listed Shop, Showcase, Workforce (`operations`) and video analysis as
 * `soon`: the price book's status is the ONE source of the page's badge and of its words (owner
 * landing claims 29 Nov, CTO 2 Dec ACA-3144), so a Coming add-on is never sold as included.
 */
export const ADDON_OF: Readonly<Record<AddOnSlug, AddOnId | null>> = {
  "own-domain": "own_domain",
  "white-label": "white_label",
  "email-sender": "email_sender",
  "whatsapp-number": "whatsapp_number",
  "sms-sender": "sms_sender_ae",
  "store-app": "branded_app",
  "video-analysis": "video_analysis",
  "payroll-wps": "payroll",
  "e-signatures": "e_signatures",
  "developer-api": "developer_api",
  "live-streaming": "live_streaming",
  "ads-connector": "ads_connector",
  "background-check": "background_checks",
  "showcase-studio": "showcase",
  shop: "shop",
  workforce: "operations",
};

/**
 * Workforce (tasks, checklists, duty rota) was the Operations add-on: the page address and the words
 * say Workforce (owner, 16 Nov, D2), the price book's id stays `operations` until the build lane
 * renames it. Where a page's slug and an add-on id are mapped (the pricing cards' ids, the Ops
 * record), this is the mapping.
 */
export const PRICE_BOOK_ID: Readonly<Partial<Record<AddOnSlug, string>>> = {
  workforce: "operations",
};
export const SLUG_OF_PRICE_BOOK_ID: Readonly<Record<string, AddOnSlug>> = {
  operations: "workforce",
};

/* ─── formatting ────────────────────────────────────────────────────────────────────────── */

/**
 * Own domain: the owner's rule (15 Nov 2026) is "a priced add-on on every plan" and the price book
 * still includes it from Pro. These pages follow the price book's structure (so the table says
 * "Included" on Pro); the amount is always Starter's, `addon.own_domain.starter`, wherever the
 * sentence names it. The conflict is reported, not resolved here: the price book is the build lane's.
 */
const onPlan = (id: AddOnId, p: AcademyPlanId) => ADD_ONS[id].perPlan[p];

/** The price token of an add-on's flat price on a plan (`.setup` / `.unit` for the other two). */
const tok = (id: AddOnId, p: AcademyPlanId, part?: "setup" | "unit"): string =>
  price(`addon.${id}.${p}${part ? `.${part}` : ""}`);

const n = (v: number) => new Intl.NumberFormat("en-US").format(v);
const NAME = (p: AcademyPlanId) => ACADEMY_PLANS[p].name;
const andList = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/**
 * What a Coming add-on shows where a price would be: no amount, no way to buy (CTO 28 Nov). The same
 * words the price resolver prints for any price token of it (`prices/book.ts`).
 */
export const NOT_ON_SALE = NOT_ON_SALE_TEXT;

/**
 * The price book's Coming add-on behind a page (the Ads connector; Shop, Showcase, Workforce and
 * video analysis since ACA-754), or null.
 */
const comingId = (slug: AddOnSlug): AddOnId | null => {
  const id = ADDON_OF[slug];
  return id && isAddOnComing(id) ? id : null;
};

/**
 * Add-on pages the price book sells but production cannot run yet, because their production
 * configuration is not set (`src/functions/marketing/production-config.function.ts`, ACA-2971): Own WhatsApp number.
 * The site shows them as Coming whatever an Ops record says, and they stay listed with their price.
 */
export const NOT_CONFIGURED_SLUGS: readonly AddOnSlug[] = ADDON_SLUGS.filter((s) =>
  isAddOnNotConfigured(ADDON_OF[s]),
);

/* ─── what the price book says about one add-on ─────────────────────────────────────────── */

const plansWhere = (id: AddOnId, kind: "included" | "price" | "not_sold" | "contract") =>
  ACADEMY_PLAN_IDS.filter((p: AcademyPlanId) => onPlan(id, p).kind === kind);

/** The flat price on a plan, in the book's own currency: used only to compare plans, never printed. */
const amountOn = (id: AddOnId, p: AcademyPlanId): number | null => {
  const on = onPlan(id, p);
  return on.kind === "price" ? on.amount.AED : null;
};

/** The first plan that charges a set-up fee for the add-on (its token is printed, never its value). */
const setupPlan = (id: AddOnId): AcademyPlanId | null => {
  for (const p of ACADEMY_PLAN_IDS) {
    const on = onPlan(id, p);
    if (on.kind === "price" && on.setup) return p;
  }
  return null;
};

/** What the add-on's units are called, where it counts any. */
const UNIT: Partial<Record<AddOnSlug, { one: string; many: string }>> = {
  "payroll-wps": { one: "employee", many: "employees" },
};

/** "Needs Pro or higher" / "Needs any plan": from the minimum plan. */
function needsLine(id: AddOnId | null, fallback: string): string {
  if (!id) return fallback;
  const min = ADD_ONS[id].minimumPlan;
  if (!min || min === "starter") return "Needs any plan";
  return `Needs ${NAME(min)} or higher`;
}

/**
 * The first plan that sells the add-on for less than the plan before it, or null. A higher plan
 * may cost less only as a volume price, said in one line (owner landing claims 29 Nov, ACA-2818),
 * never as a cheaper cell with no reason.
 */
function volumePlan(id: AddOnId, sold: readonly AcademyPlanId[]): AcademyPlanId | null {
  for (let i = 1; i < sold.length; i++) {
    const before = amountOn(id, sold[i - 1]!);
    const now = amountOn(id, sold[i]!);
    if (before !== null && now !== null && now < before) return sold[i]!;
  }
  return null;
}

/** The one line that says why a higher plan pays less. */
const volumeLine = (p: AcademyPlanId): string =>
  `Lower on ${NAME(p)} and up: a volume price for larger academies`;

/**
 * Add-ons the site shows Live without an Ops record: every page whose price-book entry is on sale
 * (owner 2026-11-16, "every add-on is day one", narrowed by the price book's Coming entries: the Ads
 * connector, CTO 28 Nov; Shop, Showcase studio, Workforce and video analysis, ACA-754 / ACA-3144,
 * CTO 2 Dec) and that production is configured for. Derived, never hand-kept: the Ops status chips
 * `/pricing/add-ons/<slug>` (`src/functions/website/status.function.ts`, `applyAddOnStatuses`) are
 * the same record read at run time.
 */
export const OWNER_LIVE_SLUGS: readonly AddOnSlug[] = ADDON_SLUGS.filter(
  (s) => !comingId(s) && !NOT_CONFIGURED_SLUGS.includes(s),
);

/** The status chip key of an add-on page in the Ops status record. */
export const addOnChipKey = (slug: string): string => `/pricing/add-ons/${slug}`;

type RecordStatus = "live" | "beta_invite" | "coming";

/**
 * The launch state of an add-on on the site. Order: the price book's Coming first (an add-on off
 * sale, the Ads connector since 28 Nov, is Coming whatever a record says: the website service caps
 * its chip too); then an add-on production is not configured for (`NOT_CONFIGURED_SLUGS`, Coming
 * whatever a record says, ACA-2971); then the Ops status record (`record`, the chip of `addOnChipKey(slug)` when the
 * website endpoint answered); then the owner's Live list above; then the price book; then the
 * content file's own state.
 *
 * `config` is the environment whose configuration decides "not configured": production's for the
 * landing (the default, in every environment); the Apps store passes its own environment's
 * (`addOnStatus`, ACA-2971 lt5).
 */
export function statusOf(
  slug: AddOnSlug,
  fallback: "live" | "beta" | "coming",
  record?: RecordStatus | null,
  config: AddOnEnvConfig = PRODUCTION_ADD_ON_CONFIG,
): ShipStatus {
  if (comingId(slug)) return "coming";
  if (isAddOnNotConfigured(ADDON_OF[slug], config)) return "coming";
  if (record) return record === "live" ? "shipped" : record === "beta_invite" ? "beta" : "coming";
  if (OWNER_LIVE_SLUGS.includes(slug)) return "shipped";
  const id = ADDON_OF[slug];
  const state = id ? ADD_ONS[id].launchState : null;
  if (state === "live") return "shipped";
  if (state === "soon" || state === "after_launch") return "coming";
  // `unlisted` and add-ons the price book does not hold: the content file's own state.
  return fallback === "live" ? "shipped" : fallback;
}

/**
 * What decided the status: the owner's Live list, the price book, the production configuration
 * (`NOT_CONFIGURED_SLUGS`), or the content file.
 */
export function statusSource(
  slug: AddOnSlug,
): "site-record" | "price-book" | "production-config" | "content" {
  if (comingId(slug)) return "price-book";
  if (NOT_CONFIGURED_SLUGS.includes(slug)) return "production-config";
  if (OWNER_LIVE_SLUGS.includes(slug)) return "site-record";
  const id = ADDON_OF[slug];
  const state = id ? ADD_ONS[id].launchState : null;
  return state === "live" || state === "soon" || state === "after_launch"
    ? "price-book"
    : "content";
}

export interface AoCapsule {
  /** The big figure or word ("AED 79.00", "Included", "Free"). */
  lead: string;
  /** What follows it ("a month on Starter, AED 59.00 on Pro, with 5 employees"). */
  leadNote: string;
  /** The lines beside it. */
  lines: string[];
}

/** The price capsule of a page. */
export function capsuleOf(slug: AddOnSlug): AoCapsule {
  const id = ADDON_OF[slug];
  const unit = UNIT[slug];
  const coming = comingId(slug);
  // Off sale: no amount and nothing to buy, only what it will need.
  if (coming)
    return { lead: NOT_ON_SALE, leadNote: "", lines: [needsLine(coming, "Needs any plan")] };

  if (slug === "video-analysis") {
    const hours = ACADEMY_PLAN_IDS.map(
      (p: AcademyPlanId) => PLAN_CATALOGUE[p].allowances["video.footage_minutes"] / 60,
    );
    return {
      lead: price("meter.video.footage_minutes"),
      leadNote: "an hour of footage beyond your plan's allowance",
      lines: [
        `Or ${planValue("pack.video_10h.hours")} hours for ${price("pack.video_10h")}`,
        `Included each month: ${andList(
          ACADEMY_PLAN_IDS.map(
            (p: AcademyPlanId, i: number) =>
              `${planValue(`${p}.video_hours`)} hour${hours[i] === 1 ? "" : "s"} on ${NAME(p)}`,
          ),
        )}`,
        "Needs any plan",
      ],
    };
  }
  if (slug === "developer-api") {
    const d = ADD_ONS.developer_api;
    const inc = plansWhere("developer_api", "included").map((p: AcademyPlanId) => {
      const on = d.perPlan[p];
      return { p, q: on.kind === "included" ? (on.quantity ?? 0) : 0 };
    });
    const included = (p: AcademyPlanId) => planValue(`addon.developer_api.${p}.included`);
    return {
      lead: inc[0] ? included(inc[0].p) : "",
      leadNote: `requests a month included on ${inc
        .map((x, i) => (i === 0 ? `${NAME(x.p)}` : `${included(x.p)} on ${NAME(x.p)}`))
        .join(", ")}`,
      lines: [
        `Then ${price("meter.api.requests")} per ${planValue("meter.api.requests.per")} requests`,
        needsLine("developer_api", ""),
      ],
    };
  }
  if (slug === "sms-sender") {
    return {
      lead: "Free",
      leadNote: "to connect, on every plan",
      lines: ["Needs any plan", "Your own provider bills the texts, and we never count them"],
    };
  }
  if (slug === "e-signatures") {
    return {
      lead: "Included",
      leadNote: "on every plan, with no monthly price",
      lines: [
        ADD_ONS.e_signatures.fairUse ? `Fair use is ${ADD_ONS.e_signatures.fairUse}` : "",
        "Needs any plan",
      ].filter(Boolean),
    };
  }
  if (slug === "background-check") {
    return {
      lead: tok("background_checks", "starter", "unit"),
      leadNote: "a check, on every plan",
      lines: ["Billed per check, no monthly fee", "Needs any plan"],
    };
  }
  if (!id) {
    // A page with no price-book entry (none today): no amount and no plan it is included in.
    return { lead: NOT_ON_SALE, leadNote: "", lines: ["Needs any plan"] };
  }

  const sold = plansWhere(id, "price");
  const included = plansWhere(id, "included");
  const def = ADD_ONS[id];
  const lines: string[] = [];
  let lead = "";
  let leadNote = "";
  if (sold.length) {
    const first = sold[0]!;
    lead = tok(id, first);
    const sameAll = sold.every((p) => amountOn(id, p) === amountOn(id, first));
    const per = def.billing === "year" ? "a month" : "a month";
    leadNote = sameAll
      ? sold.length === ACADEMY_PLAN_IDS.length
        ? `${per}, on every plan`
        : `${per} on ${andList(sold.map(NAME))}`
      : `${per} on ${NAME(first)}, ${sold
          .slice(1)
          .map((p) => `${tok(id, p)} on ${NAME(p)}`)
          .join(", ")}`;
    if (def.billing === "year") leadNote += ", billed yearly";
    const incPlan = sold.find((p) => {
      const o = onPlan(id, p);
      return o.kind === "price" && o.includedUnits;
    });
    if (unit && incPlan)
      leadNote += `, with ${planValue(`addon.${id}.${incPlan}.included`)} ${unit.many}`;
  } else if (included.length) {
    lead = "Included";
    leadNote = `on ${andList(included.map(NAME))}`;
  }
  if (sold.length && included.length) {
    const qty = included.map((p) => {
      const on = onPlan(id, p);
      return on.kind === "included" && on.quantity
        ? `${NAME(p)} for ${planValue(`addon.${id}.${p}.included`)}`
        : NAME(p);
    });
    lines.push(`Included on ${andList(qty)}`);
  }
  const perUnitPlan = sold.find((p) => {
    const o = onPlan(id, p);
    return o.kind === "price" && o.perUnit;
  });
  if (unit && perUnitPlan)
    lines.push(`Then ${tok(id, perUnitPlan, "unit")} an ${unit.one} a month`);
  const setup = setupPlan(id);
  if (setup) lines.push(`Set-up ${tok(id, setup, "setup")} once`);
  const volume = volumePlan(id, sold);
  if (volume) lines.push(volumeLine(volume));
  // "Needs any plan" beside "Included on Business and Enterprise" reads as a contradiction
  // (ACA-2818): it is said only when no plan includes the add-on.
  const needs = needsLine(id, "Needs any plan");
  if (!(included.length && needs === "Needs any plan")) lines.push(needs);
  return { lead, leadNote, lines };
}

/* ─── the "Price by plan" table ─────────────────────────────────────────────────────────── */

function planCell(id: AddOnId, p: AcademyPlanId): AoPriceCell {
  const def = ADD_ONS[id];
  const on = onPlan(id, p);
  switch (on.kind) {
    case "included":
      return { text: "Included", kind: "yes" };
    case "price":
      return on.amount.AED === 0 && on.perUnit
        ? { text: `${tok(id, p, "unit")} a check`, kind: "price" }
        : { text: tok(id, p), kind: "price" };
    case "contract":
      return { text: "By contract", kind: "price" };
    case "not_sold":
      return def.freeSubstitute
        ? { text: "Free", kind: "yes" }
        : def.minimumPlan
          ? { text: `Needs ${NAME(def.minimumPlan)}`, kind: "no" }
          : { text: "Not sold", kind: "no" };
  }
}

const same = (text: string, kind?: AoPriceCell["kind"]): AoPriceCell[] =>
  ACADEMY_PLAN_IDS.map(() => ({ text, ...(kind ? { kind } : {}) }));

const ROW_PRICE = "Price, a month";

/** The table of a page: plans as columns, the price book's value for each plan in each cell. */
export function tableOf(slug: AddOnSlug): AoPriceTable {
  const id = ADDON_OF[slug];
  const coming = comingId(slug);
  const columns = ACADEMY_PLAN_IDS.map(NAME);
  const rows: AoPriceTable["rows"] = [];
  let caption = `${titleFor(slug)} price by plan, in ${CURRENCY} a month`;
  const note = "Prices exclude VAT; VAT is added where the law requires it.";

  if (coming) {
    // Off sale: no price on any plan, only which plans it will need.
    const min = ADD_ONS[coming].minimumPlan;
    rows.push({ label: ROW_PRICE, cells: same(NOT_ON_SALE, "no") });
    rows.push({
      label: "Needs",
      cells: same(!min || min === "starter" ? "Any plan" : `${NAME(min)} or higher`),
    });
  } else if (slug === "video-analysis") {
    caption = `${titleFor(slug)} price by plan, in ${CURRENCY} a month and an hour`;
    rows.push({ label: ROW_PRICE, cells: same("Included", "yes") });
    rows.push({
      label: "Footage hours included, a month",
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => ({
        text: planValue(`${p}.video_hours`),
        kind: "price" as const,
      })),
    });
    rows.push({
      label: "Each extra hour",
      cells: same(price("meter.video.footage_minutes"), "price"),
    });
    rows.push({
      label: `${planValue("pack.video_10h.hours", "Word")} hours at once (${planValue("pack.video_10h.videos")} matches)`,
      cells: same(price("pack.video_10h"), "price"),
    });
  } else if (slug === "developer-api") {
    rows.push({
      label: ROW_PRICE,
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => planCell("developer_api", p)),
    });
    rows.push({
      label: "Requests included, a month",
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => {
        const on = ADD_ONS.developer_api.perPlan[p];
        return on.kind === "included" && on.quantity
          ? { text: planValue(`addon.developer_api.${p}.included`), kind: "price" as const }
          : { text: "None", kind: "no" as const };
      }),
    });
    rows.push({
      label: `Each ${planValue("meter.api.requests.per")} requests beyond that`,
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) =>
        ADD_ONS.developer_api.perPlan[p].kind === "included"
          ? { text: price("meter.api.requests"), kind: "price" as const }
          : { text: "Needs Business", kind: "no" as const },
      ),
    });
  } else if (slug === "sms-sender") {
    rows.push({ label: "Price to connect", cells: same("Free", "yes") });
    rows.push({ label: "Billed by", cells: same("Your own provider") });
    rows.push({ label: "Needs", cells: same("Any plan") });
  } else if (slug === "e-signatures") {
    rows.push({ label: ROW_PRICE, cells: same("Included", "yes") });
    rows.push({ label: "Envelopes, fair use a month", cells: same("500", "price") });
    rows.push({ label: "Needs", cells: same("Any plan") });
  } else if (slug === "background-check") {
    rows.push({
      label: "Price, a check",
      cells: same(tok("background_checks", "starter", "unit"), "price"),
    });
    rows.push({ label: "Monthly fee", cells: same("None") });
    rows.push({ label: "Needs", cells: same("Any plan") });
  } else if (!id) {
    // A page with no price-book entry (none today): no amount and no plan it is included in.
    rows.push({ label: ROW_PRICE, cells: same(NOT_ON_SALE, "no") });
    rows.push({ label: "Needs", cells: same("Any plan") });
  } else {
    const def = ADD_ONS[id];
    rows.push({
      label: ROW_PRICE,
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => planCell(id, p)),
    });
    const unit = UNIT[slug];
    const hasUnits = ACADEMY_PLAN_IDS.some((p: AcademyPlanId) => {
      const on = onPlan(id, p);
      return (on.kind === "included" && on.quantity) || (on.kind === "price" && on.includedUnits);
    });
    if (unit && hasUnits) {
      rows.push({
        label: `${unit.many[0]!.toUpperCase()}${unit.many.slice(1)} covered`,
        cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => {
          const on = onPlan(id, p);
          const q =
            on.kind === "included" ? on.quantity : on.kind === "price" ? on.includedUnits : 0;
          return { text: q ? n(q) : "None", kind: q ? ("price" as const) : ("no" as const) };
        }),
      });
      rows.push({
        label: `Each ${unit.one} beyond that, a month`,
        cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => {
          const on = onPlan(id, p);
          const per = on.kind === "included" || on.kind === "price" ? on.perUnit : undefined;
          return per
            ? { text: tok(id, p, "unit"), kind: "price" as const }
            : { text: "Not sold", kind: "no" as const };
        }),
      });
    }
    if (setupPlan(id))
      rows.push({
        label: "Set-up, once",
        cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => {
          const on = onPlan(id, p);
          return on.kind === "price" && on.setup
            ? { text: tok(id, p, "setup"), kind: "price" as const }
            : on.kind === "included"
              ? { text: "Included", kind: "yes" as const }
              : { text: "Not sold", kind: "no" as const };
        }),
      });
    if (def.billing === "year") rows.push({ label: "Billed", cells: same("Yearly") });
    rows.push({
      label: "How you get it",
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => {
        const k = onPlan(id, p).kind;
        return {
          text:
            k === "price"
              ? "Add-on"
              : k === "included"
                ? "In the plan"
                : k === "contract"
                  ? "By contract"
                  : "Not sold",
        };
      }),
    });
  }
  // The table's one line on a lower price on a higher plan, the same words as the capsule's.
  const volume = id && !coming ? volumePlan(id, plansWhere(id, "price")) : null;
  return {
    caption,
    corner: `Prices in ${CURRENCY}`,
    columns,
    rows,
    note: volume ? `${note} ${volumeLine(volume)}.` : note,
  };
}

const TITLES: Partial<Record<AddOnSlug, string>> = {
  "own-domain": "Your own domain",
  "white-label": "White label",
  "email-sender": "Own email sender",
  "whatsapp-number": "Own WhatsApp number",
  "sms-sender": "Own SMS sender name",
  "store-app": "Branded store app",
  "video-analysis": "Video analysis",
  "payroll-wps": "Payroll and WPS",
  "e-signatures": "E-signatures",
  "developer-api": "Developer API",
  "live-streaming": "Live streaming",
  "ads-connector": "Ads connector",
  "background-check": "Background check",
  "showcase-studio": "Showcase studio",
  shop: "Shop",
  workforce: "Workforce",
};
export const titleFor = (slug: AddOnSlug): string => TITLES[slug] ?? slug;

/**
 * The price keys a page's own words may quote, by their AED amount in minor units: what the
 * generator uses to turn an amount in the design lane's words into a token. A value that two keys
 * share (nothing today) is left out, so it is never guessed.
 */
export function tokenKeysOf(slug: AddOnSlug): Map<number, string> {
  const found = new Map<number, string[]>();
  const add = (aed: number | undefined, key: string) => {
    if (aed === undefined) return;
    found.set(aed, [...(found.get(aed) ?? []), key]);
  };
  const id = ADDON_OF[slug];
  if (id) {
    for (const p of ACADEMY_PLAN_IDS) {
      const on = ADD_ONS[id].perPlan[p];
      if (on.kind === "price") {
        add(on.amount.AED, `addon.${id}.${p}`);
        add(on.setup?.AED, `addon.${id}.${p}.setup`);
      }
      if ((on.kind === "price" || on.kind === "included") && on.perUnit)
        add(on.perUnit.AED, `addon.${id}.${p}.unit`);
    }
  }
  if (slug === "video-analysis") {
    add(METERS["video.footage_minutes"].overage?.AED, "meter.video.footage_minutes");
    add(VIDEO_PACKS.video_10h.prices.AED, "pack.video_10h");
  }
  if (slug === "developer-api") add(METERS["api.requests"].overage?.AED, "meter.api.requests");
  // One key per value: the first plan's key stands for the same amount on the other plans.
  const out = new Map<number, string>();
  for (const [aed, keys] of found) {
    const meaningful = [
      ...new Set(keys.map((k) => k.replace(/\.(starter|pro|business|enterprise)/, ""))),
    ];
    if (meaningful.length === 1) out.set(aed, keys[0]!);
  }
  return out;
}
