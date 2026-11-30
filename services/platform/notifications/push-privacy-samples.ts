import {
  caseUpdatedIntents,
  concernRaisedIntents,
  documentUpdateIntents,
  expiryReminderIntents,
  incidentReportedIntents,
  injuryStatusIntents,
  latePickupIntents,
  matchIntents,
  pickupBlockedIntents,
  pickupCompletedIntents,
  returnToPlayIntents,
  sessionStageIntents,
  storyPostedIntents,
  type NotificationIntent,
} from "@academorix/domain";

/*
 * Test samples for spec 050 Requirement 15.2 (`push-text.test.ts`, `push-channel-text.test.ts`):
 * every producer of a safeguarding, attendance, document or progress notice, run with a named
 * child, a named collector and a document label. Imported by tests only.
 */

export const at = "2026-11-28T13:05:00Z";
export const athleteId = "ath_layla";
export const guardians = ["usr_guardian"];
/** Anything a lock screen must not show: the child, the collector, the document, the time. */
export const LEAK = /Layla|Sara|Mansoori|Medical form|17:05|grazed|U10 Training|On the pitch/;

/** One notice as `channelText` reads it; `data` is the producer's own (it may name the child). */
export interface NamedNotice {
  category: string;
  kind: string;
  title: string;
  body: string;
  data?: object;
}

/** What the safety, documents, care and match producers send, with every name filled in. */
export function namedNotices(): NamedNotice[] {
  return [
    ...pickupCompletedIntents({
      athleteId,
      athleteFirstName: "Layla",
      eventId: "evt_1",
      pickedUpBy: "Sara Mansoori",
      guardianUserIds: guardians,
      at,
      pickupEventId: "pk_1",
      localTime: "17:05",
    }),
    ...pickupBlockedIntents({
      athleteId,
      athleteFirstName: "Layla",
      eventId: "evt_1",
      leadUserIds: ["usr_lead"],
      guardianUserIds: guardians,
      at,
      pickupEventId: "pk_2",
      localTime: "17:05",
    }),
    ...latePickupIntents({
      eventId: "evt_1",
      waiting: 1,
      minutes: 15,
      endedAt: at,
      recipientUserIds: ["usr_lead"],
      at,
    }),
    ...sessionStageIntents({
      athleteId,
      athleteFirstName: "Layla",
      eventId: "evt_1",
      eventTitle: "U10 Training",
      stage: "checked_in",
      stageLabel: "Checked in",
      guardianUserIds: guardians,
      at,
      localTime: "17:05",
    }),
    ...sessionStageIntents({
      athleteId,
      athleteFirstName: "Layla",
      eventId: "evt_1",
      eventTitle: "U10 Training",
      stage: "on_pitch",
      stageLabel: "On the pitch",
      guardianUserIds: guardians,
      at,
      localTime: "17:05",
    }),
    ...incidentReportedIntents({
      incidentId: "inc_1",
      athleteId,
      athleteFirstName: "Layla",
      guardianUserIds: guardians,
      at,
    }),
    ...concernRaisedIntents({
      caseId: "case_1",
      severity: "immediate_risk",
      dslUserIds: ["usr_dsl"],
      at,
    }),
    ...caseUpdatedIntents({ caseId: "case_1", version: 2, recipientUserIds: ["usr_dsl"], at }),
    ...expiryReminderIntents({
      documentId: "doc_1",
      athleteId,
      athleteFirstName: "Layla",
      documentLabel: "Medical form",
      expiresOn: "2026-12-05",
      threshold: 7,
      guardianUserIds: guardians,
      at,
    }),
    ...documentUpdateIntents({
      documentId: "doc_1",
      athleteId,
      change: "signed",
      documentType: "medical_form",
      recipientUserIds: guardians,
      at,
    }),
    // Written by the documents service itself (signatures.ts, queue.ts), not a domain producer.
    {
      category: "documents",
      kind: "signature_requested",
      title: "Please sign: Medical form",
      body: "For Layla — by 2026-12-05.",
      data: { athleteFirstName: "Layla", documentLabel: "Medical form" },
    },
    {
      category: "documents",
      kind: "document_rejected",
      title: "Medical form was rejected",
      body: "Layla's photo is blurred; please upload it again.",
      data: { documentLabel: "Medical form" },
    },
    ...returnToPlayIntents({
      recordId: "rtp_1",
      athleteId,
      status: "cleared",
      recipientUserIds: guardians,
      at,
    }),
    ...injuryStatusIntents({
      recordId: "inj_1",
      athleteId,
      status: "injured",
      recipientUserIds: guardians,
      at,
    }),
    ...storyPostedIntents({
      draftId: "draft_1",
      trigger: "milestone",
      fixtureId: "fix_1",
      teamName: "U10 Lions",
      at,
      child: { athleteId, firstName: "Layla", recipientUserIds: guardians },
      teamFamilies: [],
    }),
    ...matchIntents({
      kind: "injury_flag",
      eventId: "mle_1",
      fixtureId: "fix_1",
      side: "ours",
      athleteId,
      teamName: "U10 Lions",
      ours: 1,
      theirs: 0,
      minute: 30,
      at,
      optedIn: [],
      scorerGuardians: [],
      scorerSelf: [],
      scorerFirstName: null,
      medicalStaff: ["usr_medic"],
      childGuardians: guardians,
      goalPushOn: true,
      liveOn: true,
    }),
    {
      category: "attendance",
      kind: "absence_streak",
      title: "Layla missed 3 sessions",
      body: "Layla has missed U10 Training three times in a row.",
      data: { athleteFirstName: "Layla", count: 3, teamName: "U10 Lions" },
    },
    {
      category: "progress",
      kind: "assessment_published",
      title: "Layla's assessment is ready",
      body: "Coach grazed knee note",
      data: { athleteFirstName: "Layla" },
    },
  ];
}

/*
 * Match Day goal (ACA-368, CTO ruling 28 Nov): the scorer's own guardian and the scorer themself
 * get the one named push; another family's guardian and a staff member get the team-family goal
 * push, team and score with no child's name. Everyone here turned on "Live match alerts".
 */
export const SCORER_GUARDIAN = "usr_guardian";
export const SCORER_SELF = "usr_layla_self";
export const OTHER_GUARDIAN = "usr_other_guardian";
export const STAFF_MEMBER = "usr_coach";
/** What only the scorer's guardians and the scorer may see: the child's name or athlete id. */
export const NAME_LEAK = /Layla|ath_layla/;

/** One goal by Layla (or by the other team), as `matchIntents` addresses it to each recipient. */
export function goalNotices(side: "ours" | "theirs" = "ours"): NotificationIntent[] {
  return matchIntents({
    kind: "goal",
    eventId: "mle_2",
    fixtureId: "fix_1",
    side,
    athleteId: side === "ours" ? athleteId : null,
    teamName: "U10 Lions",
    ours: 2,
    theirs: 1,
    minute: 34,
    at,
    optedIn: [SCORER_GUARDIAN, SCORER_SELF, OTHER_GUARDIAN, STAFF_MEMBER],
    scorerGuardians: [SCORER_GUARDIAN],
    scorerSelf: [SCORER_SELF],
    scorerFirstName: "Layla",
    medicalStaff: [],
    childGuardians: [],
    goalPushOn: true,
    liveOn: false,
  });
}
