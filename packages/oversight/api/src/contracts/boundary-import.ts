import type { Idempotent, IsoDateTime, Revisioned } from "./common";
import type { BoundarySet } from "./settings";

/*
 * BOUNDARY IMPORT (section 4, SETTINGS; board CcGisImport): the server reads an uploaded boundary
 * file (purpose `boundary_import`), reports what it found, and only then does the official apply
 * it or throw it away. Nothing reaches the map until `applyBoundaryImport`.
 *
 * - A job reads for a short while (`reading`, poll by `retryAfterSeconds`), then it is `ready` (no
 *   finding), `needs_you` (findings to look at) or `failed` (the file cannot be read).
 * - **Findings** are the server's: `invalid_geometry` (an outline that crosses itself or is not
 *   closed; `repair` redraws it), `overlap` (two shapes cover the same ground; kept), `outside_jurisdiction`
 *   (a shape outside the authority's area; never imported) and `name_collision` (two shapes, or a
 *   shape and an area of the register, with the same name; kept).
 * - Relationship to `inspectBoundaryFile` / `importBoundaries`: **this pair supersedes it** for a
 *   file that was uploaded. The older calls keep answering (the screen still uses them) and are
 *   deprecated: they take the same `fileId` and give one answer at once; a job gives the findings
 *   by shape and can be left and come back to.
 * - Needs `can.manageSettings`. Applying and discarding are lines of the audit log.
 */

export type BoundaryFindingKind =
  | "invalid_geometry"
  | "overlap"
  | "outside_jurisdiction"
  | "name_collision";

export interface BoundaryFinding {
  kind: BoundaryFindingKind;
  /** The shapes (their position in the file, from 1) the finding is about. */
  shapes: readonly number[];
  /** `blocks`: those shapes are left out unless fixed; `warns`: they are imported as they are. */
  effect: "blocks" | "warns";
  /** For `invalid_geometry`: applying with `repair: true` redraws it. */
  fixable?: "repair";
  /** For `name_collision`: the name the shapes share (a place's name). */
  name?: string;
}

export type BoundaryImportStatus =
  | "reading"
  | "ready"
  | "needs_you"
  | "failed"
  | "applied"
  | "discarded";

export interface BoundaryImportJob {
  importId: string;
  fileId: string;
  fileName: string;
  status: BoundaryImportStatus;
  /** Changes on every write to the job. Send it back with `applyBoundaryImport`. */
  revision: string;
  startedAt: IsoDateTime;
  /** When the reading finished. Absent while `reading`. */
  readAt?: IsoDateTime;
  /** Why a file is `failed`. */
  failed?: "unsupported_format" | "file_unreadable";
  shapes: number;
  /** Shapes an import would bring in as things stand (with and without `repair`). */
  importable: { asIs: number; repaired: number };
  findings: readonly BoundaryFinding[];
  /** Whether the file does not say its projection (then `applyBoundaryImport` needs `projection`). */
  projectionNeeded: boolean;
  options: {
    nameColumns: readonly string[];
    projections: readonly { id: string; label: string }[];
    usualProjection: string;
  };
  /** Once applied: the set it became. */
  appliedSetId?: string;
  /** While `reading`: seconds before asking again. */
  retryAfterSeconds?: number;
  can: { apply: boolean; discard: boolean };
}

export interface StartBoundaryImportInput extends Idempotent {
  /** The uploaded file (purpose `boundary_import`, `clean`). `not_found` when it is not the caller's. */
  fileId: string;
}

export interface ApplyBoundaryImportInput extends Idempotent, Revisioned {
  importId: string;
  /** One of `options.nameColumns`. */
  nameColumn: string;
  /** Needed when `projectionNeeded`. */
  projection?: string;
  /** Redraw the outline of shapes with `invalid_geometry`. */
  repair: boolean;
}

export interface DiscardBoundaryImportInput extends Idempotent {
  importId: string;
}

export interface BoundaryImportApi {
  /** Starts reading a file on the server. Audited when applied, not when started. */
  startBoundaryImport(input: StartBoundaryImportInput): Promise<BoundaryImportJob>;
  /** The job as it stands now; poll while `reading`. `not_found` for a job of someone else's authority. */
  getBoundaryImport(query: { importId: string }): Promise<BoundaryImportJob>;
  /**
   * Imports the shapes the findings allow and answers the set (the same `BoundarySet` as
   * `importBoundaries`). `failed_precondition`: `still_reading`, `file_failed`, `already_applied`,
   * `already_discarded`, `projection_needed`; `invalid_argument` (`nameColumn`); `aborted` with
   * reason `stale_revision`.
   */
  applyBoundaryImport(input: ApplyBoundaryImportInput): Promise<BoundarySet>;
  /** Throws the job away; the file stays in the files. Discarding twice answers the job. */
  discardBoundaryImport(input: DiscardBoundaryImportInput): Promise<BoundaryImportJob>;
}
