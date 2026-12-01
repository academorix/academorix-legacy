import { Topic } from "encore.dev/pubsub";

import type { JobRequestedV1 } from "../../lib/queued-jobs";

/*
 * Events people publishes. Subscribers import only the Topic from here (the one allowed
 * cross-service import). Every message carries `version`; a breaking change is a new topic
 * (`…-v2`), never an edit. Ids are public ids; PII is limited to what a subscriber must show.
 */

/**
 * `people.athlete-registered` v1 — an athlete was registered: created (console create flow,
 * CSV import) or placed from an accepted registration / offer (a known child too). Commerce subscribes: when `membership` is set it creates the
 * membership for `payerUserId` and issues the first invoice (issued today, due in 7 days).
 */
export interface AthleteRegisteredV1 {
  version: 1;
  /** Stable per (athlete, enrollment): redelivery is safe. */
  dedupeKey: string;
  tenantId: string;
  /** The athlete's scope node (its branch once placed) and path. */
  scopeId: string;
  scopePath: string;
  athleteId: string;
  athlete: { firstName: string; lastName: string; dateOfBirth: string };
  guardians: { userId: string; isPrimary: boolean }[];
  enrollment: {
    enrollmentId: string;
    teamId: string;
    seasonId: string;
    sportKey: string;
    startedOn: string;
  } | null;
  /** The first membership to create, when the flow chose a plan. */
  membership: {
    planId: string;
    payerUserId: string;
    /** Additive (row 12.17): a promo code for the first invoice, typed by the reviewer. */
    promoCode?: string | null;
  } | null;
  source: "create" | "import" | "registration" | "offer";
  /** The registration / offer id when `source` is one of those. */
  sourceId: string | null;
  /** Who did it (a user id), or null for the scheduled sweep. */
  actorUserId: string | null;
  occurredAt: string;
  // --- additive (row 15.25): the registration's referral code; marketing attributes it.
  referralCode?: string | null;
}

export const athleteRegistered = new Topic<AthleteRegisteredV1>("athlete-registered", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `people.enrollment-changed` v1 — a placement started or ended (enroll, end, archive,
 * transfer completion). Scheduling (rosters, invitations), commerce (membership follow-up) and
 * structure (window counts) subscribe.
 */
export interface EnrollmentChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  scopePath: string;
  kind: "started" | "ended";
  enrollmentId: string;
  athleteId: string;
  teamId: string;
  seasonId: string;
  sportKey: string;
  /** startedOn for `started`, endedOn for `ended`. */
  on: string;
  endReason: string | null;
  transferId: string | null;
  occurredAt: string;
  // --- additive (2026-09-29, agent-wiring): roster names + squad facts for scheduling / safety.
  athlete?: { firstName: string; lastName: string; dateOfBirth: string } | null;
  jerseyNumber?: number | null;
  /** player | captain | … (studio shows it as the position until positions exist). */
  squadRole?: string;
}

export const enrollmentChanged = new Topic<EnrollmentChangedV1>("enrollment-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `people.guardian-linked` v1 — a guardian was linked to (or unlinked from) an athlete.
 * iam grants / revokes the `guardian` role (own-children) on the tenant root; identity has
 * already been asked for the family membership synchronously.
 */
export interface GuardianLinkedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  userId: string;
  kind: "linked" | "unlinked";
  /** The guardian's remaining linked children in this tenant (0 ⇒ revoke the role). */
  childCount: number;
  /**
   * ACA-2769: the athlete's `facts_seq` after this link change (every link write bumps it under
   * the athlete's row lock, so it follows commit order). A follower ignores an event whose seq is
   * not newer than the last one it applied for this child and guardian. Absent on older events.
   */
  seq?: number;
  occurredAt: string;
}

export const guardianLinked = new Topic<GuardianLinkedV1>("guardian-linked", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `people.offer-changed` v1 — a place offer was sent, answered, withdrawn, extended or expired.
 * Notifications tells the family (push / email) and reminds them before the deadline.
 */
export interface OfferChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  offerId: string;
  kind: "sent" | "accepted" | "declined" | "expired" | "withdrawn" | "extended";
  teamId: string;
  teamName: string;
  guardianUserId: string;
  childFirstName: string;
  expiresAt: string;
  occurredAt: string;
}

export const offerChanged = new Topic<OfferChangedV1>("offer-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `people.registration-decided` v1 — staff accepted, waitlisted or declined a registration request.
 * Notifications tells the guardian (only once a guardian account exists). The decline reason
 * (staff free text) never travels here.
 */
export interface RegistrationDecidedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  registrationId: string;
  decision: "accepted" | "waitlisted" | "declined";
  teamName: string | null;
  guardianUserId: string;
  childFirstName: string;
  occurredAt: string;
}

export const registrationDecided = new Topic<RegistrationDecidedV1>("registration-decided", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `people.lead-message-requested` v1 — staff messaged leads (consent already checked here;
 * skipped leads are not in the message). Notifications delivers it on `channel`.
 */
export interface LeadMessageRequestedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  purpose: "service" | "marketing";
  channel: "email" | "whatsapp" | "sms";
  body: string;
  recipients: {
    leadId: string;
    name: string;
    email: string | null;
    phone: string | null;
    /** Signed one-click opt-out (marketing email only; absent on older messages). */
    unsubscribeUrl?: string | null;
  }[];
  sentByUserId: string;
  occurredAt: string;
}

export const leadMessageRequested = new Topic<LeadMessageRequestedV1>("lead-message-requested", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `people.transfer-changed` v1 — a transfer was requested or decided (approved / rejected /
 * cancelled / completed). front-desk keeps its approvals inbox from it; a decision still goes
 * through `decideTransfer` here.
 */
export interface TransferChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  scopePath: string;
  transferId: string;
  /** requested | approved | rejected | cancelled | completed */
  status: string;
  athleteId: string;
  athleteName: string;
  fromTeamName: string;
  toTeamName: string;
  fromBranchName: string;
  toBranchName: string;
  effectiveOn: string;
  requestedByName: string;
  /** The requester's user id (NL3: told of the decision); optional, so older messages still parse. */
  requestedByUserId?: string | null;
  requestedAt: string;
  occurredAt: string;
}

export const transferChanged = new Topic<TransferChangedV1>("transfer-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `people.document-changed` v1 — a document was added, updated, verified or rejected.
 * front-desk lists unverified ones in its approvals inbox; verification stays here.
 */
export interface DocumentChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  scopePath: string;
  documentId: string;
  /** pending (needs a check) | verified | rejected | archived (out of every check) | deleted (gone) */
  state: "pending" | "verified" | "rejected" | "archived" | "deleted";
  athleteId: string;
  athleteName: string;
  type: string;
  label: string | null;
  expiresOn: string | null;
  uploadedByName: string;
  uploadedAt: string;
  occurredAt: string;
  /**
   * The rest of the record the documents queue shows (added 2026-09-30, BE-2; optional so an
   * older message still parses). The number is masked here — the full value never leaves people.
   */
  details?: {
    issuedOn: string | null;
    uploadedBy: string;
    verifiedBy: string | null;
    verifiedByName: string | null;
    verifiedAt: string | null;
    numberMasked: string | null;
    /** The record that replaced this one (row 2.62; optional so an older message still parses). */
    replacedById?: string | null;
  };
}

export const documentChanged = new Topic<DocumentChangedV1>("document-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `people.athlete-updated` v1 — the athlete facts other services keep beside the id: name, date
 * of birth, gender, the guardians' effective photo consent (every linked guardian said yes),
 * the athlete's own login and status. Published on create, edit, consent change and status
 * change. Development (awards' photo rule, cards) subscribes.
 */
export interface AthleteUpdatedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  scopePath: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  photoConsent: boolean;
  selfUserId: string | null;
  status: string;
  /**
   * Ordering version of this snapshot (additive, optional): `athletes.facts_seq`, a counter that
   * every write to the athlete row or one of its guardian links raises under the athlete's row
   * lock, so it follows commit order (no clock involved); the data and the seq are read in one
   * locked read. Pub/Sub has no order: a subscriber stores the last applied value per athlete
   * and ignores a snapshot whose value is older. Equal (a redelivery) and unversioned messages
   * are never a grant; what each subscriber does with them:
   *  - development: equal seq or no seq → only a `photoConsent: false` lands (and owes the avatar
   *    purge); once versioned, an unversioned message never grants;
   *  - safety: equal seq or no seq (once versioned) → ignored entirely;
   *  - community: equal seq → only a `false` lands; an unversioned message keeps the old clock
   *    rule but can never turn consent on over a versioned state.
   * Side effects (avatar purge, post holds) follow the stored consent, not the message.
   * Absent only on events published before this field existed.
   */
  sourceSeq?: number;
  occurredAt: string;
}

export const athleteUpdated = new Topic<AthleteUpdatedV1>("athlete-updated", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `people.lead-changed` v1 — a CRM lead's funnel facts (no contact details): reports builds
 * the acquisition funnel from it (replaces the interim `reports.syncLead`).
 */
export interface LeadChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  leadId: string;
  stage: string;
  source: string;
  sportKey: string | null;
  branchScopeId: string | null;
  trialBooked: boolean;
  registered: boolean;
  lostReason: string | null;
  createdAt: string;
  occurredAt: string;
}

export const leadChanged = new Topic<LeadChangedV1>("lead-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `people-job-requested` v1 (row 20.14) — a member queued a large import (athletes, guardians);
 * the request returned at once and people's own worker (`jobs.ts`) runs it in the background as
 * that member (their AuthData, captured server-side at request time — never request input),
 * reporting progress on the notifications job. The CSV is not in the message: it waits in
 * people's cache until the worker claims it. Internal to people: no other subscriber.
 *
 * @internal-job — only this service publishes and subscribes; exempt from event versioning.
 */
export const peopleJobRequested = new Topic<JobRequestedV1>("people-job-requested", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `people.trial-video-consent-changed` v1 (AI scope wave 2, `video.trialDay`) — a trialist's video
 * consent on the trial registration was refused or withdrawn. video-analysis subscribes and
 * deletes that trialist's trial clips and stats (and unlinks their track). Ids only: no name.
 */
export interface TrialVideoConsentChangedV1 {
  version: 1;
  tenantId: string;
  candidateId: string;
  slotId: string;
  granted: boolean;
  occurredAt: string;
}

export const trialVideoConsentChanged = new Topic<TrialVideoConsentChangedV1>(
  "trial-video-consent-changed",
  { deliveryGuarantee: "at-least-once" },
);

/**
 * `people.athlete-handed-over` v1 (ACA-2775, `handover.ts`) — an athlete turned 18 in the academy's
 * own day and took over: their consents and data choices are their own, and every guardian link
 * became `former` (no default access). Messaging ends the guardian copy on the athlete's threads.
 * Each former guardian's link also went out as `guardian-linked` `unlinked`, so every read model
 * of guardians already forgets them; this event says why. Ids only: no name, no date of birth.
 * Stable `dedupeKey` per athlete: a redelivery or a rerun of the job is safe.
 */
export interface AthleteHandedOverV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  /** The athlete's own login, or null when they have none yet (they are then invited). */
  selfUserId: string | null;
  /** The guardians whose link became `former` at the handover. */
  formerGuardianUserIds: string[];
  occurredAt: string;
}

export const athleteHandedOver = new Topic<AthleteHandedOverV1>("athlete-handed-over", {
  deliveryGuarantee: "at-least-once",
});
