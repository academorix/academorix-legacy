/*
 * The look of a stage board's columns and cards (LeadsBoardP1, TrialsBoard; ui.md 5e "Surfaces"):
 * each column is a surface with one edge and no grey band, its count a small pill beside the
 * title, and each card the same surface with its own edge and no shadow. The HeroUI Pro Kanban
 * draws a tinted column body and a raised card by default; these classes put them on the ladder.
 */

/** Kanban.Column: the surface with its edge, the header and the cards inside it. */
export const STAGE_COLUMN =
  "min-h-0 gap-2 self-start rounded-surface border border-border bg-surface p-2";

/** Kanban.ColumnHeader: the title and its count on the column's own surface. */
export const STAGE_HEADER = "px-1 pt-0.5";

/** Kanban.ColumnBody: no tint of its own (the column already is the surface). */
export const STAGE_BODY = "min-h-0 bg-transparent p-0";

/** Kanban.ColumnCount: the count as a pill. */
export const STAGE_COUNT =
  "type-data inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-surface-secondary px-1.5 text-[11px] text-muted";

/** Kanban.Card: a surface card with one edge and no shadow, at rest and on hover. */
export const STAGE_CARD =
  "[&>[data-slot=kanban-card-content]]:border [&>[data-slot=kanban-card-content]]:border-border [&>[data-slot=kanban-card-content]]:bg-surface [&>[data-slot=kanban-card-content]]:shadow-none";

/** The board: columns as narrow as the six of LeadsBoardP1 need to fit 1440 px with the rail. */
export const STAGE_BOARD = "[--kanban-column-gap:12px] [--kanban-column-min-width:11rem]";
