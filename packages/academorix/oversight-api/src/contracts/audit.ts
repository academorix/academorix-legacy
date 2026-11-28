import type {
  AcademyRef,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
  Page,
  PageQuery,
  TextRef,
} from "./common";
import type { OfficialRole } from "./session";

/*
 * AUDIT domain (design canvas, boards CcAudit and CcAuditor): the authority's audit log and the
 * internal auditor's workspace.
 *
 * The log is read only for everyone: no call edits or deletes a line. A masked value stays
 * masked for every role, the auditor included (a reference is sent already masked, or not at
 * all). A line about safeguarding never says which academy: its `academy` is `hidden`. No line
 * names a child. Reading the log and exporting it are themselves lines of the log.
 */

export type AuditKind =
  | "opening"
  | "export"
  | "request"
  | "inspection"
  | "sign_in"
  | "system"
  | "settings"
  | "decision"
  | "enforcement"
  | "answer"
  | "read"
  | "refused"
  | "granted";

export type AuditActor =
  | { kind: "official"; official: OfficialRef; role: OfficialRole }
  /** An adult of an academy answering the authority (an owner sharing a record). */
  | { kind: "academy"; name: LocalizedText; academy: AcademyRef }
  | { kind: "system" };

/** One changed field of a settings line: before and after, as catalogue sentences. */
export interface AuditChange {
  field: TextRef;
  before: TextRef | null;
  after: TextRef | null;
}

export interface AuditEntry {
  /** The line's own reference. Latin, never mirrored. */
  id: string;
  at: IsoDateTime;
  actor: AuditActor;
  kind: AuditKind;
  what: TextRef;
  detail?: TextRef;
  /** `all` for a line about every academy, `hidden` where the academy may not be said. */
  academy: { kind: "one"; academy: AcademyRef } | { kind: "all" } | { kind: "hidden" } | null;
  /** A reference number, already masked where it must be. `null` when hidden or none. */
  reference: string | null;
  /** Present on a settings line with fields to compare. */
  changes?: readonly AuditChange[];
  /** The key of the sign-in method the actor used, when the line records it. */
  signedInWith?: string;
  /**
   * The other officials the line is about, in its order (ACA-2620): the app writes their names,
   * in the reader's language, into the sentence's `{officials}`. Never an id in the words.
   */
  officials?: readonly OfficialRef[];
}

export interface AuditQuery extends PageQuery {
  /** Words of a name, a reference or a line. */
  q?: string;
  kind?: AuditKind;
  officialId?: string;
  academyId?: string;
  from?: IsoDate;
  to?: IsoDate;
}

/** The internal auditor's time-boxed access, as the people who granted it see it. */
export interface AuditAccess {
  auditor: OfficialRef;
  grantedBy: OfficialRef;
  approvedBy: OfficialRef;
  grantedOn: IsoDate;
  from: IsoDate;
  to: IsoDate;
  /** Pages the auditor opened so far: every one is a line of the log. */
  reads: number;
  /** Ended by hand before `to`. */
  ended: boolean;
}

export interface AuditOptions {
  officials: readonly { official: OfficialRef; role: OfficialRole }[];
  /** Academies inside the caller's reach that lines name. */
  academies: readonly AcademyRef[];
  kinds: readonly AuditKind[];
  /** The days the log holds lines for. */
  range: { from: IsoDate; to: IsoDate };
  /** The auditor's access, for whoever may change it. `null` otherwise, and for the auditor. */
  access: AuditAccess | null;
  can: { export: boolean; manageAccess: boolean };
}

export type AuditReadArea =
  | "cases"
  | "standards"
  | "inspections"
  | "approvals"
  | "audit_log"
  | "reports"
  | "safeguarding_by_academy"
  | "record_requests"
  | "sign_in_settings";

export type AuditCheckResult = "matches" | "question" | "unchecked";

export interface AuditPaper {
  id: string;
  /** A note of the sample world (a catalogue sentence), or the auditor's own typed note. */
  title: TextRef | { text: string };
  at: IsoDateTime;
  result: "question" | "done";
  /** Seen by the auditor only until shared with whoever granted the access. */
  shared: boolean;
}

export interface AuditWorkspace {
  access: {
    grantedBy: OfficialRef;
    approvedBy: OfficialRef;
    grantedOn: IsoDate;
    why: TextRef;
    from: IsoDate;
    to: IsoDate;
    day: number;
    days: number;
  };
  canRead: readonly AuditReadArea[];
  notInAccess: readonly AuditReadArea[];
  /** The auditor's own reads of today, newest first. */
  readsToday: readonly { at: IsoDateTime; what: TextRef; detail?: TextRef }[];
  sample: {
    size: number;
    checked: number;
    rows: readonly {
      caseId: string;
      academy: AcademyRef;
      step: TextRef;
      result: AuditCheckResult;
    }[];
  };
  papers: readonly AuditPaper[];
}

export interface AuditApi {
  /**
   * The log, newest first. `permission_denied` without `can.viewAudit`. A filter by an official
   * or an academy that is not in `getAuditOptions` answers `not_found`.
   */
  listAuditEntries(query?: AuditQuery): Promise<Page<AuditEntry>>;
  getAuditOptions(): Promise<AuditOptions>;
  /**
   * Records an export of the log and answers its line. The file keeps masked values masked.
   * `invalid_argument` (fields `from`, `to`, `reason`).
   */
  recordAuditExport(
    input: { from: IsoDate; to: IsoDate; format: "csv"; reason: string } & Idempotent,
  ): Promise<AuditEntry>;
  /**
   * Changes the day the auditor's access ends, or ends it now (`until` absent).
   * `permission_denied` unless the caller granted or approved it; `invalid_argument` for a day
   * before today; `failed_precondition` with reason `already_ended`.
   */
  setAuditAccessEnd(input: { until?: IsoDate } & Idempotent): Promise<AuditAccess>;
  /** The auditor's own workspace. `permission_denied` for every other role, and once ended. */
  getAuditWorkspace(): Promise<AuditWorkspace>;
  /** Adds a note to the auditor's working papers. `invalid_argument` (field `text`). */
  addAuditNote(
    input: { text: string; result: "question" | "done" } & Idempotent,
  ): Promise<AuditPaper>;
  /** Shares the working papers with whoever granted the access. */
  shareAuditPapers(input: Idempotent): Promise<AuditWorkspace>;
}
