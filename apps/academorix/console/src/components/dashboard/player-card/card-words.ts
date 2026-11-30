import type { useT } from "@/components/i18n/i18n";
import type { PictogramName } from "@academorix/brand/pictograms";
import {
  RATING_TIER_BANDS,
  type SpecialCardBadge,
  type SpecialCardKind,
  type Tier,
} from "@academorix/domain";

type T = ReturnType<typeof useT>;

/*
 * The card's own words in the person's language. A kind or tier a newer server adds reads as a
 * translated generic word, never the domain's English source or a humanised code.
 */

/** "Bronze", "Silver", "Gold", "Elite" (the domain's `diamond`). */
export const tierName = (t: T, tier: Tier): string =>
  t.dynamic(`mobile.domain.playerTier.${tier}`, t("console.playerCard.tier.other"));

export const specialLabel = (t: T, kind: SpecialCardKind): string =>
  t.dynamic(`mobile.domain.specialCard.${kind}`, t("console.playerCard.special.other"));

/** What the coach is asked for in the title ("Which match?"). */
export const specialPrompt = (t: T, kind: SpecialCardKind): string =>
  t.dynamic(`mobile.domain.specialPrompt.${kind}`, t("console.playerCard.special.promptOther"));

/** The badge text on the card face and in the rail: "Player of the Match · vs Al Riffa". */
export const specialLine = (t: T, s: Pick<SpecialCardBadge, "kind" | "title">): string =>
  s.title ? `${specialLabel(t, s.kind)} · ${s.title}` : specialLabel(t, s.kind);

/** A brand pictogram for each special card kind (the award sheet and the rail). */
export const SPECIAL_PICTOGRAM: Record<SpecialCardKind, PictogramName> = {
  player_of_match: "schedule",
  most_improved: "next",
  tournament: "programme-elite",
  graduate: "exam",
};

/** The overall range of each tier on the rating scale ("65–74", "85+" = `max` null), from the domain's bands. */
export function tierRanges(): Record<Tier, { min: number; max: number | null }> {
  const asc = [...RATING_TIER_BANDS].sort((a, b) => a.min - b.min);
  return Object.fromEntries(
    asc.map((b, i) => [b.tier, { min: b.min, max: asc[i + 1] ? asc[i + 1]!.min - 1 : null }]),
  ) as Record<Tier, { min: number; max: number | null }>;
}
