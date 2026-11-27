import type { SiteDocumentV2 } from "@academorix/domain";

/*
 * The rows of "Pages it creates" in the Start step (canvas EditorStart): structure only, no words.
 * The template's pages and words come from the server (`useSiteTemplates`), built with the
 * domain's `buildStarterDocument`; this file only groups the built document's pages for the list.
 */

const POLICY_PATHS = ["/privacy", "/terms", "/refunds", "/safeguarding"] as const;

export type StartPageRow =
  | { type: "page"; pageId: string; path: string; live: boolean }
  /** The generated page per branch (`/branches/…`). */
  | { type: "branchPages"; count: number }
  /** The four policy pages, as one row. */
  | { type: "policies"; count: number };

const LIVE = new Set(["programmes", "schedule", "trials", "fees", "branches", "coaches"]);

/**
 * The rows of "Pages it creates": the authored pages in order (live data marked), the generated
 * page per branch after the Branches page, the policies as one row; and the page count the board
 * prints ("12 pages · up to 20"), generated branch pages included.
 */
export function startPages(doc: SiteDocumentV2): { rows: StartPageRow[]; count: number } {
  const policies = new Set<string>(POLICY_PATHS);
  const rows: StartPageRow[] = [];
  const branchCount = doc.generated?.branch
    ? new Set(
        doc.pages.flatMap((p) =>
          p.sections.flatMap((s) =>
            s.kind === "branches" ? (s.items ?? []).map((c: { ref: string }) => c.ref) : [],
          ),
        ),
      ).size
    : 0;
  let policyCount = 0;
  for (const p of doc.pages) {
    if (policies.has(p.path)) {
      policyCount += 1;
      continue;
    }
    rows.push({
      type: "page",
      pageId: p.id,
      path: p.path,
      live: p.path !== "/" && p.sections.some((s) => LIVE.has(s.kind)),
    });
    if (p.path === "/branches" && branchCount)
      rows.push({ type: "branchPages", count: branchCount });
  }
  if (policyCount) rows.push({ type: "policies", count: policyCount });
  return { rows, count: doc.pages.length + branchCount };
}
