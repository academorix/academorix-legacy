/*
 * The catalogue keys the server may send, by the field that carries them. The server sends keys,
 * never wording: an app holds the words for each key in every language (and fills the
 * authority's terms in). An app's tests can check its catalogue against this list; the contract
 * suite checks that no adapter sends a key that is not here.
 *
 * A standard's key (`people.first_aid`) names both its title and, in `whatWouldRaise.textKey`,
 * the sentence that says what would raise it.
 */
export const OVERSIGHT_TEXT_KEYS = {
  /** `ScorecardStandard.key` / `titleKey` / `whatWouldRaise.textKey`, `CaseRow.standardKey`. */
  standard: [
    "licensing.trade_licence",
    "licensing.sports_permit",
    "licensing.insurance",
    "licensing.reports_on_time",
    "licensing.policies_published",
    "people.background_check",
    "people.coaching_licence",
    "people.first_aid",
    "people.coach_register",
    "people.head_coach_level",
    "safeguarding.lead_named",
    "safeguarding.training_coverage",
    "safeguarding.triage_on_time",
    "safeguarding.referrals_on_time",
    "safeguarding.no_triage_overdue",
    "health_safety.emergency_plan",
    "health_safety.sessions_within_ratio",
    "health_safety.first_aider_on_session",
    "health_safety.incidents_signed_off",
    "health_safety.equipment_checks",
    "facilities.last_inspection_result",
    "facilities.findings_closed_in_time",
    "facilities.premises_approved",
    "financial.fees_policy_published",
    "financial.money_complaints_resolved",
    "financial.no_overdue_fine",
    "family.family_survey",
    "family.complaints_per_100",
  ],
  /** `ScorecardStandard.detail`: `{count, date}`, `{count, sessions}`. */
  standardDetail: ["expired_on", "in_grace_to", "worked_without"],
  /** `AcademyRequirements.open[].detail`. */
  requirementDetail: ["valid_of", "sent_on", "renewal_overdue", "in_review_count", "report_late"],
  /** `AcademyLicence.conditions[]`. */
  licenceCondition: ["ratio_every_session", "corrective_actions_by"],
  /** `LicenceRenewal.note` (`branch_added` comes with `branchId`). */
  renewalNote: ["after_inspection", "branch_added"],
  /** `ScorecardView.provisional.pillars[].note`. */
  provisionalNote: [
    "days_of_figures",
    "first_visit_done",
    "never_inspected",
    "policies_in_review",
    "survey_opens",
  ],
  /** `ScorecardPillar.why.note`. */
  pillarNote: ["safeguarding_counts_only"],
  /** `RiskRow.reasons[]`, `InspectionPlanOptions.standing.risk[]`. */
  riskReason: [
    "below_ratio_weeks",
    "actions_overdue",
    "gate_failed",
    "measure_in_force",
    "appeal_open",
    "report_late",
    "evidence_verified",
    "notice_ended_no_reply",
    "self_declared",
    "licence_expiring",
    "open_findings",
    "training_renewal_overdue",
  ],
  /** `InspectionKindOption.consequenceKey`. */
  inspectionConsequence: ["planned", "unannounced", "follow_up", "thematic"],
  /** `InspectionPlanOptions.branches[].closedOn[].reasonKey`. */
  closureReason: ["works"],
  /** `CaseRow.titleKey`, `CaseView.titleKey`. */
  caseTitle: [
    "coach_without_background_check",
    "sessions_below_ratio",
    "pool_checks_not_logged",
    "branch_without_premises_approval",
    "report_not_sent",
    "training_renewal_overdue",
    "findings_not_closed",
  ],
  /** `CaseEntry.text`. */
  caseText: [
    "finding.coach_without_background_check",
    "opened.from_critical_finding",
    "opened.from_alert",
    "opened.from_requirement",
    "notice.show_background_checks",
    "notice.run_within_ratio",
    "notice.log_equipment_checks",
    "notice.send_premises_approval",
    "notice.send_report",
    "notice.renew_training",
    "notice.close_findings",
    "recheck.coach_still_assigned",
    "warning.run_within_ratio",
    "warning.log_equipment_checks",
    "measure.pause_new_members",
    "fine.recorded",
    "appeal.filed",
    "appeal.filed_late",
    "evidence.background_check_sent",
    "committee.formed",
    "deadline.corrective_actions_passed",
    "deadline.notice_ended_no_reply",
    "inspection.unannounced_recheck",
    "closed.corrected",
  ],
  /** `CaseEntry.note`. */
  caseEntryNote: [
    "note.coach_taken_off_sessions",
    "note.opened_by_owner",
    "note.notice_ended_no_check",
    "note.on_register_at_once",
    "note.fine_kept_as_reference",
    "note.appeal_in_window",
    "note.gate_stays_until_verified",
    "note.late_appeal_waits",
    "note.not_shown_until_arrival",
    "note.premises_overdue_since",
    "note.opened_no_reply",
  ],
  /** `CaseRow.note` (the line under a case's deadline). */
  caseNote: [
    "hearing_on",
    "actions_overdue",
    "no_reply",
    "report_late",
    "training_renewal_overdue",
  ],
} as const satisfies Record<string, readonly string[]>;

export type OversightTextKeyGroup = keyof typeof OVERSIGHT_TEXT_KEYS;
