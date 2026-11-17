import type {
  AcademyRef,
  Idempotent,
  IsoDateTime,
  OfficialRef,
  Page,
  PageQuery,
  ReportsThrough,
  Revisioned,
  SportKey,
} from "./common";

/*
 * APPLICATIONS (section 4, ACADEMIES; board CcRegister "Start a registration"): the intake of an
 * academy's application for a licence. An application starts when an academy (or, in the demo, an
 * official on its behalf) registers; it is looked at, may be sent back for more information, and
 * is approved or declined. **An approved application becomes a register entry**: the academy is
 * licensed, listed on the register and counted in the overview, the map and the national figures
 * like any other (it has no score, athletes or branch location yet, so it reads as provisional).
 *
 * - Free-text fields (the academy's name, a reason, a message) are about an academy: the server
 *   refuses text that holds a person (`invalid_argument`, reason `person_in_text`).
 * - Approving needs `can.planLicences` and a fresh step-up (`approval`, `OVERSIGHT_STEP_UP`). When the
 *   approvals engine governs it, the decision becomes a request for a second approver and the call
 *   answers the application as `in_review` with the pending approval in its timeline; the contract
 *   shape does not change.
 * - Replaces `addAcademy` (deprecated: it starts a registration with the contact role `other` and
 *   answers the register row as before) and `getAddAcademyOptions` (deprecated: `getRegistrationOptions`
 *   is the sheet's read).
 */

export type ApplicationStatus =
  | "received"
  | "in_review"
  | "needs_information"
  | "approved"
  | "declined";

export type ApplicantContactRole = "owner" | "director" | "manager" | "coach" | "other";
export const APPLICANT_CONTACT_ROLES: readonly ApplicantContactRole[] = [
  "owner",
  "director",
  "manager",
  "coach",
  "other",
];

export type ApplicationEventKind =
  | "received"
  | "review_started"
  | "information_requested"
  | "information_received"
  | "approved"
  | "declined";

export interface ApplicationEvent {
  at: IsoDateTime;
  kind: ApplicationEventKind;
  /** The official who did it; `null` for what the system did (received, review started, a reply). */
  by: OfficialRef | null;
  /** The official's words for a decision or a request (never a person). */
  note?: string;
}

export interface ApplicationRow {
  id: string;
  /** `APP-2026-0208`: the authority's own reference. */
  reference: string;
  academyName: string;
  areaId: string;
  officeId: string;
  sports: readonly SportKey[];
  status: ApplicationStatus;
  receivedAt: IsoDateTime;
  decidedAt?: IsoDateTime;
}

export interface Application extends ApplicationRow {
  /** Changes on every write to the application. Send it back with a decision or a request. */
  revision: string;
  contactRole: ApplicantContactRole;
  /** How the academy will send its figures (the academy's own choice at registration, `portal` when none was). */
  reportsThrough: ReportsThrough;
  timeline: readonly ApplicationEvent[];
  /** Once approved: the licence number, and the academy the register now holds. */
  licenceNumber?: string;
  academy?: AcademyRef;
  /** While `needs_information`: what was asked, and when the reply is expected (a poll hint). */
  asked?: { message: string; at: IsoDateTime };
  can: { decide: boolean; requestInformation: boolean };
}

export interface StartRegistrationInput extends Idempotent {
  /** The academy's name as it will stand on the register; 3 to 80 characters. Never a person's name. */
  academyName: string;
  /** At least one. */
  sports: readonly SportKey[];
  /** The smallest area inside reach where its main branch will be. */
  areaId: string;
  /** Who is the contact. */
  contactRole: ApplicantContactRole;
  /**
   * How the academy will send its figures (one of `RegistrationOptions.routes`). Absent: `portal`,
   * as every registration did before this field.
   */
  reportsThrough?: ReportsThrough;
}

/** What the "Start a registration" sheet needs, cut to what the caller may register. */
export interface RegistrationOptions {
  /** The smallest areas inside the caller's reach, each with the office that covers it. */
  areas: readonly { areaId: string; officeId: string }[];
  /** The sports an academy can be registered for (the domain's named sports, never `generic`). */
  sports: readonly SportKey[];
  /** How an academy can report its figures. */
  routes: readonly ReportsThrough[];
  /** The length the academy's name must have, in characters. */
  nameLength: { min: number; max: number };
}

export interface ListApplicationsQuery extends PageQuery {
  status?: ApplicationStatus;
  /** Matches the academy's name or the reference. */
  q?: string;
}

export interface DecideApplicationInput extends Idempotent, Revisioned {
  applicationId: string;
  decision: "approve" | "decline";
  /** 20 to 500 characters. The applicant reads it word for word. */
  reason: string;
}

export interface RequestMoreInformationInput extends Idempotent, Revisioned {
  applicationId: string;
  /** 20 to 500 characters: what the academy is asked to send. */
  message: string;
}

export interface ApplicationsApi {
  /** What the "Start a registration" sheet needs. Needs `can.planLicences` (`permission_denied` without it). */
  getRegistrationOptions(): Promise<RegistrationOptions>;
  /**
   * Starts a registration. Needs `can.planLicences`. `invalid_argument` with fields `academyName`,
   * `sports`, `areaId`, `contactRole`, `reportsThrough`; `failed_precondition` with reason `academy_exists` (the
   * register already has an academy of this name, or an open application does). Audited.
   */
  startRegistration(input: StartRegistrationInput): Promise<Application>;
  /** Applications inside the caller's reach, newest first. Needs the academies section. */
  listApplications(query?: ListApplicationsQuery): Promise<Page<ApplicationRow>>;
  /** One application with its timeline. `not_found` outside reach. */
  getApplication(query: { applicationId: string }): Promise<Application>;
  /**
   * Approves or declines. `failed_precondition`: `already_decided`, `waiting_for_information`
   * (an open request for information; decline is allowed, approve is not). `aborted` with reason
   * `stale_revision`. Approving makes the academy licensed on the register; audited.
   */
  decideApplication(input: DecideApplicationInput): Promise<Application>;
  /**
   * Sends the application back for more information (`needs_information`). The server's clock
   * brings the reply (`information_received`, back to `in_review`). `failed_precondition`:
   * `already_decided`, `waiting_for_information`. Audited.
   */
  requestMoreInformation(input: RequestMoreInformationInput): Promise<Application>;
}
