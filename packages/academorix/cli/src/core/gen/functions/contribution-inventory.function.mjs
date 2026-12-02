// Academorix file contract:
// Purpose: ADR 0084's inventory of today's central registries as extractors: each row names its file (or folder) and how one entry is found in it, so `check contribution-boundaries` (rule `central-list`) counts the entries per row and `gen contributions --parity-snapshot` lists their ids per shell.
// Boundary: reads files as text and never runs them; a row whose file is gone extracts nothing (the row has left the hand lists). Rows 27 to 33 (edge) are runway's (section 9) and rows 34 to 38 (words) are the locale rules', so neither is listed here.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/adr/0084-module-contribution-points.md (Inventory; sections 7 and 11)
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * One inventory row. `path` is the file, or `folder` a folder whose every tracked file is one entry
 * (row 39). `block`, when set, narrows the text to the exported literal the row lists; `entry`
 * finds one entry and captures its id. `central` is false for a row that is already generated or
 * module-owned (row 18): it feeds the parity snapshot and the duplicate rule, never `central-list`.
 * `kind` is the contribution kind the row's entries become; `shells` are where they show.
 */
export const INVENTORY = [
  {
    row: 1,
    kind: "settings",
    shells: ["server"],
    path: "services/platform/settings/src/modules/settings/functions/definitions.function.ts",
    entry: /^import (?!type\b)(\w+) from "/gm,
  },
  {
    row: 2,
    kind: "settings_page",
    shells: ["console"],
    path: "apps/academorix/console/src/components/dashboard/settings/registry.ts",
    entry: /^\s+id: "([^"]+)"/gm,
  },
  {
    row: 3,
    kind: "menu",
    shells: ["console"],
    path: "apps/academorix/console/src/components/dashboard/nav.ts",
    entry: /^\s+id: "([^"]+)"/gm,
  },
  {
    row: 4,
    kind: "route",
    shells: ["console"],
    path: "apps/academorix/console/src/app/router.tsx",
    entry: /\bpath: "([^"]*)"/g,
  },
  {
    row: 6,
    kind: "command",
    shells: ["desktop"],
    path: "apps/desktop/src/constants/menu.constant.ts",
    entry: /^\s+"?([a-z][a-z0-9-]*)"?: "/gm,
  },
  {
    row: 7,
    kind: "help",
    shells: ["console"],
    path: "apps/academorix/console/src/components/dashboard/help/registry.ts",
    block: /const PAGES\b[\s\S]*?\n\};/,
    entry: /^\s+"?([\w.-]+)"?: \["/gm,
  },
  {
    row: 8,
    kind: "report",
    shells: ["console"],
    path: "packages/academorix/domain/src/core/reports/catalog.ts",
    entry: /^\s+key: "([^"]+)"/gm,
  },
  {
    row: 10,
    kind: "search",
    shells: ["console"],
    path: "packages/academorix/domain/src/core/ui/search.ts",
    entry: /^\s+"([a-z_]+)",?$/gm,
  },
  {
    row: 11,
    kind: "requirement",
    shells: ["console", "ops"],
    path: "packages/academorix/domain/src/core/platform/requirements.ts",
    block: /export type RequirementKey\b[\s\S]*?;/,
    entry: /"([a-z_]+)"/g,
  },
  {
    row: 13,
    kind: "notification",
    shells: ["server"],
    path: "services/platform/notifications/src/modules/notifications/functions/templates.function.ts",
    entry: /^\s+key: "([^"]+)"/gm,
  },
  {
    row: 15,
    kind: "template",
    shells: ["server"],
    path: "services/platform/notifications/src/modules/notifications/actions/whatsapp-assistant-templates.ts",
    entry: /^\s+name: "([^"]+)"/gm,
  },
  {
    row: 16,
    kind: "ai_tool",
    shells: ["assistant"],
    path: "services/academorix/assistant/src/modules/agent/functions/names.function.ts",
    block: /export const AGENT_TOOL_NAMES = \[[\s\S]*?\];/,
    entry: /"([a-z_]+)"/g,
  },
  {
    row: 18,
    kind: "ai_tool",
    shells: ["assistant"],
    central: false,
    path: "services/academorix/assistant/src/modules/assistant/generated/tool-table.ts",
    entry: /"name":"([^"]+)"/g,
  },
  {
    row: 19,
    kind: "ai_tool",
    shells: ["assistant"],
    path: "services/academorix/assistant/src/modules/ai_consent/functions/mcp/billing-tools.ts",
    entry: /^\s+name: "([^"]+)"/gm,
  },
  {
    row: 20,
    kind: "ui_tool",
    shells: ["console", "mobile"],
    path: "packages/academorix/domain/src/core/ui/ui-routes.ts",
    block: /export const UI_ROUTES = \{[\s\S]*?\n\}/,
    entry: /^\s+"?([a-z][\w.]*)"?: \{/gm,
  },
  {
    row: 21,
    kind: "connector",
    shells: ["console"],
    path: "packages/academorix/domain/src/core/integrations.ts",
    entry: /^\s+id: "([^"]+)"/gm,
  },
  {
    row: 25,
    kind: "menu",
    shells: ["ops"],
    path: "apps/academorix/ops/src/functions/nav.function.ts",
    entry: /^\s+id: "([^"]+)"/gm,
  },
  {
    row: 39,
    kind: "route",
    shells: ["mobile"],
    folder: "apps/academorix/mobile/src/app",
  },
];

/** The rows the hand tool names live in (the duplicate rule reads them). */
export const TOOL_NAME_ROWS = [16, 18, 19];

/**
 * The entries of one row: `{ exists, path, ids }` (ids in file order; a repeated id is kept, so
 * the count is the row's size). `files` is the tracked file list (for a folder row).
 */
export function extractRow(root, row, files = []) {
  if (row.folder) {
    const prefix = `${row.folder}/`;
    const ids = files.filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length));
    return { exists: ids.length > 0, path: row.folder, ids: ids.sort() };
  }
  const abs = join(root, row.path);
  if (!existsSync(abs)) return { exists: false, path: row.path, ids: [] };
  let text = readFileSync(abs, "utf8");
  if (row.block) {
    const m = row.block.exec(text);
    text = m ? m[0] : "";
  }
  const ids = [];
  const re = new RegExp(
    row.entry.source,
    row.entry.flags.includes("g") ? row.entry.flags : `${row.entry.flags}g`,
  );
  for (const m of text.matchAll(re)) ids.push(m[1]);
  return { exists: true, path: row.path, ids };
}

/** Every row's entries: [{ row, kind, shells, central, path, ids }]. */
export function extractInventory(root, files = []) {
  return INVENTORY.map((row) => ({
    row: row.row,
    kind: row.kind,
    shells: row.shells,
    central: row.central !== false,
    ...extractRow(root, row, files),
  }));
}
