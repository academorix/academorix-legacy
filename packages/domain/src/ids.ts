/**
 * Public, prefixed identifiers. Internal UUIDs never reach a client; every id a
 * screen sees carries its kind so a mismatched id is rejected before any lookup.
 */
export const ID_PREFIX = {
  tenant: "ten",
  scope: "scp",
  region: "reg",
  season: "sea",
  window: "win",
  ageRule: "agr",
  team: "tea",
  athlete: "ath",
  enrollment: "enr",
  user: "usr",
  staff: "stf",
  event: "evt",
  membership: "mem",
  plan: "pln",
  invoice: "inv",
  payment: "pay",
  announcement: "ann",
  notification: "ntf",
  delivery: "dlv",
  person: "per",
  document: "doc",
  transfer: "trf",
  /** A recurring session series (RFC 5545 RRULE). */
  series: "ser",
  /** A bookable resource: venue, court, pitch, pool, lane or coach. */
  resource: "res",
  /** A revocable ICS subscription feed. */
  calendarFeed: "cal",
  /** A staff member's Google / Microsoft calendar link (free/busy + push). */
  calendarLink: "ccl",
  /** A term break or public holiday in a season calendar. */
  calendarBreak: "brk",
  /** The paying customer above tenants (Shopify-style Organization). */
  account: "acc",
  /** A legal business entity that issues invoices. */
  entity: "ent",
  /** A link to an external provider account (Footbar wearable, …). */
  connection: "xcn",
  /** One activity imported from a wearable. */
  wearableSession: "wrs",
  /** A measured-data PlayerCard suggestion awaiting coach review. */
  suggestion: "sug",
  /** A recorded data-sharing consent (e.g. "Share Footbar data with <academy>"). */
  dataConsent: "dcs",
  /** A coach-confirmed paid EPTS fetch. */
  eptsRequest: "ept",
  /** Coach Studio: a tactics board / drill diagram. */
  board: "brd",
  /** Coach Studio: a drill in the drill library. */
  drill: "drl",
  /** Coach Studio: a session plan (warm-up → drills → game → cool-down). */
  sessionPlan: "spl",
  /** Coach Studio: a match-day lineup + bench. */
  lineup: "lnp",
} as const;

export type IdKind = keyof typeof ID_PREFIX;

/** A branded public id, e.g. `Id<"athlete">` is `ath_…`. */
export type Id<K extends IdKind> = `${(typeof ID_PREFIX)[K]}_${string}` & { readonly __kind?: K };

export function isId<K extends IdKind>(kind: K, value: string): value is Id<K> {
  return value.startsWith(`${ID_PREFIX[kind]}_`) && value.length > ID_PREFIX[kind].length + 1;
}

export function parseId<K extends IdKind>(kind: K, value: string): Id<K> {
  if (!isId(kind, value))
    throw new Error(`Expected a ${kind} id (${ID_PREFIX[kind]}_…), got "${value}"`);
  return value;
}

/** ISO-8601 timestamp (UTC). */
export type Iso = string;
/** Calendar date, `YYYY-MM-DD`. */
export type IsoDate = string;
