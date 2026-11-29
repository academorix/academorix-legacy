import type {
  Band,
  InspectionKind,
  IsoDate,
  IsoDateTime,
  LicenceStatus,
  LngLat,
  LocalizedText,
  Page,
  PageQuery,
  SportKey,
  TextRef,
} from "./common";
import type { Authority, JurisdictionProfile } from "./session";

/*
 * REGISTER domain: the public register. No session: anyone may call it. Level A only: an
 * academy's name, places, sports, licence and the band as a word. Never the score, never a
 * number about children or staff, never a name of a person, never a notice, a finding's words
 * or a fine.
 */

/** How a final inspection report is summed up for the public. */
export type PublicInspectionResult =
  | "no_findings"
  | "minor_findings"
  | "minor_findings_put_right"
  | "findings_being_put_right"
  | "serious_finding";

export interface PublicLicence {
  number: string;
  status: LicenceStatus;
  validTo?: IsoDate;
  /** For `paused`: new members are paused until this day. */
  pausedUntil?: IsoDate;
  /** True while the academy's appeal against a measure is being decided. */
  appealInProgress: boolean;
}

export interface PublicRegisterCard {
  /** The academy's address on the register. */
  slug: string;
  name: LocalizedText;
  /** The area of its main branch, and every area it has a branch in. */
  areaId: string;
  areaIds: readonly string[];
  place?: LocalizedText;
  sports: readonly SportKey[];
  ages: { from: number; to: number };
  licence: PublicLicence;
  /**
   * The word only. The score is never public. `null` while the authority does not publish
   * standards results yet (`RegisterContext.standardsResults`).
   */
  band: Band | null;
  lastInspection: { date: IsoDate; result: PublicInspectionResult } | null;
  /** Whether a safeguarding lead is named. Never who. */
  safeguardingLeadNamed: boolean;
  branches: number;
  /** Where its branches are, one place each (a venue on the map, never an address). */
  places: readonly LngLat[];
}

export interface RegisterSearchQuery extends PageQuery {
  /** A name or a licence number. */
  q?: string;
  sport?: SportKey;
  areaId?: string;
}

export interface RegisterSearchPage extends Page<PublicRegisterCard> {
  updatedAt: IsoDateTime;
}

export interface PublicRegisterEntry extends PublicRegisterCard {
  /** `null` while the authority does not publish standards results yet. */
  standards: {
    band: Band;
    /** The quarter the result is for, and when it was published. Absent while provisional. */
    period?: { from: IsoDate; to: IsoDate };
    publishedOn?: IsoDate;
    /** The month the next result is due (`2027-01`). */
    nextDue: string;
    /** A band that changed at the last result. */
    changed?: { on: IsoDate; from: Band; reason: TextRef };
  } | null;
  /** A measure in force, in public words: what, until when, why, and the appeal. */
  measure?: {
    kind: "pause_new_members";
    until: IsoDate;
    /** The standard not met, and the day it was found. */
    standardKey: string;
    notMetOn: IsoDate;
    appeal: { inProgress: boolean; decisionBy?: IsoDate };
  };
  /** Conditions on the licence, as catalogue sentences. */
  conditions: readonly TextRef[];
  /** Statements, never names or numbers of staff. */
  people: {
    safeguardingLeadNamed: boolean;
    backgroundChecks: "valid_for_all" | "not_met";
    credentials: "valid" | "renewal_in_progress";
  };
  branchList: readonly {
    id: string;
    name: LocalizedText;
    areaId: string;
    at: LngLat;
    premises: "approved" | "in_review";
    sports: readonly SportKey[];
  }[];
  /** Inspections whose report is final, newest first. */
  inspections: readonly { date: IsoDate; kind: InspectionKind; result: PublicInspectionResult }[];
  firstLicensedYear: number;
  sportsAges: readonly { sport: SportKey; from: number; to: number }[];
  /** The academy's own website. */
  website: string | null;
  /** Whether the academy may show the register's badge on its website. */
  badge: boolean;
  updatedAt: IsoDateTime;
}

export interface RegisterContext {
  authority: Authority;
  /**
   * The public parts of the profile: geography, words, languages, ages. `areas` come widest level
   * first, then by name in the authority's first language (area id breaks a tie): the order of the
   * search's Area choice, so a screen never orders them.
   */
  profile: Pick<
    JurisdictionProfile,
    | "country"
    | "levels"
    | "areas"
    | "terms"
    | "termOverrides"
    | "languages"
    | "calendars"
    | "timeZone"
    | "map"
    | "sports"
    | "ages"
  >;
  /** For "Report a child in danger": the numbers first. */
  emergencyNumbers: JurisdictionProfile["emergencyNumbers"];
  /** How to reach the authority about an academy. */
  contact: {
    phone: string;
    email: string;
    hours: { fromWeekday: number; toWeekday: number; from: string; to: string };
    replyWithinWorkingDays: number;
  };
  /**
   * Whether the register shows how each academy meets its standards. An authority publishes
   * them after its first full cycle of reviews and appeals: until `from`, the register shows
   * licences and inspections only, and no band reaches the public.
   */
  standardsResults: { shown: true } | { shown: false; from: IsoDate };
  /** Academies on the register, and the sports and areas a search can be cut to. */
  academies: number;
  sports: readonly SportKey[];
  updatedAt: IsoDateTime;
  environment: "beta" | "staging" | "production";
}

export interface RegisterApi {
  /** Public. Academies on the register, by name. */
  searchRegister(query?: RegisterSearchQuery): Promise<RegisterSearchPage>;
  /** Public. One academy's page. An academy not on the register is `not_found`. */
  getRegisterEntry(query: { slug: string }): Promise<PublicRegisterEntry>;
  /** Public. The authority, the public profile and the emergency numbers. */
  getRegisterContext(): Promise<RegisterContext>;
}
