/*
 * What the back of a card lists: one row per rated thing, taken from the view model by its layout
 * (never by a sport's name). Pure, so a node test can read it. A bar is offered only for ratings
 * that have a ceiling; times and personal bests carry their own text instead.
 */
import type { CardStat, PlayerCardView } from "@academorix/domain";

export interface BackRow {
  key: string;
  label: string;
  /** The value as the card shows it ("84", "31.42", the dash for unrated). */
  display: string;
  /** "+2", "-1.18" or null when nothing changed. */
  change: string | null;
  /** 0 to 100 for a bar, or null when the row has no scale. */
  percent: number | null;
  /** The row is a new personal best or an improvement (the words say so, not a colour). */
  best: boolean;
}

function signed(delta: number | null): string | null {
  if (delta === null || delta === 0) return null;
  return delta > 0 ? `+${delta}` : String(delta);
}

function ofStat(s: CardStat, max = 99): BackRow {
  const top = s.total ?? max;
  return {
    key: s.key,
    label: s.label,
    display: s.display,
    change: signed(s.delta),
    percent: s.value === null ? 0 : Math.max(0, Math.min(100, Math.round((s.value / top) * 100))),
    best: false,
  };
}

export function backRows(card: PlayerCardView): BackRow[] {
  switch (card.layout) {
    case "rating":
    case "ladder":
      return card.stats.map((s) => ofStat(s));
    case "statLine":
      return card.skills.map((s) => ofStat(s));
    case "belt":
      return card.techniques.map((s) => ofStat(s));
    case "level":
      return card.apparatus.map((s) => ofStat(s));
    case "lane":
      return card.events.map((e) => ({
        key: e.key,
        label: e.label,
        display: e.display,
        change: e.deltaDisplay || null,
        percent: null,
        best: e.isNewPb,
      }));
    case "pbBoard":
      return card.events.map((e) => ({
        key: e.key,
        label: e.label,
        display: e.display,
        change: null,
        percent: null,
        best: e.improved,
      }));
  }
}
