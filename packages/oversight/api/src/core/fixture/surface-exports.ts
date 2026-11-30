import type { ReportFormat } from "../../contracts/reports";

/*
 * The exports of list and figure screens (boards CcRegister, CcOverview, CcNational, CcCompare,
 * CcCorrective, CcSafeguarding, CcRulebook, CcRolesP1, CcApprovalChain): each screen's Export
 * button records through `recordReportExport` under one of these ids. They are lines of the same
 * record of exports as a catalogue report's, but they are not cards of the catalogue (the
 * catalogue's counts do not change). The demo makes no file on the server: the app saves a sample
 * file made from what the screen already shows, and a print page (PDF through the browser's print
 * dialogue) made from the same table; both are recorded as one line each.
 *
 * A safeguarding export holds counts and times only, never a child's reference, an academy that
 * the safeguarding lead alone may see, or a case's detail.
 */

export interface SurfaceExportSeed {
  /** The id sent to `recordReportExport`; also the key of the line's title (`oversight.report.<id>.title`). */
  id: string;
  formats: readonly ReportFormat[];
  /** Holds figures about children (counts that suppression may have cut). */
  childrenFigures: boolean;
  suppression?: { underFloor: number; hidden: number };
  /** Counts and times only: no academy, no person, no case. */
  countsAndTimesOnly?: true;
}

/** A file made on the device, and the print page made from the same table. */
const CSV: readonly ReportFormat[] = ["csv", "pdf"];

export const SURFACE_EXPORTS: readonly SurfaceExportSeed[] = [
  {
    id: "export_register",
    formats: CSV,
    childrenFigures: true,
    suppression: { underFloor: 2, hidden: 3 },
  },
  {
    id: "export_overview",
    formats: CSV,
    childrenFigures: true,
    suppression: { underFloor: 1, hidden: 2 },
  },
  // The overview's Scores by office and Trend figures: academies and scores, never a child.
  { id: "export_overview_offices", formats: CSV, childrenFigures: false },
  { id: "export_overview_trend", formats: CSV, childrenFigures: false },
  {
    id: "export_national",
    formats: CSV,
    childrenFigures: true,
    suppression: { underFloor: 1, hidden: 1 },
  },
  {
    id: "export_compare",
    formats: CSV,
    childrenFigures: true,
    suppression: { underFloor: 1, hidden: 2 },
  },
  { id: "export_corrective", formats: CSV, childrenFigures: false },
  { id: "export_safeguarding", formats: CSV, childrenFigures: false, countsAndTimesOnly: true },
  { id: "export_rulebook", formats: CSV, childrenFigures: false },
  { id: "export_roles", formats: CSV, childrenFigures: false },
  { id: "export_approvals", formats: CSV, childrenFigures: false },
  // The bands chart on the overview (an academy count, never a child).
  { id: "export_bands", formats: CSV, childrenFigures: false },
  // The plan and contract summary of Settings (money and dates, no child, no person).
  { id: "export_contract", formats: CSV, childrenFigures: false },
];

export const surfaceExportOf = (id: string): SurfaceExportSeed | undefined =>
  SURFACE_EXPORTS.find((s) => s.id === id);
