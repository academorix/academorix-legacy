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
  /** `ReportCard.titleKey` / `descriptionKey`, `ScheduledReport.titleKey`, `ReportExport.titleKey`. */
  report: [
    "minister_monthly",
    "licences_expiring",
    "licences_renewals",
    "applications",
    "bands_by_office",
    "staff_credentials",
    "coach_register",
    "training_coverage",
    "safety_numbers",
    "safeguarding_timeliness",
    "emergency_alerts",
    "participation_sport_age",
    "retention_12_months",
    "pathway_counts",
    "girls_in_sport",
    "inspections_findings",
    "cases_enforcement",
    "inspections_this_week",
  ],
  /** `ScheduledReport.lastSend.retried.reasonKey`. */
  reportFailure: ["mail_service_no_answer"],
  /** `MinisterReport.nextMonth.pack.changeKey`. */
  packChange: ["safeguarding_training_yearly"],
  /** `RequestRow.scope.text`: `{inspection}`, `{group, time?}`, `{date, branch}`, `{complaint}`. */
  requestScope: [
    "coach_background_check_in_inspection",
    "session_of_group_on",
    "incident_on_at_branch",
    "complaint_number",
    "coach_credential_self_declared",
  ],
  /** `RequestRow.reasonText` (a request of the sample world; an official's own reason is `reason`). */
  requestReason: [
    "appeal_committee_needs_dates",
    "check_ratio_on_session",
    "check_serious_injury_ratio_first_aid",
    "check_attendance_complaint_day",
    "check_complaint_answered",
    "verify_self_declared_credential",
  ],
  /** `RequestRow.refusal.reason`. */
  requestRefusal: ["not_covered_by_standard"],
  /** Sentences of a shared record: `place`, `whatHappened`, `changedAfter`, `about`, `text`. */
  sharedRecord: [
    "place.pitch",
    "incident.collision_in_drill",
    "incident.wider_cone_layout",
    "complaint.session_times_changed",
    "complaint.answer_times_restored",
  ],
  /** `PublicRegisterEntry.standards.changed.reason` (its `conditions[]` are `licenceCondition`). */
  registerChange: ["sessions_over_ratio"],
  /** `PortalRequirement.detail`. */
  portalDetail: [
    "certificates_expire_upload",
    "sent_usually_answered",
    "counts_half_until_document_checked",
    "counts_half_until_checked",
    "valid_to",
    "valid_to_checked_registry",
  ],
  /** `PortalHome.findings[].title`. */
  portalFinding: ["first_aid_kit_incomplete"],
  /** `PortalHome.documents[].titleKey`. */
  portalDocument: [
    "quarterly_report",
    "premises_approval",
    "trade_licence",
    "insurance_certificate",
  ],
  /** `AssistantSuggestion.id` / `textKey`. */
  assistantQuestion: [
    "first_aid_expired",
    "licences_expiring",
    "athletes_by_sport",
    "safeguarding_month",
    "child_in_incident",
    "draft_monthly_brief",
    "draft_inspection_brief",
  ],
  /** `AssistantAction.id`: what the Assistant offers to draft under an answer or a refusal. */
  assistantAction: ["draft_first_aid_reminder", "draft_case_summary"],
  /** A paragraph of an answer, a refusal's sentence, the "unknown" sentence. */
  assistantText: [
    "first_aid_expired.lead",
    "first_aid_expired.total",
    "licences_expiring.lead",
    "athletes_by_sport.lead",
    "safeguarding_month.lead",
    "draft.licences_expiring",
    "draft.corrective_overdue_office",
    "draft.sport_growth",
    "brief.standing_licence",
    "brief.standing_last_inspection",
    "brief.standing_never_inspected",
    "brief.check_evidence",
    "brief.check_first_aid",
    "brief.check_requirement_in_review",
    "brief.check_staff_files",
    "reminder.academy_line",
    "reminder.ask",
    "case_summary.opened",
    "case_summary.notice",
    "case_summary.warning",
    "case_summary.overdue",
    "case_summary.appeal_late",
    "case_summary.next_steps",
    "case_summary.next.notice",
    "case_summary.next.warning",
    "case_summary.next.fine_reference",
    "case_summary.next.measure",
    "case_summary.next.close",
    "case_summary.decision",
    "refusal.child_name",
    "refusal.outside_reach",
    "refusal.outside_role",
    "refusal.enforcement_decision",
    "unknown",
  ],
  /** A table row's label in an answer. */
  assistantLabel: [
    "figure.concerns_raised",
    "figure.triaged_on_time",
    "figure.referrals_made",
    "figure.academies_with_lead",
    "figure.incidents_12_months",
  ],
  /** `AssistantBlock.columnKeys[]`. */
  assistantColumn: [
    "academy",
    "staff_affected",
    "expired_on",
    "office",
    "coaches_expired",
    "incidents_this_month",
    "expires_on",
    "sport",
    "athletes",
    "share",
    "figure",
    "value",
  ],
  /** `AssistantSource.label`. */
  assistantSource: [
    "staff_credentials",
    "portal_declaration",
    "credentials_by_office",
    "register",
    "participation_figures",
    "safeguarding_figures",
    "incidents_by_kind",
    "corrective_actions",
    "scorecard_and_credentials",
    "inspections_record",
    "requirements",
    "standards_pack",
    "case_record",
  ],
  /** `AssistantAnswer.draft.titleKey`. */
  assistantDraft: ["monthly_brief", "inspection_brief", "first_aid_reminder", "case_summary"],
  /** `AssistantDraftSection.headingKey`. */
  assistantDraftSection: [
    "standing",
    "check_on_site",
    "records_show",
    "we_ask",
    "facts",
    "pack_steps",
  ],
} as const satisfies Record<string, readonly string[]>;

export type OversightTextKeyGroup = keyof typeof OVERSIGHT_TEXT_KEYS;
