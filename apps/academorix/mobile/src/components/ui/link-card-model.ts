/*
 * The pure decisions of `LinkCard` (src/components/ui/link-card.tsx) and `NavRow` (nav-row.tsx), kept out
 * of the components so they are tested without rendering. No React, no native imports.
 *
 * A link goes somewhere: inside the app (`router.push`, a chevron mirrored right to left) or outside
 * it (an external mark, role "link", ui.md 5f). The words a screen reader says come from the title and
 * the description, unless the screen gives its own.
 */

/** How the title and the description join in the spoken label: "Title, text" or "Title. Text". */
export type LinkLabelJoin = "comma" | "period";

/**
 * The spoken label of a link: the title, then the description when there is one. A screen's own
 * label always wins (it may say more than the two visible lines).
 */
export function linkSpokenLabel(
  title: string,
  description?: string | null,
  join: LinkLabelJoin = "comma",
  own?: string,
): string {
  if (own !== undefined) return own;
  if (!description) return title;
  return join === "period" ? `${title}. ${description}` : `${title}, ${description}`;
}

/** A link that leaves the app reads as a "link"; one that stays reads as a "button". */
export const linkRole = (external: boolean): "link" | "button" => (external ? "link" : "button");

/** What pressing the link does: the screen's own handler, a push to `href`, or nothing. */
export type LinkPressKind = "handler" | "push" | "none";

/** A handler wins over `href`, so a screen can add haptics or tracking and then navigate itself. */
export function linkPressKind(input: { hasHandler: boolean; hasHref: boolean }): LinkPressKind {
  if (input.hasHandler) return "handler";
  if (input.hasHref) return "push";
  return "none";
}

export type LinkVariant = "stripe" | "row" | "card";
export type LinkSize = "regular" | "compact";

/** Sizes and classes of the variants that draw their own tile ("row" and "card"). */
export type LinkMetrics = {
  /** Classes of the icon tile. */
  tile: string;
  iconSize: number;
  iconColor: "muted" | "foreground";
  chevronSize: number;
  /** Classes of the title text. */
  titleClass: string;
  /** Lines of the title before it is cut; `undefined` leaves it free. */
  titleLines: number | undefined;
  /** Classes of the description text. */
  descriptionClass: string;
  descriptionLines: number | undefined;
  /** Classes of the text column between the mark and the end. */
  column: string;
  /** Cap on how far the system font size scales the words (the security card caps it). */
  capFont: boolean;
};

/**
 * The two draws that exist in the app today, kept exactly:
 * - "row" (a row inside a bordered card): regular is the commerce row (40 pt tile, small detail),
 *   compact is the safety row (36 pt tile, readable detail);
 * - "card" (a pressable card of its own): regular is the security row, compact the schedule row.
 */
export function linkMetrics(variant: Exclude<LinkVariant, "stripe">, size: LinkSize): LinkMetrics {
  if (variant === "row") {
    return size === "compact"
      ? {
          tile: "size-9 items-center justify-center rounded-md bg-surface-secondary",
          iconSize: 18,
          iconColor: "muted",
          chevronSize: 16,
          titleClass: "font-body-semibold text-base text-foreground",
          titleLines: undefined,
          descriptionClass: "font-body text-sm text-muted",
          descriptionLines: 2,
          column: "flex-1 gap-0.5",
          capFont: false,
        }
      : {
          tile: "size-10 items-center justify-center rounded-lg bg-surface-secondary",
          iconSize: 18,
          iconColor: "muted",
          chevronSize: 18,
          titleClass: "font-body-semibold text-base text-foreground",
          titleLines: 1,
          descriptionClass: "font-body text-xs text-muted",
          descriptionLines: 2,
          column: "flex-1 gap-0.5",
          capFont: false,
        };
  }
  return size === "compact"
    ? {
        tile: "size-9 items-center justify-center rounded-full bg-surface-secondary",
        iconSize: 18,
        iconColor: "foreground",
        chevronSize: 16,
        titleClass: "font-body-semibold text-sm text-foreground",
        titleLines: undefined,
        descriptionClass: "font-body text-xs text-muted",
        descriptionLines: undefined,
        column: "flex-1",
        capFont: false,
      }
    : {
        tile: "size-10 items-center justify-center rounded-lg bg-surface-secondary",
        iconSize: 20,
        iconColor: "foreground",
        chevronSize: 18,
        titleClass: "font-body-semibold text-base text-foreground",
        titleLines: 2,
        descriptionClass: "font-body text-sm text-muted",
        descriptionLines: undefined,
        column: "min-w-0 flex-1 gap-0.5",
        capFont: true,
      };
}

/** Where a "row" draws its hairline: on top of every row but the first of its card. */
export const linkRowDivider = (first: boolean): string => (first ? "" : "border-t border-border");

/** What sits at the end of a grouped navigation row. */
export type NavChevron = "mirrored" | "heroui" | "none";
