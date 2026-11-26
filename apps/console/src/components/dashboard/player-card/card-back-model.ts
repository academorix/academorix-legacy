import type { PlayerCardView } from "@academorix/domain";

/** One line on the back of a card: a label and the value already formatted for the face. */
export interface CardBackRow {
  key: string;
  label: string;
  value: string;
}

const DASH = "—";

/**
 * What the back of a player card shows, from the same view model as the front: every stat the
 * layout holds (the front may show only some), then the chips (position, foot, stroke…). A card
 * built with hidden numbers has none on the model, so the back has none either.
 */
export function cardBackRows(card: PlayerCardView): readonly CardBackRow[] {
  const stat = (s: { key: string; label: string; display: string }): CardBackRow => ({
    key: s.key,
    label: s.label,
    value: s.display || DASH,
  });
  switch (card.layout) {
    case "rating":
    case "ladder":
      return card.stats.map(stat);
    case "statLine":
      return [...card.skills.map(stat), ...card.line.map(stat)];
    case "belt":
      return card.techniques.map(stat);
    case "level":
      return card.apparatus.map(stat);
    case "lane":
    case "pbBoard":
      return card.events.map(stat);
  }
}

/** Chips shown under the rows: the card's own `meta`, plus the age group it is rated against. */
export function cardBackFacts(
  card: PlayerCardView,
): readonly { key: string; label: string; value: string }[] {
  return card.meta.map((m) => ({ key: m.key, label: m.label, value: m.value }));
}
