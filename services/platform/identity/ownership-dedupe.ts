import { tryFromPublicId } from "@academorix/db";

/*
 * ACA-2774: what an ownership change's dedupe names (ownership-change.ts). Pure, so the pairing of
 * an event with what raised it is tested on its own (ownership-dedupe.test.ts).
 *
 *   a transfer (`otr_…`)                      offered, handed_over, received
 *   an owner grant given (`<grant id>:given`)  received (the person), owners_changed (the others)
 *   an owner grant removed (`…:revoked`)       removed (the person), owners_changed (the others)
 *
 * Anything else is refused, so a caller can't raise a "removed" mail for a transfer or a "received"
 * mail for a removal.
 */

/** The events an owner grant raises (a transfer raises offered, handed_over and received). */
const GRANT_EVENTS: ReadonlySet<string> = new Set(["received", "removed", "owners_changed"]);

/** What an ownership change's dedupe names, or null when it doesn't fit the event. */
export type OwnershipAbout = { transfer: string } | { grant: string; change: "given" | "revoked" };

/** Pure: what a dedupe names, or null when it is neither a transfer nor an owner grant's change. */
export function ownershipDedupe(dedupe: string, event: string): OwnershipAbout | null {
  if (tryFromPublicId("ownershipTransfer", dedupe))
    return event === "offered" || event === "handed_over" || event === "received"
      ? { transfer: dedupe }
      : null;
  const m = /^([^:]+):(given|revoked)$/.exec(dedupe);
  const grant = m?.[1];
  const change = m?.[2];
  if (!grant || (change !== "given" && change !== "revoked") || !GRANT_EVENTS.has(event))
    return null;
  if (!tryFromPublicId("grant", grant)) return null;
  // A given grant tells "received", a removed one "removed"; both tell the other owners.
  if ((event === "received" && change !== "given") || (event === "removed" && change !== "revoked"))
    return null;
  return { grant, change };
}
