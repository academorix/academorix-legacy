/*
 * How the command center groups its rows (pure, tested). A person scans by what a row IS, so the
 * sections are categories, each with its own icon in the dialog:
 *   Assistant · Recent · People · Teams · Documents · Records · Pages (Navigation) · Settings ·
 *   Create · Import · Commands · Help
 * Live search hits fold into a category by their kind; commands by their id prefix and group.
 */

export type PaletteCategory =
  | "record"
  | "page-commands"
  | "recent"
  | "people"
  | "teams"
  | "documents"
  | "records"
  | "branches"
  | "create"
  | "import"
  | "pages"
  | "settings"
  | "actions"
  | "help"
  | "assistant";

/**
 * The order sections appear in (ui.md 5g.3: Recent, Navigation, Create, Commands, Help). Found
 * records come before Navigation while typing; the Assistant row is drawn above all of it.
 */
export const CATEGORY_ORDER: readonly PaletteCategory[] = [
  "assistant",
  "record",
  "page-commands",
  "recent",
  "people",
  "teams",
  "documents",
  "records",
  "branches",
  "pages",
  "settings",
  "create",
  "import",
  "actions",
  "help",
];

/** Search-hit kinds (see ./query EntityKind) and the category each belongs to. */
const ENTITY_CATEGORY: Readonly<Record<string, PaletteCategory>> = {
  athlete: "people",
  guardian: "people",
  staff: "people",
  lead: "people",
  team: "teams",
  document: "documents",
  invoice: "records",
  order: "records",
  session: "records",
  branch: "branches",
};

export function entityCategory(kind: string): PaletteCategory {
  return ENTITY_CATEGORY[kind] ?? "records";
}

/** Built-in command ids: `nav.*` pages, `create.*`, `import.*`, `settings.*`, `action.*`, `help.*`. */
export function commandCategory(c: { id: string; group: string }): PaletteCategory {
  if (c.id.startsWith("entity.")) return entityCategory(c.id.split(".")[1] ?? "");
  if (c.id.startsWith("nav.")) return "pages";
  if (c.id.startsWith("import.")) return "import";
  switch (c.group) {
    case "create":
      return "create";
    case "settings":
      return "settings";
    case "action":
      return "actions";
    case "help":
      return "help";
    case "page":
      return "page-commands";
    default:
      return "pages";
  }
}

export interface Section<T> {
  category: PaletteCategory;
  items: T[];
}

/** Bucket rows by category in CATEGORY_ORDER, dropping empty sections; row order is kept. */
export function groupByCategory<T>(
  rows: readonly T[],
  categoryOf: (row: T) => PaletteCategory,
): Section<T>[] {
  const buckets = new Map<PaletteCategory, T[]>();
  for (const row of rows) {
    const c = categoryOf(row);
    const list = buckets.get(c);
    if (list) list.push(row);
    else buckets.set(c, [row]);
  }
  return CATEGORY_ORDER.flatMap((category) => {
    const items = buckets.get(category);
    return items?.length ? [{ category, items }] : [];
  });
}

/** The "Ask the assistant" row: only for typed text, which is handed over as the prompt. */
export function assistantPrompt(input: string): string | null {
  const text = input.trim();
  return text.length > 0 ? text : null;
}
