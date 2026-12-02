/**
 * The add-ons' Live / Coming state as the Ops status record says it. An add-on page's state is
 * built into its document from the price book and the owner's Live list (`statusOf` in
 * `docs/land/addons-prices.constant.ts`); the website endpoint's status chip `/pricing/add-ons/<slug>`
 * (`GET /website/public/status`) wins over that when it answers, so Ops can change what a page says
 * without a release. No answer, or no chip for the add-on: the document stays as built.
 *
 * Pure (no fetch, no app imports) so a test can load it; `src/functions/website/status.function.ts` fetches the chips
 * and calls it. Only `/pricing...` documents are touched: the add-on pages, the add-ons hub and the
 * pricing page, in the places they draw an add-on's chip: the page hero (`status`, with its
 * "Tell me when it is ready" words), the related cards, and the pricing cards.
 */
import {
  ADDON_SLUGS,
  addOnChipKey,
  statusOf,
  type AddOnSlug,
} from "./docs/land/addons-prices.constant";

type Chip = "live" | "beta_invite" | "coming";
type Chips = ReadonlyMap<string, Chip>;
type Obj = Record<string, unknown>;

/** The pricing cards' ids (`ADD_ON_FACTS` in `docs/land/pricing.constant.ts`) and the page each leads to. */
const CARD_SLUG: Readonly<Record<string, AddOnSlug>> = {
  own_domain: "own-domain",
  white_label: "white-label",
  email_sender: "email-sender",
  whatsapp_number: "whatsapp-number",
  "sms-sender": "sms-sender",
  branded_app: "store-app",
  "video-analysis": "video-analysis",
  payroll: "payroll-wps",
  e_signatures: "e-signatures",
  developer_api: "developer-api",
  live_streaming: "live-streaming",
  ads_connector: "ads-connector",
  background_checks: "background-check",
  showcase: "showcase-studio",
  shop: "shop",
  // The card id is the price book's (`operations`); the page is Workforce (owner, 16 Nov, D2).
  operations: "workforce",
};

const isSlug = (v: unknown): v is AddOnSlug =>
  typeof v === "string" && (ADDON_SLUGS as readonly string[]).includes(v);

/** True for the documents this overlay may change. */
export const isAddOnDoc = (doc: unknown): boolean =>
  typeof doc === "object" &&
  doc !== null &&
  typeof (doc as Obj).path === "string" &&
  ((doc as Obj).path as string).startsWith("/pricing");

function retag(o: Obj, chips: Chips): Obj {
  // A page hero or a related card: `slug` is an add-on and `status` is its chip.
  if (isSlug(o.slug) && typeof o.status === "string" && ("capsule" in o || "needs" in o)) {
    const chip = chips.get(addOnChipKey(o.slug));
    if (!chip) return o;
    const status = statusOf(o.slug, "coming", chip);
    if (status === o.status) return o;
    const next: Obj = { ...o, status };
    // A Live page has no "tell me when it is ready" and no coming note.
    if (status !== "coming") {
      delete next.notify;
      delete next.comingNote;
    }
    return next;
  }
  // A pricing card: no `status` means Live.
  const slug = typeof o.id === "string" ? CARD_SLUG[o.id] : undefined;
  if (slug && Array.isArray(o.facts)) {
    const chip = chips.get(addOnChipKey(slug));
    if (!chip) return o;
    const status = statusOf(slug, "coming", chip);
    if ((status === "shipped" && o.status === undefined) || status === o.status) return o;
    const { status: _old, ...rest } = o;
    return status === "shipped" ? rest : { ...rest, status };
  }
  return o;
}

function walk(v: unknown, chips: Chips): unknown {
  if (Array.isArray(v)) {
    let changed = false;
    const out = v.map((x) => {
      const y = walk(x, chips);
      if (y !== x) changed = true;
      return y;
    });
    return changed ? out : v;
  }
  if (v && typeof v === "object") {
    const o = v as Obj;
    let next = o;
    for (const k of Object.keys(o)) {
      const y = walk(o[k], chips);
      if (y !== o[k]) {
        if (next === o) next = { ...o };
        next[k] = y;
      }
    }
    return retag(next, chips);
  }
  return v;
}

/** The document with each add-on chip the record answers for; the same object when nothing differs. */
export function applyAddOnStatuses<T>(doc: T, chips: Chips | null): T {
  if (!chips || chips.size === 0 || !isAddOnDoc(doc)) return doc;
  return walk(doc, chips) as T;
}
