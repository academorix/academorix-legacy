import type { PillarScore } from "./entities";
import type { RequirementStatus, StandardKey, StandardSource } from "./academies";
import type { PendingApprovalAnswer } from "./approvals";
import type {
  AcademyRef,
  Band,
  Idempotent,
  Revisioned,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
  SportKey,
  TextRef,
} from "./common";

/*
 * STANDARDS domain (design canvas, boards CcStandards, CcStandard, CcPackPublish, CcRulebook):
 * what academies must meet, as versioned packs; one standard with its gate, weight, evidence and
 * how academies meet it; publishing a new version with its notice and grace; and the rulebook
 * behind the standards.
 *
 * Level B throughout. A standard never reads a child's record: every figure here counts
 * academies, adults or sessions, never children, and no response has a field for a child. A
 * pack belongs to the whole authority, so the section is given to roles that see all of it; an
 * academy named in a figure is still cut to the caller's reach.
 *
 * A change to a pack is drafted by one official and takes effect only after a second one
 * approves it (four eyes): `requestPackPublication` then `approvePackPublication`, never the
 * same person. The version in force is kept and never edited.
 */

type PillarKey = PillarScore["key"];

/** How often a standard's evidence is renewed. The words are the catalogue's. */
export type StandardRenewal =
  | "on_expiry"
  | "every_12_months"
  | "every_24_months"
  | "on_change"
  | "each_quarter"
  | "continuous"
  | "daily_log"
  | "each_season"
  | "every_session"
  | "each_visit";

/** Who or what verifies a standard. */
export type StandardVerifier =
  | "system"
  | "reviewer"
  | "inspector"
  | "licensing"
  | "registry"
  | "coach_register"
  | "inspection_sample"
  | "survey"
  | "owner_body"
  | "owner_register";

export type PackStatus =
  /** The version scores use today. */
  | "in_force"
  /** Being changed; nothing of it reaches an academy. */
  | "draft"
  /** Sent for the second approval; still a draft for academies. */
  | "awaiting_approval"
  /** Approved and announced; it takes effect on its date. */
  | "published"
  /** Another authority's pack, read only here. */
  | "foreign";

export interface StandardPackCard {
  id: string;
  name: LocalizedText;
  version: string;
  status: PackStatus;
  inForceFrom?: IsoDate;
  /** A draft's planned date, or a published version's date. */
  takesEffect?: IsoDate;
  standards: number;
  /** Absent on another authority's pack (it has no pillars here). */
  pillars?: number;
  gates: number;
  /** Academies the pack is asked of, inside the caller's reach. */
  academies: number;
  /** A draft: changes against the version in force, and who saved it last. */
  changes?: number;
  savedAt?: IsoDateTime;
  savedBy?: OfficialRef;
  /** Another authority's pack: who owns it, and the sport it applies to. */
  owner?: LocalizedText;
  sport?: SportKey;
}

export interface StandardPacksView {
  /** The nightly run the academy counts come from. */
  workedOutAt: IsoDateTime;
  packs: readonly StandardPackCard[];
  /** Rules in the rulebook, for the tab beside the packs. */
  rules: number;
}

export interface PackStandardRow {
  /** The address of its page (`/standards/:standardId`). */
  id: string;
  /** The key the pack names it by (`people.background_check`). */
  key: string;
  /** The catalogue key of its title. */
  titleKey: string;
  /** `owner_record` on another authority's pack: its own record of the academy. */
  source: StandardSource | "owner_record";
  renewal: StandardRenewal;
  /** Points of the standard; `null` where the pack has no score here. */
  weight: number | null;
  gate: boolean;
  verifiers: readonly StandardVerifier[];
  /** A limit on who it applies to ("Pools only"). */
  appliesNote?: TextRef;
  /** Changed in this draft against the version in force. */
  changed: boolean;
  /** The standard has a page the caller may open. */
  canOpen: boolean;
}

export interface PackGroup {
  /** `null` for another authority's pack: one flat list. */
  pillar: PillarKey | null;
  /** The pillar's points. */
  weight: number | null;
  gates: number;
  standards: readonly PackStandardRow[];
}

/** One change of a draft against the version in force. */
export interface PackChange {
  standardId: string;
  key: string;
  titleKey: string;
  /** What changed, with the old and the new value as catalogue sentences. */
  field: "renewal" | "gate" | "grace" | "measure";
  before: TextRef;
  after: TextRef;
  /** What it does to academies today. */
  effect: TextRef;
  /** The reason academies read in the change list: wording of the server's catalogue, or typed. */
  why: TextRef | { typed: string };
  by: OfficialRef;
  at: IsoDateTime;
}

export interface PackPublication {
  status: "awaiting_approval" | "published";
  takesEffect: IsoDate;
  graceDays: number;
  graceEnds: IsoDate;
  /** The day academies are told. */
  noticeOn: IsoDate;
  askedBy: OfficialRef;
  askedAt: IsoDateTime;
  approver: OfficialRef;
  approvedAt?: IsoDateTime;
}

export interface StandardPackView {
  workedOutAt: IsoDateTime;
  pack: StandardPackCard;
  /** Total points of the pack (100), or `null` on another authority's pack. */
  points: number | null;
  groups: readonly PackGroup[];
  /** A draft: its changes and how many standards stay as they are. */
  draft?: { changes: readonly PackChange[]; unchanged: number; against: string };
  publication?: PackPublication;
  /** Another authority's pack. */
  foreign?: {
    owner: LocalizedText;
    contact: { name: LocalizedText; role: TextRef };
    /** Its standards never count in this authority's score. */
    countsInScore: false;
  };
  can: {
    /** Start or change the draft of the next version. */
    draftChange: boolean;
    /** Ask for the draft to be published (the first of the two approvals). */
    publish: boolean;
    /** Give the second approval. Never true for the official who asked. */
    approve: boolean;
  };
}

/** A fact of a standard as words the server chose (`oversight.standards.text.*`). */
export interface StandardFacts {
  asks?: TextRef;
  appliesTo: TextRef;
  measure?: TextRef;
  grace?: TextRef;
  /** The article of the authority's law, in its own words. */
  legal?: LocalizedText;
  /** Other standards the same evidence also answers. */
  reuse: readonly { key: string; titleKey: string; foreign: boolean }[];
}

export interface StandardMeeting {
  /** Academies the standard is asked of, inside reach. */
  academies: number;
  met: number;
  notMet: number;
  notKnown: number;
  /** Named academies that do not meet it, inside reach. */
  notMetAcademies: readonly {
    academy: AcademyRef;
    /** The requirement's id, which opens its drawer (`getEntity({ kind: "requirement" })`). */
    requirementId: string;
    since?: IsoDate;
    /** The case about it, when the caller may open cases. */
    caseId?: string;
    appealOpen?: boolean;
    band: Band;
    score: number | null;
  }[];
  /** The other academies that do not meet it, by office. */
  moreNotMet: readonly { officeId: string; academies: number }[];
  /** The academies in `moreNotMet`, all offices: the server adds it up. */
  moreNotMetTotal: number;
  /** Why some are not known yet. */
  notKnownWhy: { applicants: number; beforeFirstReport: number };
}

export type StandardActivityKind =
  | "draft_started"
  | "draft_changed"
  | "gate_failed"
  | "version_in_force"
  | "publication_requested"
  | "published";

export interface StandardActivity {
  id: string;
  kind: StandardActivityKind;
  at: IsoDateTime | IsoDate;
  by?: OfficialRef;
  /** The second official of a published version. */
  approvedBy?: OfficialRef;
  academy?: AcademyRef;
  params?: TextRef["params"];
  /** A line under the title ("now a gate, volunteers counted"). */
  note?: TextRef;
}

export interface StandardComparison {
  from: { version: string; inForceFrom: IsoDate; to: IsoDate };
  to: { version: string; inForceFrom: IsoDate };
  rows: readonly { field: string; before: TextRef; after: TextRef; changed: boolean }[];
}

/** A change of this standard saved in the draft of the next version. */
export interface StandardDraftChange {
  gate: boolean;
  grace: "keep" | "none";
  why: string;
  by: OfficialRef;
  at: IsoDateTime;
}

export interface StandardView {
  /** Changes on every saved change to this standard. Send it back with `saveStandardChange`. */
  revision: string;
  id: string;
  key: StandardKey;
  titleKey: string;
  workedOutAt: IsoDateTime;
  /**
   * The approval that waits on a change to this standard (`saveStandardChange` held by a chain the
   * authority added), or `null`. While one waits, a second change is refused with `approval_pending`.
   */
  pendingApprovalId: string | null;
  pack: { id: string; version: string; inForceFrom: IsoDate; standards: number };
  /** Its place in the pack: 7 of 28. */
  position: number;
  pillar: PillarKey;
  weight: number;
  pillarWeight: number;
  gate: boolean;
  source: StandardSource;
  renewal: StandardRenewal;
  verifiers: readonly StandardVerifier[];
  facts: StandardFacts;
  /** What one linked academy sees on its Requirements page today. `null` outside reach. */
  example: {
    academy: AcademyRef;
    status: RequirementStatus;
    detail?: TextRef;
  } | null;
  meeting: StandardMeeting;
  /** Newest first. */
  activity: readonly StandardActivity[];
  /** The last two versions side by side, where the standard changed. */
  comparison: StandardComparison | null;
  /** The draft of the next version, when one is open. */
  draft: {
    packId: string;
    version: string;
    /** Whether this standard has a grace period that a change can remove. */
    hasGrace: boolean;
    change: StandardDraftChange | null;
    /** Academies must be told this many days before a version takes effect. */
    noticeDays: number;
  } | null;
  can: { draftChange: boolean };
}

export interface StandardChangeEffect {
  /** Academies that would move to the lowest band (a gate would fail), inside reach. */
  wouldMove: number;
  /** Adults inside the grace today, where the change removes it. */
  staffInGrace?: number;
  byOffice: readonly { officeId: string; academies: number }[];
  /** Named academies among them, inside reach. */
  includes: readonly AcademyRef[];
  more: number;
  workedOutAt: IsoDateTime;
}

export interface SaveStandardChangeInput extends Idempotent, Revisioned {
  standardId: string;
  gate: boolean;
  grace: "keep" | "none";
  /** Goes into the change list academies read. 10 to 500 characters. */
  why: string;
}

/** Everything the publish steps need, worked out for the draft as it stands. */
export interface PackPublishView {
  pack: StandardPackCard;
  against: string;
  /** Changes with each draft save: a publication asked for an older one is `aborted`. */
  revision: string;
  changes: readonly PackChange[];
  unchanged: number;
  today: IsoDate;
  rules: { minNoticeDays: number; graceDays: readonly number[] };
  /**
   * The dates asked about (the draft's own when none were): the server works out the notice,
   * the end of the grace and whether the date is too soon. A screen never does date sums.
   */
  plan: {
    takesEffect: IsoDate;
    graceDays: number;
    graceEnds: IsoDate;
    noticeOn: IsoDate;
    /** Days between the notice and the day it takes effect. */
    noticeDays: number;
    /** The earliest day it can take effect for that notice. */
    earliest: IsoDate;
    tooSoon: boolean;
    /** Score changes after it takes effect are labelled as caused by the pack for this long. */
    labelDays: number;
  };
  notice: {
    academies: number;
    /** Languages the notice is written in. */
    languages: readonly string[];
    /** The notice as academies read it: one line per change. */
    lines: readonly { titleKey: string; text: TextRef }[];
  };
  /** Worked out from last night's figures: counts of academies and adults. */
  predicted: {
    academies: number;
    staffDue: number;
    coverageNowPct: number;
    coverageAfterPct: number;
    workedOutAt: IsoDateTime;
  };
  approver: OfficialRef;
  approverRole: string;
  askedBy: OfficialRef | null;
  checks: readonly { key: string; passed: boolean; value?: TextRef }[];
  publication: PackPublication | null;
  can: { publish: boolean; approve: boolean };
}

export interface PackPublishQuery {
  takesEffect?: IsoDate;
  graceDays?: number;
  noticeOn?: IsoDate;
}

export interface RequestPackPublicationInput extends Idempotent {
  revision: string;
  takesEffect: IsoDate;
  graceDays: number;
  /** The day academies are told; today when absent. */
  noticeOn?: IsoDate;
}

// ---------------------------------------------------------------------------------------------
// Rulebook
// ---------------------------------------------------------------------------------------------

export type RuleStatus = "in_force" | "draft" | "upcoming";

export interface RuleRow {
  /** `R-14`. */
  id: string;
  titleKey: string;
  standards: number;
  since: IsoDate;
  version: number;
  appliesTo: { academies: number; scope: TextRef };
  status: RuleStatus;
  /** The version being drafted, when one is. */
  draftVersion?: number;
}

export interface RulebookView {
  workedOutAt: IsoDateTime;
  rules: readonly RuleRow[];
  draftsInReview: number;
  /** Where the legal references come from, in the authority's own words. */
  legalSource: LocalizedText;
  /** Packs, for the tab beside the rulebook. */
  packs: number;
}

export interface RuleVersion {
  version: number;
  title: TextRef;
  status: "current" | "past" | "draft" | "upcoming";
  from: IsoDate;
  to?: IsoDate;
  approvedBy?: OfficialRef;
}

export interface RuleDraft {
  version: number;
  against: number;
  status: "draft" | "sent";
  changes: readonly {
    /** The article in the authority's own numbering. */
    article: LocalizedText;
    kind: "changed" | "new";
    /** The sentence, with `{n}` for a figure that changed. */
    text: TextRef;
    before?: number;
    after?: number;
  }[];
  impact: {
    academies: number;
    wouldFall: number;
    noticeDays: number;
    appliesFrom: IsoDate;
    byOffice: readonly {
      officeId: string;
      academies: number;
      ofAcademies: number;
      sessions: number;
      ofSessions: number;
    }[];
  };
  /** Who drafted, reviewed and still has to approve it, in order. */
  approval: readonly {
    step: "drafted" | "reviewed" | "waiting" | "sent";
    by: OfficialRef;
    on?: IsoDate;
  }[];
  can: { send: boolean; discard: boolean };
}

export interface RuleView extends RuleRow {
  summary: TextRef;
  legal: LocalizedText;
  packVersion: string;
  /** Who it applies to, as tags. */
  applies: readonly TextRef[];
  /** A split of the academies it applies to, when there is one. */
  split?: TextRef;
  /** Newest first. */
  versions: readonly RuleVersion[];
  draft: RuleDraft | null;
}

export interface StandardsApi {
  listStandardPacks(): Promise<StandardPacksView>;
  /** One pack with its standards. `not_found` for an id that is not a pack of this authority. */
  getStandardPack(query: { packId: string }): Promise<StandardPackView>;
  getStandard(query: { standardId: string }): Promise<StandardView>;
  /** What a change of a standard would do today, before it is saved. */
  getStandardChangeEffect(query: {
    standardId: string;
    gate: boolean;
    grace: "keep" | "none";
  }): Promise<StandardChangeEffect>;
  /**
   * Saves a change of one standard into the draft of the next version. Where the authority
   * governs standard changes with an added approval chain the answer is a `PendingApprovalAnswer`
   * and the draft is not changed until the chain's last approver says yes.
   */
  saveStandardChange(input: SaveStandardChangeInput): Promise<StandardView | PendingApprovalAnswer>;
  getPackPublish(query?: PackPublishQuery): Promise<PackPublishView>;
  /**
   * The first approval: asks for the draft to be published on a date. `invalid_argument` for a
   * date sooner than the notice rule allows; `aborted` when the draft changed since `revision`.
   * Where the authority governs publication with an added approval chain the answer is a
   * `PendingApprovalAnswer` and the publication is not asked for until the chain approves.
   */
  requestPackPublication(
    input: RequestPackPublicationInput,
  ): Promise<PackPublishView | PendingApprovalAnswer>;
  /** The second approval. `failed_precondition` (`same_approver`) for the official who asked. */
  approvePackPublication(input: Idempotent): Promise<PackPublishView>;
  getRulebook(): Promise<RulebookView>;
  getRule(query: { ruleId: string }): Promise<RuleView>;
  sendRuleDraft(input: { ruleId: string } & Idempotent): Promise<RuleView>;
  discardRuleDraft(input: { ruleId: string } & Idempotent): Promise<RuleView>;
}
