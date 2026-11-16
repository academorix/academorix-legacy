/**
 * What an add-on page says about money and about whether it can be had today: the price capsule,
 * the "Price by plan" table and the status, all read from the price book (`@academorix/domain`
 * `ADD_ONS`, `PLAN_CATALOGUE`, `METERS`, `VIDEO_PACKS`) and formatted from integer minor units. The
 * design lane's content files carry price lines too; they are never copied: the generator
 * (`scripts/land-addons-docs.mjs`) compares them with what this file says and writes the
 * differences to `scripts/land-addons-price-report.json`.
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
  currencyExponent,
  type AcademyPlanId,
  type AddOnId,
} from "@academorix/domain";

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
  "operations",
] as const;
export type AddOnSlug = (typeof ADDON_SLUGS)[number];

/** The price-book entry behind a page (null: the page's add-on is not in the price book). */
export const ADDON_OF: Readonly<Record<AddOnSlug, AddOnId | null>> = {
  "own-domain": "own_domain",
  "white-label": "white_label",
  "email-sender": "email_sender",
  "whatsapp-number": "whatsapp_number",
  "sms-sender": "sms_sender_ae",
  "store-app": "branded_app",
  "video-analysis": null,
  "payroll-wps": "payroll",
  "e-signatures": "e_signatures",
  "developer-api": "developer_api",
  "live-streaming": "live_streaming",
  "ads-connector": "ads_connector",
  "background-check": "background_checks",
  "showcase-studio": null,
  shop: null,
  operations: null,
};

/* ─── formatting ────────────────────────────────────────────────────────────────────────── */

/** "AED 29.00": the currency code and every decimal it is charged in (PAGE-TYPES 16, 22). */
export function aed(minor: number): string {
  const exp = currencyExponent("AED");
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "AED",
    currencyDisplay: "code",
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  })
    .format(minor / 10 ** exp)
    .replace(/ /g, " ");
}

const n = (v: number) => new Intl.NumberFormat("en-US").format(v);
const NAME = (p: AcademyPlanId) => ACADEMY_PLANS[p].name;
const andList = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const AT_CHECKOUT = "Price shown at checkout";

/* ─── what the price book says about one add-on ─────────────────────────────────────────── */

const plansWhere = (id: AddOnId, kind: "included" | "price" | "not_sold" | "contract") =>
  ACADEMY_PLAN_IDS.filter((p: AcademyPlanId) => ADD_ONS[id].perPlan[p].kind === kind);

const amountOn = (id: AddOnId, p: AcademyPlanId): number | null => {
  const on = ADD_ONS[id].perPlan[p];
  return on.kind === "price" ? on.amount.AED : null;
};

const setupOn = (id: AddOnId): number | null => {
  for (const p of ACADEMY_PLAN_IDS) {
    const on = ADD_ONS[id].perPlan[p];
    if (on.kind === "price" && on.setup) return on.setup.AED;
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
 * Add-ons the owner said are Live (2026-11-16: "the release will contain them and the price book
 * must say so"): own domain, payroll and WPS, Shop, Operations. The price book (`launchState`
 * "soon") is the build lane's and is not edited here, so the site's own status record carries the
 * decision: this list is its build-time copy, and the Ops status chips `/pricing/add-ons/<slug>`
 * (seeded Live by `services/platform/website/migrations/5_*`) are the same record read at run time
 * (`lib/website/status.ts`, `applyAddOnStatuses`). Delete a slug here once the price book says
 * `live` for it: the two then agree on their own.
 */
export const OWNER_LIVE_SLUGS: readonly AddOnSlug[] = [
  "own-domain",
  "payroll-wps",
  "shop",
  "operations",
];

/** The status chip key of an add-on page in the Ops status record. */
export const addOnChipKey = (slug: string): string => `/pricing/add-ons/${slug}`;

type RecordStatus = "live" | "beta_invite" | "coming";

/**
 * The launch state of an add-on on the site. Order: the Ops status record (`record`, the chip of
 * `addOnChipKey(slug)` when the website endpoint answered) wins; then the owner's Live list above;
 * then the price book; then the content file's own state.
 */
export function statusOf(
  slug: AddOnSlug,
  fallback: "live" | "beta" | "coming",
  record?: RecordStatus | null,
): ShipStatus {
  if (record) return record === "live" ? "shipped" : record === "beta_invite" ? "beta" : "coming";
  if (OWNER_LIVE_SLUGS.includes(slug)) return "shipped";
  const id = ADDON_OF[slug];
  const state = id ? ADD_ONS[id].launchState : null;
  if (state === "live") return "shipped";
  if (state === "soon" || state === "after_launch") return "coming";
  // `unlisted` and add-ons the price book does not hold: the content file's own state.
  return fallback === "live" ? "shipped" : fallback;
}

/** What decided the status: the owner's Live list, the price book, or the content file. */
export function statusSource(slug: AddOnSlug): "site-record" | "price-book" | "content" {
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

  if (slug === "video-analysis") {
    const hours = ACADEMY_PLAN_IDS.map(
      (p: AcademyPlanId) => PLAN_CATALOGUE[p].allowances["video.footage_minutes"] / 60,
    );
    const m = METERS["video.footage_minutes"];
    const pack = VIDEO_PACKS.video_10h;
    return {
      lead: aed(m.overage?.AED ?? 0),
      leadNote: "an hour of footage beyond your plan's allowance",
      lines: [
        `Or ${pack.footageHours} hours for ${aed(pack.prices.AED ?? 0)}`,
        `Included each month: ${andList(
          ACADEMY_PLAN_IDS.map(
            (p: AcademyPlanId, i: number) =>
              `${n(hours[i] ?? 0)} hour${hours[i] === 1 ? "" : "s"} on ${NAME(p)}`,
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
    const m = METERS["api.requests"];
    return {
      lead: n(inc[0]?.q ?? 0),
      leadNote: `requests a month included on ${inc
        .map((x, i) => (i === 0 ? `${NAME(x.p)}` : `${n(x.q)} on ${NAME(x.p)}`))
        .join(", ")}`,
      lines: [
        `Then ${aed(m.overage?.AED ?? 0)} per ${n(m.per)} requests`,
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
    const per = ADD_ONS.background_checks.perPlan.starter;
    const amount = per.kind === "price" ? (per.perUnit?.AED ?? 0) : 0;
    return {
      lead: aed(amount),
      leadNote: "a check, on every plan",
      lines: ["Billed per check, no monthly fee", "Needs any plan"],
    };
  }
  if (!id) {
    // Showcase, Shop and Operations: the price book does not price them yet. As the pricing page
    // has it, Shop and Operations are included on Business and Enterprise.
    return {
      lead: AT_CHECKOUT,
      leadNote: "",
      lines: [
        ...(slug === "showcase-studio" ? [] : ["Included on Business and Enterprise"]),
        "Needs any plan",
      ],
    };
  }

  const sold = plansWhere(id, "price");
  const included = plansWhere(id, "included");
  const def = ADD_ONS[id];
  const lines: string[] = [];
  let lead = "";
  let leadNote = "";
  if (sold.length) {
    const first = sold[0]!;
    lead = aed(amountOn(id, first)!);
    const sameAll = sold.every((p) => amountOn(id, p) === amountOn(id, first));
    const per = def.billing === "year" ? "a month" : "a month";
    leadNote = sameAll
      ? sold.length === ACADEMY_PLAN_IDS.length
        ? `${per}, on every plan`
        : `${per} on ${andList(sold.map(NAME))}`
      : `${per} on ${NAME(first)}, ${sold
          .slice(1)
          .map((p) => `${aed(amountOn(id, p)!)} on ${NAME(p)}`)
          .join(", ")}`;
    if (def.billing === "year") leadNote += ", billed yearly";
    const inc = sold.map((p) => def.perPlan[p]).find((o) => o.kind === "price" && o.includedUnits);
    if (unit && inc && inc.kind === "price" && inc.includedUnits)
      leadNote += `, with ${inc.includedUnits} ${unit.many}`;
  } else if (included.length) {
    lead = "Included";
    leadNote = `on ${andList(included.map(NAME))}`;
  }
  if (sold.length && included.length) {
    const qty = included.map((p) => {
      const on = def.perPlan[p];
      return on.kind === "included" && on.quantity ? `${NAME(p)} for ${n(on.quantity)}` : NAME(p);
    });
    lines.push(`Included on ${andList(qty)}`);
  }
  const perUnit = sold.map((p) => def.perPlan[p]).find((o) => o.kind === "price" && o.perUnit);
  if (unit && perUnit && perUnit.kind === "price" && perUnit.perUnit)
    lines.push(`Then ${aed(perUnit.perUnit.AED)} an ${unit.one} a month`);
  const setup = setupOn(id);
  if (setup) lines.push(`Set-up ${aed(setup)} once`);
  lines.push(needsLine(id, "Needs any plan"));
  return { lead, leadNote, lines };
}

/* ─── the "Price by plan" table ─────────────────────────────────────────────────────────── */

function planCell(id: AddOnId, p: AcademyPlanId): AoPriceCell {
  const def = ADD_ONS[id];
  const on = def.perPlan[p];
  switch (on.kind) {
    case "included":
      return { text: "Included", kind: "yes" };
    case "price":
      return on.amount.AED === 0 && on.perUnit
        ? { text: `${aed(on.perUnit.AED)} a check`, kind: "price" }
        : { text: aed(on.amount.AED), kind: "price" };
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
  const columns = ACADEMY_PLAN_IDS.map(NAME);
  const rows: AoPriceTable["rows"] = [];
  let caption = `${titleFor(slug)} price by plan, in UAE dirhams a month`;
  const note = "No VAT charged on Academorix prices.";

  if (slug === "video-analysis") {
    const m = METERS["video.footage_minutes"];
    caption = `${titleFor(slug)} price by plan, in UAE dirhams a month and an hour`;
    rows.push({ label: ROW_PRICE, cells: same("Included", "yes") });
    rows.push({
      label: "Footage hours included, a month",
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => ({
        text: n(PLAN_CATALOGUE[p].allowances["video.footage_minutes"] / 60),
        kind: "price" as const,
      })),
    });
    rows.push({ label: "Each extra hour", cells: same(aed(m.overage?.AED ?? 0), "price") });
    rows.push({
      label: `Ten hours at once (${VIDEO_PACKS.video_10h.videos} matches)`,
      cells: same(aed(VIDEO_PACKS.video_10h.prices.AED ?? 0), "price"),
    });
  } else if (slug === "developer-api") {
    const m = METERS["api.requests"];
    rows.push({
      label: ROW_PRICE,
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => planCell("developer_api", p)),
    });
    rows.push({
      label: "Requests included, a month",
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => {
        const on = ADD_ONS.developer_api.perPlan[p];
        return on.kind === "included" && on.quantity
          ? { text: n(on.quantity), kind: "price" as const }
          : { text: "None", kind: "no" as const };
      }),
    });
    rows.push({
      label: `Each ${n(m.per)} requests beyond that`,
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) =>
        ADD_ONS.developer_api.perPlan[p].kind === "included"
          ? { text: aed(m.overage?.AED ?? 0), kind: "price" as const }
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
    const per = ADD_ONS.background_checks.perPlan.starter;
    const amount = per.kind === "price" ? (per.perUnit?.AED ?? 0) : 0;
    rows.push({ label: "Price, a check", cells: same(aed(amount), "price") });
    rows.push({ label: "Monthly fee", cells: same("None", "yes") });
    rows.push({ label: "Needs", cells: same("Any plan") });
  } else if (!id) {
    rows.push({
      label: ROW_PRICE,
      cells:
        slug === "showcase-studio"
          ? same(AT_CHECKOUT)
          : ACADEMY_PLAN_IDS.map((p: AcademyPlanId) =>
              p === "starter" || p === "pro"
                ? { text: AT_CHECKOUT }
                : { text: "Included", kind: "yes" as const },
            ),
    });
    rows.push({ label: "Needs", cells: same("Any plan") });
  } else {
    const def = ADD_ONS[id];
    rows.push({
      label: ROW_PRICE,
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => planCell(id, p)),
    });
    const unit = UNIT[slug];
    const hasUnits = ACADEMY_PLAN_IDS.some((p: AcademyPlanId) => {
      const on = def.perPlan[p];
      return (on.kind === "included" && on.quantity) || (on.kind === "price" && on.includedUnits);
    });
    if (unit && hasUnits) {
      rows.push({
        label: `${unit.many[0]!.toUpperCase()}${unit.many.slice(1)} covered`,
        cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => {
          const on = def.perPlan[p];
          const q =
            on.kind === "included" ? on.quantity : on.kind === "price" ? on.includedUnits : 0;
          return { text: q ? n(q) : "None", kind: q ? ("price" as const) : ("no" as const) };
        }),
      });
      rows.push({
        label: `Each ${unit.one} beyond that, a month`,
        cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => {
          const on = def.perPlan[p];
          const per = on.kind === "included" || on.kind === "price" ? on.perUnit : undefined;
          return per
            ? { text: aed(per.AED), kind: "price" as const }
            : { text: "Not sold", kind: "no" as const };
        }),
      });
    }
    const setup = setupOn(id);
    if (setup)
      rows.push({
        label: "Set-up, once",
        cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => {
          const on = def.perPlan[p];
          return on.kind === "price" && on.setup
            ? { text: aed(on.setup.AED), kind: "price" as const }
            : on.kind === "included"
              ? { text: "None", kind: "yes" as const }
              : { text: "Not sold", kind: "no" as const };
        }),
      });
    if (def.billing === "year") rows.push({ label: "Billed", cells: same("Yearly") });
    rows.push({
      label: "How you get it",
      cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => {
        const k = def.perPlan[p].kind;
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
  return { caption, corner: "Prices in UAE dirhams", columns, rows, note };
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
  operations: "Operations",
};
export const titleFor = (slug: AddOnSlug): string => TITLES[slug] ?? slug;

/** Every amount (AED x.xx) and whole number a page's price text may legitimately carry. */
export function knownAmounts(slug: AddOnSlug): Set<string> {
  const out = new Set<string>();
  const collect = (text: string) => {
    for (const m of text.matchAll(/(?:AED\s)?\d(?:[\d,]*\d)?(?:\.\d+)?/g))
      out.add(m[0]!.replace(/^AED\s/, ""));
  };
  const c = capsuleOf(slug);
  collect(c.lead);
  collect(c.leadNote);
  c.lines.forEach(collect);
  const t = tableOf(slug);
  t.rows.forEach((r) => r.cells.forEach((x) => collect(x.text)));
  return out;
}
