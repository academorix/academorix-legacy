/**
 * Whether a part of a capability page is on sale today, read from the catalogues the add-on store
 * reads (landing round 7b, CTO 28 Nov: product truth). One table for the page and for its product
 * bar topics, so a Coming chip is never typed by hand and a part that is not live never reads Live.
 *
 * Sources, in the order a part is checked:
 * - `notBuilt`: neither catalogue holds the part and the product's code has none of it. Coming,
 *   never Live; the reason says what is missing, so the line is removed when the code lands.
 * - `addOn`: an add-on of the price book (`ADD_ONS[id].launchState`, read by `isAddOnComing`, the
 *   same rule as the pricing page, the add-on pages, Ops and the console store). Coming while the
 *   add-on is.
 * - `providers`: provider connections of the integrations directory
 *   (components/land/sections/integrations/catalogue.ts, itself read from `INTEGRATIONS` and the
 *   price book). Coming while every named provider is.
 *
 * A check passes copies of the catalogues (`Catalogues`) to prove a flipped launch state flips the
 * chip (scripts/land-round7b.test.mjs); the site always reads the code catalogues.
 */
import type { AvailabilityBook } from "@academorix/domain";

import {
  INTEGRATION_DIRECTORY,
  type IntegrationEntry,
  type IntegrationStatus,
} from "../../components/land/sections/integrations/catalogue";
import { ADD_ONS, isAddOnComing, type AddOnId } from "./plan-facts";

/** Where a part's state is read. At least one of the three is set. */
export interface PartSource {
  /** An add-on of the price book: Coming while `isAddOnComing` says so. */
  addOn?: AddOnId;
  /** Providers of the integrations directory, by name: Coming while every one of them is. */
  providers?: readonly string[];
  /** In no catalogue and not in the code: Coming, never Live. Says what is missing. */
  notBuilt?: string;
}

/** The catalogues a part is read from: the price book and the integrations directory. */
export interface Catalogues {
  addOns: AvailabilityBook;
  directory: readonly Pick<IntegrationEntry, "name" | "status" | "category" | "price">[];
}

/** The catalogues in the code: what every page and bar reads. */
export const CODE_CATALOGUES: Catalogues = { addOns: ADD_ONS, directory: INTEGRATION_DIRECTORY };

/** The Marketing page's parts, by anchor (shared by its product bar topics and its checklist rows). */
const MARKETING_PARTS = {
  // Posting and numbers go through the ad and social providers, all connections of the Ads
  // connector (the integrations directory files Meta and TikTok under it).
  social: { addOn: "ads_connector", providers: ["Meta", "TikTok"] },
  ads: { addOn: "ads_connector" },
  "website-analytics": {
    notBuilt:
      "no visit counting for an academy's own site in the code (services/comms/marketing counts campaign results only)",
  },
} satisfies Readonly<Record<string, PartSource>>;

/**
 * The parts of each capability page that a catalogue decides, by page path and then by the part's
 * anchor (the product bar topic id of the same name).
 */
export const PAGE_PARTS: Readonly<Record<string, Readonly<Record<string, PartSource>>>> = {
  "/product/marketing": MARKETING_PARTS,
};

/**
 * The checklist rows of each capability page that a catalogue decides, by page path and then by
 * the row's words (round 7b, CTO ruling 2 of 28 Nov). A row of a page part reads that part; a row
 * the code does not back reads `notBuilt`. A chip on a row that is not here is a hand-written chip,
 * which scripts/land-round7b.test.mjs fails.
 */
export const CHECKLIST_ROWS: Readonly<Record<string, Readonly<Record<string, PartSource>>>> = {
  "/product/marketing": {
    "Posting to your social channels from Academorix": MARKETING_PARTS.social,
    "The Ads app and hashed audiences": MARKETING_PARTS.ads,
    "Website and sign-up analytics": MARKETING_PARTS["website-analytics"],
    "Reviews inbox and reply drafts": {
      notBuilt:
        "no service reads or answers an academy's reviews (no reviews inbox and no reply drafts in services/)",
    },
    "Search visibility": {
      notBuilt:
        "no service works on an academy's search listing or ranking (nothing in services/ for it)",
    },
  },
};

/** A provider's state in a directory; a name the directory does not hold is a mistake and throws. */
export function providerStatus(name: string, cat: Catalogues = CODE_CATALOGUES): IntegrationStatus {
  const entry = cat.directory.find((e) => e.name === name);
  if (!entry) {
    throw new Error(
      `"${name}" is not in the integration catalogue (components/land/sections/integrations/catalogue.ts)`,
    );
  }
  return entry.status;
}

/**
 * The ad providers of a directory, in its order: its `ads` entries that are connections of the Ads
 * part's add-on of the price book (`ads_connector`). The Marketing page's "Works with" tiles are
 * these and no others (round 7b, CTO ruling 1 of 28 Nov: no hand-written partners).
 */
export function adsProviders(cat: Catalogues = CODE_CATALOGUES): string[] {
  const addOn = MARKETING_PARTS.ads.addOn;
  return cat.directory
    .filter((e) => e.category === "ads" && e.price.kind === "addOn" && e.price.addOn === addOn)
    .map((e) => e.name);
}

/** True while the part is not on sale. */
export function partComing(source: PartSource, cat: Catalogues = CODE_CATALOGUES): boolean {
  if (source.notBuilt) return true;
  if (source.addOn && isAddOnComing(source.addOn, cat.addOns)) return true;
  const providers = source.providers ?? [];
  return providers.length > 0 && providers.every((n) => providerStatus(n, cat) === "coming");
}

/** A page's part by its anchor; an anchor the table does not hold throws. */
export function pagePart(path: string, id: string): PartSource {
  const source = PAGE_PARTS[path]?.[id];
  if (!source)
    throw new Error(`no part "${id}" of ${path} in PAGE_PARTS (lib/marketing/part-state.ts)`);
  return source;
}

/** The status field of a page's part: `{ status: "coming" }` while it is not on sale, else nothing. */
export function partChip(
  path: string,
  id: string,
  cat: Catalogues = CODE_CATALOGUES,
): { status?: "coming" } {
  return partComing(pagePart(path, id), cat) ? { status: "coming" } : {};
}

/**
 * A checklist row of a page: its words, with the Coming chip while the row's source in
 * `CHECKLIST_ROWS` is not on sale. A row the table does not hold has no chip (it is live).
 */
export function checkRow(
  path: string,
  text: string,
  cat: Catalogues = CODE_CATALOGUES,
): { text: string; status?: "coming" } {
  const source = CHECKLIST_ROWS[path]?.[text];
  return source && partComing(source, cat) ? { text, status: "coming" } : { text };
}

/**
 * A product bar topic's Coming flag: from the page's part of the same id when the table holds one,
 * else the bar's own flag.
 */
export function topicComing(
  path: string,
  topic: { id?: string; coming?: boolean },
  cat: Catalogues = CODE_CATALOGUES,
): boolean | undefined {
  const source = topic.id ? PAGE_PARTS[path]?.[topic.id] : undefined;
  return source ? partComing(source, cat) : topic.coming;
}
