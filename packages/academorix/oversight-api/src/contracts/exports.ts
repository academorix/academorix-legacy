import type { Idempotent, IsoDateTime } from "./common";
import type { FileDownload } from "./files";
import type { ReportFormat } from "./reports";

/*
 * EXPORTS domain: files the SERVER makes (docs/specs/oversight-api.md, "Files and exports").
 *
 * An export is a job. `requestExport` (a write, idempotent per intent, audited) names a surface and
 * a format; the server builds the file from the same rows the screen shows, after the same cut to
 * the caller's reach and the same suppression ("Fewer than 6"), so a file can never hold more than
 * the screen. The job is `queued`, then `running`, then `ready` (or `failed`). `getExport` is
 * polled with the `etag` and `retryAfterSeconds` it carries; `createExportDownload` answers a
 * signed URL that works for five minutes; the file is kept for 24 hours and then `expired`.
 *
 * The record of exports (`listReportExports`) is the one log: a job adds its line to it (the line
 * gains `exportId`, `state`, `expiresAt`), and `recordReportExport` (a file made on the device) is
 * deprecated in favour of this.
 *
 * Step-up: `requestExport` for a `sensitive` surface answers `permission_denied` with reason
 * `reauth_required` and `details: [{ field: "purpose", message: "export_sensitive" }]` (the
 * platform's `step_up_required`) while the last second-factor proof is older than the window (and
 * the authority's policy asks for it, `STEP_UP_FOLLOWS_POLICY`); the app asks for the code
 * (`completeStepUp`) and sends the same request again under the same intent. The route table keeps
 * `stepUp: null` for the call (only some surfaces ask); the answer's `details` carry the purpose.
 */

/** The surface exports of list and figure screens, as `recordReportExport` already names them. */
export const EXPORT_SURFACE_IDS = [
  "export_register",
  "export_overview",
  "export_national",
  "export_compare",
  "export_corrective",
  "export_safeguarding",
  "export_rulebook",
  "export_roles",
  "export_approvals",
  "export_bands",
  /** The plan and contract summary of Settings: the quote's lines, for whoever may see the plan. */
  "export_contract",
] as const;
export type ExportSurfaceId = (typeof EXPORT_SURFACE_IDS)[number];

export interface ExportSurfaceInfo {
  /** The columns a request may pick (`columns`), in the file's default order. Empty: fixed layout. */
  columns: readonly string[];
  /** The surface holds figures about children (`Count`, `Rate`: suppressed in the file as on screen). */
  childrenFigures: boolean;
  /** A surface a step-up (second factor) will be needed for: staff, safeguarding. */
  sensitive: boolean;
  /** The filters the surface understands (`filters` keys). */
  filters: readonly string[];
}

export const EXPORT_SURFACES: Readonly<Record<ExportSurfaceId, ExportSurfaceInfo>> = {
  export_register: {
    columns: [
      "academy",
      "licence_number",
      "licence_status",
      "valid_to",
      "band",
      "score",
      "office",
      "athletes",
      "open_findings",
      "corrective_overdue",
    ],
    childrenFigures: true,
    sensitive: false,
    filters: ["q", "scope", "sport", "band", "licenceStatus", "reportsThrough"],
  },
  export_overview: {
    columns: ["section", "measure", "value"],
    childrenFigures: true,
    sensitive: false,
    filters: ["scope"],
  },
  export_national: {
    columns: [
      "unit",
      "academies",
      "scored",
      "median",
      "meets",
      "improving",
      "below",
      "provisional",
      "late_reports",
      "corrective_overdue",
      "open_cases",
    ],
    childrenFigures: false,
    sensitive: false,
    filters: [],
  },
  export_compare: {
    columns: [],
    childrenFigures: true,
    sensitive: false,
    filters: ["academyIds"],
  },
  export_corrective: {
    columns: [
      "number",
      "finding",
      "academy",
      "office",
      "severity",
      "raised",
      "reply_by",
      "status",
      "inspector",
    ],
    childrenFigures: false,
    sensitive: false,
    filters: ["q", "scope", "severity", "status", "inspectorId"],
  },
  export_safeguarding: {
    columns: [
      "office",
      "academies",
      "concerns",
      "triage",
      "overdue",
      "referrals",
      "lead",
      "training",
    ],
    childrenFigures: false,
    sensitive: true,
    filters: ["scope"],
  },
  export_rulebook: {
    columns: ["rule", "title", "standards", "version", "since", "academies", "status"],
    childrenFigures: false,
    sensitive: false,
    filters: [],
  },
  export_roles: {
    columns: ["official", "role", "extra_roles", "reach", "status", "last_active"],
    childrenFigures: false,
    sensitive: true,
    filters: [],
  },
  export_approvals: {
    columns: ["action", "steps", "different_people"],
    childrenFigures: false,
    sensitive: false,
    filters: [],
  },
  export_bands: {
    columns: ["band", "academies"],
    childrenFigures: false,
    sensitive: false,
    filters: ["scope"],
  },
  export_contract: {
    columns: ["item", "value"],
    childrenFigures: false,
    sensitive: false,
    filters: [],
  },
};

/** How long the file of a ready export is kept. */
export const EXPORT_RETENTION_SECONDS = 86_400;
/** How many exports one person may have queued or running at once. */
export const MAX_OPEN_EXPORTS = 5;
/** The most rows one export holds; a request that would hold more `failed` with `too_many_rows`. */
export const EXPORT_MAX_ROWS = 100_000;

export type ExportState =
  | "queued"
  | "running"
  | "ready"
  | "failed"
  | "cancelled"
  /** Past the 24 hours: the file is gone. */
  | "expired";

/** Why an export did not become a file (`failed`), or what a refused request says. */
export type ExportReason =
  /** More rows than `EXPORT_MAX_ROWS`: narrow the filters. */
  | "too_many_rows"
  /** The format is not one the server builds for this surface. */
  | "unsupported_format"
  /** The file store could not take the file; asking again is safe. */
  | "storage_unavailable"
  /**
   * The file would hold a named child or a small count that was not cut: the server refuses to
   * write it (a bug on the server's side, never a thing a caller can cause).
   */
  | "suppression_violation";

/** The value of a filter: one word, a number, a flag or a list of ids. */
export type ExportFilterValue = string | number | boolean | readonly string[];

export interface RequestExportInput extends Idempotent {
  /** An id of `EXPORT_SURFACE_IDS`, or the id of a catalogue report (`listReports`). */
  surface: string;
  format: ReportFormat;
  /** Narrowing the rows, by the keys the surface lists in `EXPORT_SURFACES[surface].filters`. */
  filters?: Readonly<Record<string, ExportFilterValue>>;
  /** Which columns, from the surface's `columns`, in this order. Absent: all of them. */
  columns?: readonly string[];
  /** The language of the file's column headings (a language the authority works in). */
  language?: string;
}

export interface ExportFile {
  name: string;
  size: number;
  contentType: string;
  sha256: string;
  /** The rows the file holds, the heading not counted. */
  rows: number;
}

export interface ExportJob {
  exportId: string;
  surface: string;
  format: ReportFormat;
  state: ExportState;
  /** Why a `failed` job failed. */
  reason?: ExportReason;
  requestedAt: IsoDateTime;
  /** What suppression did to the file (cells under the floor and the cells hidden with them); `null` when none about children. */
  suppression: { underFloor: number; hidden: number } | null;
  /** Present when `ready`. */
  file?: ExportFile;
  /** When the ready file is deleted (24 hours after it was made). */
  expiresAt?: IsoDateTime;
  /** Changes whenever the job's state does: the HTTP adapter sends it as `ETag` and may ask `If-None-Match`. */
  etag: string;
  /** While the job is queued or running: seconds to wait before asking again (`Retry-After`). */
  retryAfterSeconds?: number;
}

export interface ExportsApi {
  /**
   * Starts an export. `invalid_argument` (fields `surface`, `format`, `columns`, `filters`,
   * `language`; reasons `unknown_surface`, `unsupported_format`, `unknown_column`,
   * `unknown_filter`); `permission_denied` without `can.exportReports` (the contract summary's own
   * surface is for whoever may read the plan), or for another role's report; `permission_denied`
   * with reason `reauth_required` for a `sensitive` surface while the step-up is stale; `not_found` for an academy of `filters.academyIds` outside reach; `resource_exhausted`
   * (`too_many_exports`) past `MAX_OPEN_EXPORTS`. Replays on its key, writes the exports log line
   * and the audit line.
   */
  requestExport(input: RequestExportInput): Promise<ExportJob>;
  /** The job as it is now. `not_found` for a job that is not the caller's. */
  getExport(query: { exportId: string }): Promise<ExportJob>;
  /**
   * A signed URL for a `ready` file, recorded in the audit log. `failed_precondition` with reason
   * `not_ready`, `expired` or `cancelled`.
   */
  createExportDownload(input: { exportId: string } & Idempotent): Promise<FileDownload>;
  /** Stops a queued or running job. `failed_precondition` with reason `already_done` for any other state. */
  cancelExport(input: { exportId: string } & Idempotent): Promise<ExportJob>;
}
