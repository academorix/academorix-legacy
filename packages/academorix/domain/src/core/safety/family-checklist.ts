import type { ConsentCenterKind, ConsentState } from "./consent";

/** When an item is due (TASKLIST 4.4): before the first session, within 14 days, or whenever. */
export type ChecklistWhen = "before_first_session" | "within_14_days" | "optional";

export type FamilyChecklistItemId =
  | "medicalCard"
  | "pickupPerson"
  | "signForms"
  | "idDocument"
  | "photoConsent"
  | "dataConsent"
  | "marketingConsent";

export interface FamilyChecklistItem {
  id: FamilyChecklistItemId;
  when: ChecklistWhen;
  done: boolean;
}

export interface FamilyChecklistInput {
  /** `guardian` = a parent's child; `athlete_self` = an adult athlete (18+) on their own login. */
  audience: "guardian" | "athlete_self";
  /** The medical card has at least one emergency contact. */
  hasEmergencyContact: boolean;
  pickupPeople: number;
  /** Signature requests still waiting on the family for this child. */
  pendingSignatures: number;
  /** Document records for this person, by review state. */
  documents: readonly { state: "pending" | "verified" | "rejected" }[];
  consents: Record<ConsentCenterKind, Pick<ConsentState, "at" | "basis" | "adultToAnswer">>;
  /**
   * The academy collects identity documents (module `identityDocuments`; off for pilot academies,
   * owner decision P-2). Off: an adult athlete is never asked for one (backlog U6). Defaults to on
   * for callers that do not say.
   */
  identityDocuments?: boolean;
  /**
   * May this caller decide the consents (the Consent Centre's `canDecide`, the server's answer).
   * R6 (ACA-2584, CTO ruling FIG-88): false for a guardian of an athlete of 18 or more, who only
   * reads them; their list then has no consent to-dos they can't do. Defaults to true.
   */
  canDecideConsents?: boolean;
}

/**
 * The family checklist for one child (or one adult athlete): derived from what the server already
 * holds, so it never goes stale. A consent counts as done once the family recorded a decision
 * either way; a paper form on file (ACA-2584) is not the family's own answer, so it stays to do
 * until the guardian confirms or withdraws it in the Consent Centre. R6 (CTO ruling, 28 Nov):
 * from 18 the athlete decides every consent themself, so on their own list a consent is done only
 * once they answered it (`adultToAnswer` false); their guardian's answer from their childhood
 * stands meanwhile but does not tick it. A guardian who can't decide them any more (the athlete is
 * 18 or more, `canDecideConsents` false) gets no consent items at all: they are the athlete's to do.
 * Pickup people are for a child only; the ID document is for an adult athlete only (a staff review
 * moves it to Verified), and only where the academy collects identity documents.
 */
export function familyChecklist(i: FamilyChecklistInput): FamilyChecklistItem[] {
  const decided = (k: ConsentCenterKind) =>
    i.consents[k].at !== null &&
    (i.consents[k].basis ?? "person") === "person" &&
    !(i.audience === "athlete_self" && i.consents[k].adultToAnswer === true);
  const own: FamilyChecklistItem | null =
    i.audience === "athlete_self"
      ? i.identityDocuments === false
        ? null
        : {
            id: "idDocument",
            when: "before_first_session",
            done: i.documents.some((d) => d.state === "verified"),
          }
      : { id: "pickupPerson", when: "before_first_session", done: i.pickupPeople > 0 };
  const consents: FamilyChecklistItem[] =
    i.canDecideConsents === false
      ? []
      : [
          { id: "photoConsent", when: "within_14_days", done: decided("photo") },
          { id: "dataConsent", when: "within_14_days", done: decided("data_sharing") },
          { id: "marketingConsent", when: "optional", done: decided("marketing") },
        ];
  return [
    { id: "medicalCard", when: "before_first_session", done: i.hasEmergencyContact },
    ...(own ? [own] : []),
    { id: "signForms", when: "before_first_session", done: i.pendingSignatures === 0 },
    ...consents,
  ];
}
