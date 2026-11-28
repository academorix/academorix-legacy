import type { KanbanBoard, ModuleFigure, ModuleOverviewSection } from "@/lib/marketing/content";

/** How an overview lays out its pictures. */
export interface OverviewRow {
  /** The band's own picture above the row (the console's board), when it has one. */
  lead: KanbanBoard | undefined;
  layout: NonNullable<ModuleOverviewSection["layout"]>;
  figures: ModuleFigure[];
}

/**
 * The overview's pictures as one media row (ui.md 5g.2 "Media row", owner round 2): when the first
 * figure of a wide-then-two overview carries the console's board, the board is the band's own
 * picture (no caption of its own) and every figure, the first included, shows its captured screen in
 * one row of equal columns, each picture on its caption's start edge. Any other overview keeps its
 * layout. Pure, so the row is tested without a renderer.
 */
export function overviewRow(section: ModuleOverviewSection): OverviewRow {
  const layout = section.layout ?? (section.figures.length === 2 ? "two" : "three");
  const lead = layout === "wideTwo" ? section.figures[0]?.board : undefined;
  if (!lead) return { lead: undefined, layout, figures: section.figures };
  return {
    lead,
    layout: "three",
    figures: section.figures.map((f) => ({ ...f, board: undefined })),
  };
}
