import { isSiteImageKey } from "@academorix/domain";

/*
 * The picture key a Boost draft names (ACA-1521 b1, ACA-2630). Pure. An advert's picture is a
 * picture of the academy's media: an `img_…` site image key. The rule, checked before any lookup:
 *
 *   absent, null or ""             no picture
 *   a well-formed `img_…` key      looked up next; not in this academy's media → picture_missing
 *   anything else                  invalid input: not a string, malformed, or another kind of id
 *                                  (a staff photo `stf_…`, an athlete `ath_…`), never looked up
 */

/** What a draft's `imageKey` is, before any lookup. */
export type BoostImageKeyInput =
  | { kind: "none" }
  | { kind: "key"; key: string }
  | { kind: "invalid" };

/**
 * Classify a draft's `imageKey` as no picture, a media picture key to look up, or invalid input.
 *
 * @param v - The value the client sent as `meta.imageKey`.
 * @returns `none`, `key` (a well-formed `img_…` key) or `invalid`.
 */
export function boostImageKeyOf(v: unknown): BoostImageKeyInput {
  if (v === undefined || v === null || v === "") return { kind: "none" };
  if (isSiteImageKey(v) && v.startsWith("img_")) return { kind: "key", key: v };
  return { kind: "invalid" };
}
