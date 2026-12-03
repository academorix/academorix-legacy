/**
 * @file actions.ts
 * @description The typed audit action catalog. `defineAuditActions()` is the factory; the
 * Academorix catalog below is its one definition. An action names what happened
 * (`invoice.refunded`), the kind of record it touches and how long its events
 * are kept — so a writer cannot invent an action string the viewer, the
 * retention sweep or the redaction rules don't know about.
 *
 * Purpose: every audit action and target type the services may record.
 * Boundary: catalog data and its factory only; never writes an event.
 * Runtime: any (services and the console's audit viewer).
 * Governing contract: AGENTS.md PII table (audit log row).
 */
import type { RetentionClass } from "./retention";

/** The kinds of record an audit event can point at. */
export type AuditTargetType =
  | "athlete"
  // messaging, documents & e-signature, medical (agent-care)
  | "message_thread"
  | "message"
  | "document_template"
  | "signature_request"
  | "medical_profile"
  | "clearance"
  | "injury"
  | "guardian_link"
  // Guardian 360 (12.28): the guardian's user id; link events hang off it as their parent.
  | "guardian"
  | "family_invite"
  | "document"
  | "enrollment"
  | "transfer"
  | "consent"
  | "invoice"
  | "finance_alert"
  | "billing_account"
  | "purchase_order"
  | "order"
  | "refund"
  | "return"
  | "dispute"
  | "case"
  | "wallet"
  | "discount"
  | "payment_plan"
  | "payment_method"
  | "season"
  | "registration_window"
  | "age_rule"
  | "branch"
  | "scope"
  | "team"
  | "staff_invite"
  | "grant"
  // ACA-2774: an offer to hand an academy or an organization to a new owner (iam, tenancy)
  | "ownership_transfer"
  // naming the safeguarding lead (ACA-2881): an offer that waits for the person asked
  | "dsl_nomination"
  // the 90-day owner confirmation for the safeguarding lead role (ACA-2885)
  | "dsl_grant_confirmation"
  // a scheduled consistency check that found and repaired drift (ACA-2929): the check's name as the id
  | "consistency_check"
  | "custom_role"
  | "sport"
  | "custom_attribute"
  | "settings"
  // Settings → Integrations & API and Domains (BL 3.1)
  | "api_key"
  | "custom_domain"
  | "verification_case"
  | "verification_evidence"
  // Self-service requirements (ACA-2165, services/platform/tenancy)
  | "agreement"
  | "requirement"
  // OCR / document processing (services/platform/ocr)
  | "ocr_job"
  // wallet passes (services/pay/wallet)
  | "wallet_pass"
  // AI engine (services/platform/ai): one generation, the academy's AI settings
  | "ai_call"
  | "ai_settings"
  // a member's own opt-in to a scheduled AI workflow (id = the workflow kind)
  | "ai_workflow"
  // an outside AI app's consent to read the member's data; a guide the assistant saved
  | "ai_connector_grant"
  | "ai_saved_guide"
  // a member account (services/id/identity): the id only, never the name or email
  // a write the assistant previewed in a chat app, with its approval controls (id = the set)
  | "ai_approval"
  // a write an outside AI app asked for, waiting for (or past) the member's approval (ACA-2723)
  | "ai_outside_approval"
  // a member's switch for one assistant chat channel or the morning brief (id = the channel)
  | "ai_channel"
  | "user"
  | "setting"
  | "medical_card"
  | "pickup_person"
  | "incident"
  | "safeguarding_case"
  | "credential"
  | "policy"
  | "emergency"
  | "lead"
  | "registration"
  | "waitlist_entry"
  | "offer"
  | "trial_booking"
  | "visitor"
  | "day_pass"
  | "cashier_session"
  | "approval_request"
  | "facility"
  | "facility_booking"
  | "session_booking"
  | "session_units"
  | "extra_session"
  | "extra_authorization"
  | "entitlement_exception"
  // care services (agent-be-care)
  | "pickup_event"
  | "file"
  | "person_link"
  | "expense"
  | "vendor"
  | "pay_profile"
  | "staff"
  | "pay_run"
  | "test_session"
  | "pb_suggestion"
  | "pathway"
  | "scouting_note"
  | "coach_note"
  | "prospect"
  | "watch_list"
  | "award_template"
  | "award"
  | "goal"
  | "share_link"
  | "competition"
  | "fixture"
  | "report"
  | "report_schedule"
  // money services (agent-be-money)
  | "membership"
  | "announcement"
  // scheduling, attendance, studio (agent-be-ops)
  | "session"
  | "resource"
  | "rsvp"
  | "calendar_feed"
  | "attendance_register"
  | "studio_board"
  | "drill"
  | "session_plan"
  | "lineup"
  | "studio_formation"
  | "studio_prop"
  | "studio_season_plan"
  // row 2.34: curricula, gradings, ladders, recurring hires
  | "curriculum"
  | "grading"
  | "ladder"
  | "ladder_challenge"
  | "facility_hire_series"
  // Venue in 3D: a venue's shape (ADR 0058)
  | "venue"
  // Planner by Academorix: a plan for a new venue or a change (services/planner/planner)
  | "venue_plan"
  // Venue income (wave 6): the academy's hire extras and quotes (a quote holds a hirer's contact: never in a record)
  | "hire_extra"
  | "hire_package"
  | "hire_quote"
  // Venue cameras (ACA-2830 / ACA-2832): a camera and a session's recording switch; never a key or a person
  | "venue_camera"
  // The venue recorder (ACA-2832): a recorder and its pairing codes; never a code or a credential
  | "venue_recorder"
  // Camera planning on a venue's plan (LV13): a planned camera, places and numbers only, nothing that records
  | "planned_camera"
  // A session's recording, filed as its match video or set aside (ACA-2832): ids, words and counts only
  | "camera_session_video"
  // integrations + Academorix ID registry (agent-be-integrations)
  | "wearable_connection"
  | "epts_request"
  // video analysis (phase 5a, ADR 0041)
  | "video_match"
  // player highlight reels (video.highlights)
  | "video_highlight"
  | "season_reel"
  | "scoreboard_link"
  // trial-day assessment from video (video.trialDay)
  | "video_trial"
  // skills challenges (AI scope wave 2, video.skillsChallenges)
  | "skill_challenge"
  | "skill_attempt"
  | "calendar_connection"
  | "connect_account"
  | "global_person"
  // support access (spec 046)
  | "support_grant"
  | "support_session"
  | "support_ticket"
  // the desktop app's own session (backlog 3D.4, services/id/identity/src/modules/identity/actions/desktop-sign-in.action.ts)
  | "desktop_session"
  // an outside assistant's OAuth grant (identity/oauth, ACA-2714)
  | "oauth_grant"
  // marketing (spec 048)
  | "campaign"
  | "audience"
  | "marketing_template"
  | "marketing_automation"
  | "marketing_consent"
  | "contact_import"
  | "provider_config"
  // the Meta ad-account connector and Boost (ACA-1521)
  | "meta_ad_connection"
  | "boost"
  // activity + record identity (spec 056)
  | "comment"
  | "record_qr"
  | "access_credential"
  | "gate"
  | "ledger"
  | "referral"
  | "region"
  | "short_link"
  | "site"
  | "site_assistant_draft"
  | "site_form_request"
  | "site_forms"
  | "site_schedule"
  | "workflow_run"
  // notifications' background jobs: a failed job the member discarded (ACA-2467)
  | "background_job"
  | "webhook_endpoint"
  | "form_definition"
  // workforce: duty rota, swaps, availability, leave, clocking (services/workforce/workforce)
  | "workforce_shift"
  | "workforce_template"
  | "workforce_rota"
  | "workforce_swap"
  | "workforce_availability"
  | "workforce_leave"
  | "workforce_leave_balance"
  | "workforce_clock"
  // media day: an AI studio portrait job (services/showcase/mediaday)
  | "workforce_handover"
  | "workforce_status"
  | "portrait"
  // media day sets (ACA-867): the academy look, a team set, a reference photo, the processing yes
  | "media_day_look"
  | "media_day_set"
  | "media_day_reference_photo"
  | "media_day_processing"
  // academy community (spec 055, services/community/community)
  | "workforce_task"
  | "workforce_task_template"
  | "workforce_device"
  | "workforce_presence"
  // Showcase (spec 059, services/comms/showcase): a piece, a render job, a rendered output
  | "showcase_piece"
  | "showcase_job"
  | "showcase_output"
  | "community_post"
  | "community_comment"
  | "community_live"
  | "community_rules"
  | "community_member";

export const AUDIT_TARGET_LABELS: Record<AuditTargetType, string> = {
  support_grant: "Support access",
  custom_role: "Custom role",
  support_session: "Support session",
  support_ticket: "Support request",
  desktop_session: "Desktop app session",
  oauth_grant: "Outside app connection (OAuth)",
  athlete: "Athlete",
  message_thread: "Message thread",
  message: "Message",
  document_template: "Form template",
  signature_request: "Signature request",
  medical_profile: "Medical profile",
  clearance: "Medical clearance",
  injury: "Injury",
  guardian_link: "Guardian link",
  guardian: "Guardian",
  family_invite: "Family invite",
  document: "Document",
  enrollment: "Enrollment",
  transfer: "Transfer",
  consent: "Consent",
  invoice: "Invoice",
  finance_alert: "Finance alert",
  billing_account: "School billing account",
  purchase_order: "Purchase order",
  order: "Order",
  refund: "Refund",
  return: "Return",
  dispute: "Dispute",
  case: "Case",
  wallet: "Wallet",
  discount: "Discount",
  payment_plan: "Payment plan",
  payment_method: "Payment method",
  season: "Season",
  registration_window: "Registration window",
  age_rule: "Age rule",
  branch: "Branch",
  scope: "Scope",
  team: "Team",
  staff_invite: "Staff invite",
  grant: "Access grant",
  ownership_transfer: "Ownership transfer",
  dsl_nomination: "Safeguarding lead request",
  dsl_grant_confirmation: "Safeguarding lead confirmation",
  consistency_check: "Consistency check",
  sport: "Sport",
  custom_attribute: "Custom field",
  settings: "Settings",
  setting: "Setting",
  api_key: "API key",
  custom_domain: "Custom domain",
  verification_case: "Identity check",
  verification_evidence: "Identity check evidence",
  agreement: "Agreement",
  requirement: "Requirement",
  ocr_job: "Document scan",
  wallet_pass: "Wallet pass",
  ai_call: "AI draft",
  ai_settings: "AI settings",
  ai_workflow: "AI workflow",
  ai_connector_grant: "AI app connection",
  ai_saved_guide: "Saved guide",
  ai_approval: "AI approval in a chat app",
  ai_outside_approval: "Outside AI app approval",
  ai_channel: "AI chat channel",
  user: "Member",
  medical_card: "Medical card",
  pickup_person: "Pickup person",
  incident: "Incident report",
  safeguarding_case: "Safeguarding record",
  credential: "Staff credential",
  policy: "Policy",
  emergency: "Emergency broadcast",
  expense: "Expense",
  vendor: "Vendor",
  pay_profile: "Pay profile",
  staff: "Staff member",
  pay_run: "Pay run",
  lead: "Lead",
  registration: "Registration",
  waitlist_entry: "Waitlist entry",
  offer: "Place offer",
  trial_booking: "Trial booking",
  visitor: "Visitor",
  day_pass: "Day pass",
  cashier_session: "Cashier session",
  approval_request: "Approval request",
  facility: "Facility",
  facility_booking: "Facility booking",
  session_booking: "Session booking",
  session_units: "Session units",
  extra_session: "Extra session",
  extra_authorization: "Extra-session authorization",
  entitlement_exception: "Entitlement exception",
  pickup_event: "Pickup",
  file: "File",
  person_link: "Academorix ID link",
  test_session: "Performance-test session",
  pb_suggestion: "Personal-best card suggestion",
  pathway: "Pathway",
  scouting_note: "Scouting note",
  coach_note: "Coach note",
  prospect: "Prospect",
  watch_list: "Watch list",
  award_template: "Award template",
  award: "Award",
  goal: "Goal",
  share_link: "Share link",
  competition: "Competition",
  fixture: "Fixture",
  report: "Report",
  report_schedule: "Scheduled report",
  session: "Session",
  resource: "Resource",
  rsvp: "RSVP",
  calendar_feed: "Calendar feed",
  attendance_register: "Attendance register",
  studio_board: "Studio board",
  drill: "Drill",
  session_plan: "Session plan",
  curriculum: "Curriculum",
  grading: "Grading",
  ladder: "Ladder",
  ladder_challenge: "Ladder challenge",
  facility_hire_series: "Recurring hire",
  venue: "Venue",
  venue_plan: "Venue plan",
  hire_extra: "Hire extra",
  hire_package: "Event or party package",
  hire_quote: "Hire quote",
  venue_camera: "Venue camera",
  venue_recorder: "Venue recorder",
  planned_camera: "Planned camera",
  camera_session_video: "Session recording",
  lineup: "Lineup",
  studio_formation: "Formation",
  studio_prop: "Studio prop",
  studio_season_plan: "Season plan",
  wearable_connection: "Wearable connection",
  epts_request: "EPTS timeline request",
  video_match: "Match video analysis",
  video_highlight: "Player highlight reel",
  season_reel: "Season in review reel",
  scoreboard_link: "Live scoreboard link",
  video_trial: "Trial-day video",
  skill_challenge: "Skills challenge",
  skill_attempt: "Skills challenge attempt",
  calendar_connection: "Calendar connection",
  connect_account: "Payout account",
  global_person: "Academorix ID",
  membership: "Membership",
  announcement: "Announcement",
  campaign: "Campaign",
  audience: "Audience",
  marketing_template: "Marketing template",
  marketing_automation: "Marketing automation",
  marketing_consent: "Marketing consent",
  contact_import: "Contact import",
  provider_config: "Messaging provider",
  meta_ad_connection: "Meta ad account",
  boost: "Boost",
  comment: "Comment",
  record_qr: "Record QR code",
  access_credential: "Access band",
  gate: "Gate",
  ledger: "Ledger",
  referral: "Referral",
  region: "Region",
  short_link: "Short link",
  site: "Website",
  site_assistant_draft: "Website Assistant draft",
  site_form_request: "Website form request",
  site_forms: "Website forms",
  site_schedule: "Scheduled publish",
  workflow_run: "Background workflow",
  background_job: "Background job",
  webhook_endpoint: "Webhook endpoint",
  form_definition: "Form",
  workforce_shift: "Duty shift",
  workforce_template: "Shift template",
  workforce_rota: "Duty rota",
  workforce_swap: "Shift swap",
  workforce_availability: "Availability",
  workforce_leave: "Leave request",
  workforce_leave_balance: "Leave entitlement",
  workforce_clock: "Clock event",
  workforce_handover: "Shift handover",
  workforce_status: "Staff status",
  portrait: "AI portrait",
  media_day_look: "Media day look",
  media_day_set: "Media day team set",
  media_day_reference_photo: "Media day reference photo",
  media_day_processing: "Media day processing terms",
  workforce_task: "Duty task",
  workforce_task_template: "Task template",
  workforce_device: "Staff phone",
  workforce_presence: "Presence proof",
  showcase_piece: "Showcase piece",
  showcase_job: "Showcase render",
  showcase_output: "Showcase output",
  community_post: "Community post",
  community_comment: "Community comment",
  community_live: "Community live stream",
  community_rules: "Community rules",
  community_member: "Community member",
};

/** Which area of the product an action belongs to (the viewer's module filter). */
export type AuditModule =
  | "athletes"
  | "communication"
  | "marketing"
  | "medical"
  | "enrollment"
  | "billing"
  | "structure"
  | "safety"
  | "settings"
  | "front_desk"
  | "facilities"
  | "development"
  | "reports"
  | "scheduling"
  | "access";

/** `view` actions are reads of sensitive records — they feed the access log. */
export type AuditVerb = "create" | "update" | "delete" | "transition" | "view" | "export";

export interface AuditActionSpec {
  label: string;
  module: AuditModule;
  target: AuditTargetType;
  verb: AuditVerb;
  retention: RetentionClass;
}

/**
 * Freeze a catalog and keep its keys as a literal union: `keyof typeof catalog`
 * is the `AuditAction` type every writer is checked against.
 */
export function defineAuditActions<const T extends Record<string, AuditActionSpec>>(
  catalog: T,
): Readonly<T> {
  for (const [key, spec] of Object.entries(catalog)) {
    if (!/^[a-z_]+\.[a-z_]+$/.test(key))
      throw new Error(`Audit action "${key}" must be "<noun>.<past_tense_verb>"`);
    if (!spec.label.trim()) throw new Error(`Audit action "${key}" needs a label`);
  }
  return Object.freeze(catalog);
}

const a = (
  label: string,
  module: AuditModule,
  target: AuditTargetType,
  verb: AuditVerb,
  retention: RetentionClass = "standard",
): AuditActionSpec => ({ label, module, target, verb, retention });

export const AUDIT_ACTIONS = defineAuditActions({
  // athletes
  "athlete.created": a("Athlete registered", "athletes", "athlete", "create"),
  "athlete.updated": a("Athlete updated", "athletes", "athlete", "update"),
  "athlete.status_changed": a("Athlete status changed", "athletes", "athlete", "transition"),
  "athlete_login.unlinked": a("Athlete's own login unlinked", "athletes", "athlete", "delete"),
  // ACA-2775: an athlete's own login (13+ by the academy's rule) and the 18th-birthday handover
  // (services/academorix/people/src/modules/athletes/actions/own-login-invites.ts, handover.ts); ids, counts and codes only.
  "athlete_login.invited": a(
    "Athlete invited to their own login",
    "athletes",
    "family_invite",
    "create",
    "security",
  ),
  "athlete_login.approved": a(
    "Guardian approved an athlete's own login",
    "athletes",
    "family_invite",
    "transition",
    "security",
  ),
  "athlete_login.refused": a(
    "Guardian refused an athlete's own login",
    "athletes",
    "family_invite",
    "transition",
    "security",
  ),
  "athlete_login.linked": a(
    "Athlete's own login linked",
    "athletes",
    "athlete",
    "transition",
    "security",
  ),
  "athlete.handover_notice": a(
    "Athlete and guardians told about the 18th-birthday handover",
    "athletes",
    "athlete",
    "transition",
  ),
  "athlete.handed_over": a(
    "Athlete took over their own account at 18",
    "athletes",
    "athlete",
    "transition",
    "security",
  ),
  "guardian_link.shared": a(
    "Athlete changed what a former guardian sees",
    "athletes",
    "guardian_link",
    "update",
    "security",
  ),
  // ACA-2776: a guardian helped a minor back into their own login (services/academorix/people/
  // own-login-help.ts): sessions ended, passkeys removed, a new sign-in invite. Ids and counts only.
  "athlete_login.helped": a(
    "Guardian helped an athlete back into their own login",
    "athletes",
    "athlete",
    "update",
    "security",
  ),
  // A member's account erased: their contact details cleared from the academy's people records
  // (services/academorix/people/src/modules/guardians/listeners/member-erasure.listener.ts); ids and counts only.
  "people_member.erased": a("Member's contact details erased", "athletes", "user", "delete"),
  // Same account erasure in the other services: ids and counts only, never a value.
  "messaging_member.erased": a(
    "Member's name on message threads erased",
    "communication",
    "user",
    "delete",
    "safeguarding",
  ),
  // ACA-2775: an athlete took over at 18; the guardian copy on their threads ended (messaging
  // handover.ts). Ids and counts only; the messages stay (evidence).
  "messaging_guardian_copy.ended": a(
    "Guardian copy ended on an adult athlete's threads",
    "communication",
    "athlete",
    "transition",
    "safeguarding",
  ),
  "safety_member.erased": a(
    "Member's safety directory details erased",
    "safety",
    "user",
    "delete",
    "safeguarding",
  ),
  // Medical, split by whose data (ACA-2018): an adult athlete's card and profile erased and clinical
  // records kept under a recorded legal hold; a guardian's identifiers anonymised. Counts only.
  "medical_member.erased": a(
    "Member's medical card erased or authorship anonymised",
    "safety",
    "user",
    "delete",
    "safeguarding",
  ),
  "notifications_member.erased": a(
    "Member's devices and delivery hashes erased",
    "communication",
    "user",
    "delete",
  ),
  // The member's website asks, quotes and documents erased (academorix/marketing/src/modules/site/listeners/site-asks-erasure.listener.ts):
  // counts only
  "site_asks.account_erased": a("Member's website asks erased", "settings", "user", "delete"),
  "special_card.awarded": a("Special card awarded", "development", "athlete", "create"),
  "card_photo.set": a("Player card photo set", "development", "athlete", "update"),
  "card_photo.removed": a("Player card photo removed", "development", "athlete", "update"),
  "card_avatar.created": a("Player avatar created", "development", "athlete", "update"),
  "card_avatar.removed": a("Player avatar removed", "development", "athlete", "update"),
  "card_settings.updated": a("Player card settings updated", "development", "settings", "update"),
  "norm_table.updated": a("Performance norms updated", "development", "settings", "update"),
  "athlete.imported": a("Athletes imported", "athletes", "athlete", "create"),
  "athlete.import_undone": a("Imported athletes archived", "athletes", "athlete", "transition"),
  "guardian_link.saved": a("Guardian link saved", "athletes", "guardian_link", "update"),
  "guardian_link.removed": a("Guardian link removed", "athletes", "guardian_link", "delete"),
  "guardian_link.suspended": a(
    "Guardian link suspended",
    "athletes",
    "guardian_link",
    "transition",
  ),
  "guardian_link.reactivated": a(
    "Guardian link reactivated",
    "athletes",
    "guardian_link",
    "transition",
  ),
  // ACA-2769 b1: the person's access to the academy ended; the link is kept for the record
  // (category only, never a detail).
  "guardian_link.ended": a("Guardian link ended", "athletes", "guardian_link", "transition"),
  "family_invite.sent": a("Family invite sent", "athletes", "family_invite", "create", "security"),
  "family_invite.accepted": a(
    "Family invite accepted",
    "athletes",
    "family_invite",
    "transition",
    "security",
  ),
  "family_invite.declined": a(
    "Family invite declined",
    "athletes",
    "family_invite",
    "transition",
    "security",
  ),
  "family_invite.revoked": a(
    "Family invite revoked",
    "athletes",
    "family_invite",
    "transition",
    "security",
  ),
  "family_invite.email_changed": a(
    "Family invite address changed",
    "athletes",
    "family_invite",
    "update",
    "security",
  ),
  "family_invite.paper_confirmed": a(
    "Family confirmed on paper",
    "athletes",
    "family_invite",
    "transition",
    "security",
  ),
  // ACA-2769 b1: an invite for a guardian whose access ended waits for staff; staff confirmed the
  // return after seeing the earlier end's date and category (who confirmed; no detail).
  "family_invite.awaiting_readmission": a(
    "Family invite waiting for the academy",
    "athletes",
    "family_invite",
    "create",
    "security",
  ),
  "family_invite.readmission_confirmed": a(
    "Guardian's return confirmed",
    "athletes",
    "family_invite",
    "transition",
    "security",
  ),
  // ACA-2769 k2 ADDITIONS (2): an invite waiting for staff to confirm a guardian's return was
  // revoked by staff or declined by the person; the hold stays. Ids and the category only. Both
  // readmission events are what the DSL's readmission view (audit readmissionAudit) shows.
  "family_invite.readmission_declined": a(
    "Guardian's return declined",
    "athletes",
    "family_invite",
    "transition",
    "security",
  ),
  // ACA-2769 k1: the daily purge cleared return-hold address keys 12 months after their hold
  // opened (people return-hold-address-key-purge.ts): the academy and a count, never a key or a person.
  "guardian.return_keys_purged": a(
    "Guardian return-hold address keys cleared (retention)",
    "athletes",
    "guardian",
    "delete",
    "security",
  ),
  "consent.changed": a("Consents changed", "athletes", "consent", "update"),
  // ACA-2584 (CTO ruling, FIG-88): staff put a guardian's signed paper form on file (never the
  // guardian's own consent); people's staff-recorded consents migrated as legacy paper.
  "consent.paper_form_recorded": a(
    "Paper consent form put on file",
    "athletes",
    "consent",
    "create",
  ),
  "consent.legacy_migrated": a(
    "Staff-recorded consents migrated as legacy paper",
    "athletes",
    "consent",
    "create",
  ),
  "document.added": a("Document added", "athletes", "document", "create"),
  "document.updated": a("Document updated", "athletes", "document", "update"),
  "document.verified": a("Document verified", "athletes", "document", "transition"),
  "document.deleted": a("Document deleted", "athletes", "document", "delete"),
  "enrollment.created": a("Enrolled", "athletes", "enrollment", "create"),
  "enrollment.ended": a("Enrollment ended", "athletes", "enrollment", "transition"),
  "enrollment.updated": a("Roster details changed", "athletes", "enrollment", "update"),
  "transfer.requested": a("Transfer requested", "athletes", "transfer", "create"),
  "transfer.decided": a("Transfer decided", "athletes", "transfer", "transition"),
  "transfer.completed": a("Transfer completed", "athletes", "transfer", "transition"),
  // billing / commerce
  "invoice.paid": a("Invoice paid", "billing", "invoice", "transition", "financial"),
  "order.created": a("Order created", "billing", "order", "create", "financial"),
  "order.transitioned": a("Order status changed", "billing", "order", "transition", "financial"),
  "refund.issued": a("Refund issued", "billing", "refund", "create", "financial"),
  // reporting-currency FX (row 2.48): a manual rate entered, a frozen-rate backfill run
  "fx.rate_set": a("Exchange rate set", "billing", "settings", "create", "financial"),
  "fx.backfilled": a("Exchange rates backfilled", "billing", "settings", "update", "financial"),
  "refund.requested": a("Refund requested", "billing", "refund", "create", "financial"),
  "refund.decided": a("Refund decided", "billing", "refund", "transition", "financial"),
  "wallet.adjusted": a("Wallet adjusted", "billing", "wallet", "update", "financial"),
  // finance ops (expenses + payroll)
  "expense.submitted": a("Expense submitted", "billing", "expense", "create", "financial"),
  "expense.decided": a("Expense decided", "billing", "expense", "transition", "financial"),
  "expense.paid": a("Expense paid", "billing", "expense", "transition", "financial"),
  // Mileage claims (ACA-1507; flag `finance.mileageClaims`): the academy's rate a km and the
  // category; a claim itself is `expense.submitted` plus its distance in metres (never a route).
  "mileage_policy.set": a("Mileage rate set", "billing", "settings", "update", "financial"),
  "expense.mileage_claimed": a("Mileage claimed", "billing", "expense", "create", "financial"),
  "vendor.saved": a("Vendor saved", "billing", "vendor", "update", "financial"),
  "pay_profile.saved": a("Pay profile saved", "billing", "pay_profile", "update", "financial"),
  "staff_record.saved": a("Staff file updated", "billing", "staff", "update", "financial"),
  "staff_record.archived": a(
    "Staff file entry archived",
    "billing",
    "staff",
    "delete",
    "financial",
  ),
  "pay_run.prepared": a("Pay run prepared", "billing", "pay_run", "create", "financial"),
  "pay_run.approved": a("Pay run approved", "billing", "pay_run", "transition", "financial"),
  "pay_run.exported": a("Payroll file exported", "billing", "pay_run", "export", "financial"),
  "pay_run.paid": a("Pay run paid", "billing", "pay_run", "transition", "financial"),
  "discount.saved": a("Discount saved", "billing", "discount", "update", "financial"),
  "payment_plan.created": a(
    "Payment plan created",
    "billing",
    "payment_plan",
    "create",
    "financial",
  ),
  "payment_plan.cancelled": a(
    "Payment plan cancelled",
    "billing",
    "payment_plan",
    "transition",
    "financial",
  ),
  "dispute.accepted": a("Dispute accepted", "billing", "dispute", "transition", "financial"),
  // School billing accounts (ACA-783, services/pay/commerce/src/modules/commerce/actions/api-schools.ts): ids, counts and
  // field names only, never the contact's name or email or the tax number
  "billing_account.saved": a(
    "School billing account saved",
    "billing",
    "billing_account",
    "update",
  ),
  "billing_account.athlete_attached": a(
    "Athlete attached to a school billing account",
    "billing",
    "billing_account",
    "update",
  ),
  "billing_account.athlete_detached": a(
    "Athlete detached from a school billing account",
    "billing",
    "billing_account",
    "update",
  ),
  "purchase_order.saved": a("Purchase order saved", "billing", "purchase_order", "update"),
  // School invoices (ACA-783, services/pay/commerce/src/modules/commerce/actions/api-school-invoices.ts): ids, kind, totals and
  // counts; the invoice itself is audited as invoice.issued
  "school_invoice.issued": a("School invoice issued", "billing", "invoice", "create", "financial"),
  // Shop collections (ACA-774, services/pay/commerce/src/modules/shop/actions/collections.action.ts): ids and counts only
  "shop.collection_saved": a("Shop collection saved", "billing", "settings", "update"),
  "shop.collection_published": a("Shop collection published", "billing", "settings", "transition"),
  // Shop stock per branch (ACA-774, services/pay/commerce/src/modules/shop/actions/stock.ts): ids and counts, never the note
  "shop.stock_moved": a("Shop stock moved", "billing", "settings", "update"),
  "shop.stock_transferred": a("Shop stock transferred", "billing", "settings", "update"),
  "shop.stock_low_at_set": a("Shop stock low level set", "billing", "settings", "update"),
  // Shop stocktakes (ACA-776, services/pay/commerce/src/modules/shop/actions/stocktake.ts): ids and counts, never the note
  "shop.stocktake_opened": a("Shop stocktake opened", "billing", "settings", "create"),
  "shop.stocktake_posted": a("Shop stocktake posted", "billing", "settings", "transition"),
  "shop.stocktake_cancelled": a("Shop stocktake cancelled", "billing", "settings", "transition"),
  // Kit handed out from stock at registration (ACA-1912, services/pay/commerce/src/modules/shop/actions/kit-issues.ts):
  // ids and counts only, never the note, a size or a name
  "shop.kit_issued": a("Kit handed out at registration", "billing", "registration", "create"),
  "shop.kit_issue_reversed": a(
    "Registration kit put back",
    "billing",
    "registration",
    "transition",
  ),
  // money services (agent-be-money): the Encore commerce / notifications services
  "invoice.issued": a("Invoice issued", "billing", "invoice", "create", "financial"),
  "invoice.reminder_sent": a("Invoice reminder sent", "billing", "invoice", "update", "financial"),
  "dispute.evidence_added": a(
    "Dispute evidence added",
    "billing",
    "dispute",
    "update",
    "financial",
  ),
  "connect.account_created": a(
    "Payout account created",
    "billing",
    "connect_account",
    "create",
    "financial",
  ),
  "connect.account_linked": a(
    "Existing Stripe account linked",
    "billing",
    "connect_account",
    "create",
    "financial",
  ),
  "connect.account_updated": a(
    "Payout account updated",
    "billing",
    "connect_account",
    "update",
    "financial",
  ),
  // ACA-2792 wave h5: the card terminal's Stripe location on the academy's account (ids and the desk's name only)
  "connect.terminal_location_set": a(
    "Card terminal location set",
    "billing",
    "connect_account",
    "update",
    "financial",
  ),
  "connect.drift_detected": a(
    "Payout account out of balance with Stripe",
    "billing",
    "connect_account",
    "update",
    "financial",
  ),
  "connect.payout_failed": a(
    "Payout failed",
    "billing",
    "connect_account",
    "transition",
    "financial",
  ),
  "invoice.voided": a("Invoice voided", "billing", "invoice", "transition", "financial"),
  "invoice.payment_failed": a("Payment failed", "billing", "invoice", "transition", "financial"),
  // a payment reversed (a lost dispute or a failed bank payment after it was marked paid)
  "invoice.payment_reversed": a(
    "Payment reversed",
    "billing",
    "invoice",
    "transition",
    "financial",
  ),
  // finance alerts (money line): a staff member marks an alert dealt with
  "finance_alert.resolved": a(
    "Finance alert resolved",
    "billing",
    "finance_alert",
    "transition",
    "financial",
  ),
  // ACA-2442: reception charged the payer's saved card (consent recorded on the entry)
  "invoice.card_on_file_charged": a(
    "Card on file charged at the desk",
    "billing",
    "invoice",
    "create",
    "financial",
  ),
  // ACA-2792 wave h5: a card-present payment (Stripe Terminal) started at the desk; the card stays in the reader
  "invoice.terminal_payment_started": a(
    "Card terminal payment started at the desk",
    "billing",
    "invoice",
    "create",
    "financial",
  ),
  "invoice.payment_link_created": a(
    "Payment link sent",
    "billing",
    "invoice",
    "create",
    "financial",
  ),
  "credit_note.issued": a("Credit note issued", "billing", "invoice", "create", "financial"),
  "debit_note.issued": a("Debit note issued", "billing", "invoice", "create", "financial"),
  "invoice.late_fee_charged": a("Late fee charged", "billing", "invoice", "create", "financial"),
  "refund.failed": a("Refund failed", "billing", "refund", "transition", "financial"),
  "refund.recorded": a("Refund recorded", "billing", "refund", "create", "financial"),
  "refund.resolved": a("Refund resolved", "billing", "refund", "transition", "financial"),
  "refund.paid_out": a("Refund paid out", "billing", "refund", "transition", "financial"),
  "wallet.credit_expired": a("Wallet credit expired", "billing", "wallet", "update", "financial"),
  "session_units.expired": a(
    "Session units expired",
    "billing",
    "session_units",
    "update",
    "financial",
  ),
  "session_units.carried_over": a(
    "Session units carried over",
    "billing",
    "session_units",
    "update",
    "financial",
  ),
  "extra_session.created": a(
    "Extra session recorded",
    "billing",
    "extra_session",
    "create",
    "financial",
  ),
  "extra_session.approved": a(
    "Extra session approved",
    "billing",
    "extra_session",
    "transition",
    "financial",
  ),
  "extra_session.waived": a(
    "Extra session waived",
    "billing",
    "extra_session",
    "transition",
    "financial",
  ),
  "extra_session.voided": a(
    "Extra session voided",
    "billing",
    "extra_session",
    "transition",
    "financial",
  ),
  "extra_session.authorized": a(
    "Extra session authorized by the family",
    "billing",
    "extra_session",
    "transition",
    "financial",
  ),
  "entitlement_exception.raised": a(
    "Session-units exception raised",
    "billing",
    "entitlement_exception",
    "create",
    "financial",
  ),
  "entitlement_exception.resolved": a(
    "Session-units exception resolved",
    "billing",
    "entitlement_exception",
    "transition",
    "financial",
  ),
  "session_pack.ordered": a(
    "Session pack ordered",
    "billing",
    "session_units",
    "create",
    "financial",
  ),
  "extra_authorization.given": a(
    "Extra sessions authorized",
    "billing",
    "extra_authorization",
    "create",
    "financial",
  ),
  "extra_authorization.revoked": a(
    "Extra-session authorization revoked",
    "billing",
    "extra_authorization",
    "update",
    "financial",
  ),
  "entitlement.adjusted": a(
    "Session units adjusted",
    "billing",
    "session_units",
    "update",
    "financial",
  ),
  "entitlement.exception_granted": a(
    "Session units exception granted",
    "billing",
    "session_units",
    "create",
    "financial",
  ),
  // family billing day 1: a free trial's units, a pay-as-you-go session left for staff, a refunded
  // pack's unused units taken back
  "entitlement.trial_granted": a(
    "Trial session units granted",
    "billing",
    "session_units",
    "create",
    "financial",
  ),
  "extra_session.sent_to_review": a(
    "Extra session sent for review",
    "billing",
    "extra_session",
    "transition",
    "financial",
  ),
  "session_pack.credits_reversed": a(
    "Session pack units reversed",
    "billing",
    "session_units",
    "update",
    "financial",
  ),
  "return.requested": a("Return requested", "billing", "return", "create", "financial"),
  "return.advanced": a("Return status changed", "billing", "return", "transition", "financial"),
  "dispute.opened": a("Dispute opened", "billing", "dispute", "create", "financial"),
  "dispute.evidence_submitted": a(
    "Dispute evidence submitted",
    "billing",
    "dispute",
    "update",
    "financial",
  ),
  "case.opened": a("Case opened", "billing", "case", "create", "financial"),
  "case.updated": a("Case updated", "billing", "case", "update", "financial"),
  "payment_method.added": a("Card saved", "billing", "payment_method", "create", "financial"),
  "payment_method.updated": a("Card updated", "billing", "payment_method", "update", "financial"),
  "payment_method.removed": a("Card removed", "billing", "payment_method", "delete", "financial"),
  // A member's account erased: saved-card details and the provider customer reference cleared
  // (services/pay/commerce/src/modules/commerce/listeners/member-erasure.listener.ts); ids and counts only. Financial records stay.
  "commerce_member.erased": a(
    "Member's saved payment details erased",
    "billing",
    "user",
    "delete",
    "financial",
  ),
  "membership.created": a("Membership created", "billing", "membership", "create", "financial"),
  "membership.paused": a("Membership paused", "billing", "membership", "transition", "financial"),
  "membership.resumed": a("Membership resumed", "billing", "membership", "transition", "financial"),
  "membership.cancelled": a(
    "Membership cancelled",
    "billing",
    "membership",
    "transition",
    "financial",
  ),
  "membership.plan_changed": a(
    "Membership plan changed",
    "billing",
    "membership",
    "update",
    "financial",
  ),
  "membership.frozen": a("Membership frozen", "billing", "membership", "update", "financial"),
  "membership.suspended": a(
    "Membership suspended",
    "billing",
    "membership",
    "transition",
    "financial",
  ),
  "membership.reinstated": a(
    "Membership reinstated",
    "billing",
    "membership",
    "transition",
    "financial",
  ),
  "announcement.sent": a("Announcement sent", "communication", "announcement", "create"),
  // marketing (spec 048): every campaign step, consent change and provider change
  "campaign.created": a("Campaign created", "marketing", "campaign", "create"),
  "campaign.updated": a("Campaign updated", "marketing", "campaign", "update"),
  "campaign.scheduled": a("Campaign scheduled", "marketing", "campaign", "transition"),
  "campaign.approved": a("Campaign approved", "marketing", "campaign", "transition"),
  "campaign.sent": a("Campaign sent", "marketing", "campaign", "transition"),
  "campaign.cancelled": a("Campaign cancelled", "marketing", "campaign", "transition"),
  "campaign.test_sent": a("Campaign test sent", "marketing", "campaign", "create"),
  "campaign.ab_winner": a("Campaign A/B winner picked", "marketing", "campaign", "transition"),
  "meta_ads.connected": a("Meta ad account connected", "marketing", "meta_ad_connection", "create"),
  "meta_ads.account_chosen": a(
    "Meta ad account and page chosen",
    "marketing",
    "meta_ad_connection",
    "update",
  ),
  "meta_ads.flagged": a(
    "Meta ad account needs reconnecting",
    "marketing",
    "meta_ad_connection",
    "transition",
  ),
  "meta_ads.disconnected": a(
    "Meta ad account disconnected",
    "marketing",
    "meta_ad_connection",
    "delete",
  ),
  "boost.created": a("Boost created", "marketing", "boost", "create"),
  "boost.updated": a("Boost updated", "marketing", "boost", "update"),
  "boost.submitted": a("Boost sent for approval", "marketing", "boost", "transition"),
  "boost.returned": a("Boost sent back", "marketing", "boost", "transition"),
  "boost.cancelled": a("Boost cancelled", "marketing", "boost", "transition"),
  "boost.approved": a("Boost approved", "marketing", "boost", "transition"),
  "boost.launched": a("Boost launched", "marketing", "boost", "transition"),
  "boost.failed": a("Boost failed to launch", "marketing", "boost", "transition"),
  "boost.paused": a("Boost paused", "marketing", "boost", "transition"),
  "boost.resumed": a("Boost resumed", "marketing", "boost", "transition"),
  "boost.ended": a("Boost ended", "marketing", "boost", "transition"),
  "marketing_import.created": a("Contacts imported", "marketing", "contact_import", "create"),
  "audience.saved": a("Audience saved", "marketing", "audience", "update"),
  "marketing_template.saved": a(
    "Marketing template saved",
    "marketing",
    "marketing_template",
    "update",
  ),
  "marketing_automation.saved": a(
    "Marketing automation saved",
    "marketing",
    "marketing_automation",
    "update",
  ),
  "marketing_automation.status_changed": a(
    "Marketing automation switched on or off",
    "marketing",
    "marketing_automation",
    "transition",
  ),
  "marketing_consent.recorded": a(
    "Marketing consent recorded",
    "marketing",
    "marketing_consent",
    "create",
  ),
  "marketing_settings.changed": a("Marketing settings changed", "marketing", "settings", "update"),
  "provider_config.changed": a(
    "Messaging provider changed",
    "marketing",
    "provider_config",
    "update",
    "security",
  ),
  "provider_config.credentials_set": a(
    "Messaging provider credentials replaced",
    "marketing",
    "provider_config",
    "update",
    "security",
  ),
  "provider_config.verified": a(
    "Messaging provider verified",
    "marketing",
    "provider_config",
    "transition",
  ),
  "provider_config.paused": a(
    "Messaging provider paused",
    "marketing",
    "provider_config",
    "transition",
  ),
  // structure / seasons
  "season.created": a("Season created", "structure", "season", "create"),
  "season.status_changed": a("Season status changed", "structure", "season", "transition"),
  "season.rolled_over": a("Season rolled over", "structure", "season", "create"),
  "season.athletes_rolled_over": a("Athletes rolled over", "athletes", "season", "create"),
  "registration_window.saved": a(
    "Registration window saved",
    "structure",
    "registration_window",
    "update",
  ),
  "age_rule.saved": a("Age rule saved", "structure", "age_rule", "update"),
  "branch.saved": a("Branch saved", "structure", "branch", "update"),
  "structure.onboarding_applied": a("Onboarding structure applied", "structure", "scope", "create"),
  "scope.saved": a("Scope node saved", "structure", "scope", "update"),
  "team.created": a("Team created", "structure", "team", "create"),
  "team.updated": a("Team updated", "structure", "team", "update"),
  "team.archived": a("Team archived", "structure", "team", "transition"),
  "staff.updated": a("Staff member updated", "structure", "staff", "update"),
  "staff.photo_set": a("Staff photo set", "structure", "staff", "update"),
  "staff.photo_removed": a("Staff photo removed", "structure", "staff", "update"),
  // Staff official photos (2026-11-14): status words and booleans only, never a file id.
  "staff_photo.submitted": a(
    "Staff official photo sent for approval",
    "structure",
    "staff",
    "update",
  ),
  "staff_photo.withdrawn": a("Staff official photo withdrawn", "structure", "staff", "update"),
  "staff_photo.approved": a("Staff official photo approved", "structure", "staff", "transition"),
  "staff_photo.rejected": a("Staff official photo rejected", "structure", "staff", "transition"),
  "staff_photo.removed": a("Staff official photo removed", "structure", "staff", "transition"),
  // ACA-2929: the staff photo check took down photos of people who no longer hold a staff role (an
  // event that never arrived, or a grant that ended); counts only, never a person or a file. Ops alert.
  "consistency.staff_photo_leavers_repaired": a(
    "Leavers' staff photos taken down by the consistency check",
    "structure",
    "consistency_check",
    "update",
  ),
  // ACA-1473: the person copied their own approved photo from another academy (ids only).
  "staff_photo.reused": a(
    "Staff official photo copied from another academy",
    "structure",
    "staff",
    "update",
  ),
  "staff.assigned": a("Staff assigned to a branch", "structure", "staff", "create"),
  "staff_transfer.requested": a("Staff transfer requested", "structure", "staff", "create"),
  "staff_transfer.approved": a("Staff transfer approved", "structure", "staff", "transition"),
  "staff_transfer.rejected": a("Staff transfer rejected", "structure", "staff", "transition"),
  "staff_transfer.cancelled": a("Staff transfer cancelled", "structure", "staff", "transition"),
  "staff_transfer.completed": a("Staff transfer completed", "structure", "staff", "transition"),
  "branch.archived": a("Branch archived", "structure", "branch", "transition"),
  // ACA-2773: a person's access to the academy ended (identity/academy-removal.ts): an owner or admin
  // removed them, they left, or the organization's directory deprovisioned them. The user id only.
  "academy_member.removed": a(
    "Removed from the academy",
    "access",
    "user",
    "transition",
    "security",
  ),
  "academy_member.left": a("Left the academy", "access", "user", "transition", "security"),
  "academy_member.deprovisioned": a(
    "Removed by the organization's directory",
    "access",
    "user",
    "transition",
    "security",
  ),
  // ACA-2769: the person asked for their account to be deleted (or it was erased), so every
  // membership they held ended with it (identity/account-deletion-access.ts). The user id only.
  "academy_member.account_deleted": a(
    "Left the academy: account deleted",
    "access",
    "user",
    "transition",
    "security",
  ),
  "staff_invite.created": a("Staff invited", "access", "staff_invite", "create", "security"),
  "staff_invite.revoked": a(
    "Staff invite revoked",
    "access",
    "staff_invite",
    "transition",
    "security",
  ),
  // ACA-2144: the invite link exchanged for the pending-invite cookie (single-use), or refused.
  "staff_invite.opened": a(
    "Staff invite opened",
    "access",
    "staff_invite",
    "transition",
    "security",
  ),
  "staff_invite.open_refused": a(
    "Staff invite link refused",
    "access",
    "staff_invite",
    "transition",
    "security",
  ),
  // access grants (iam)
  "grant.given": a("Access given", "access", "grant", "create", "security"),
  "grant.changed": a("Access changed", "access", "grant", "update", "security"),
  "grant.revoked": a("Access revoked", "access", "grant", "transition", "security"),
  // ACA-2774: an ownership transfer of the academy (iam) or of its organization (tenancy, one line in
  // each of its academies; the label says which): ids and words only, never a name or address
  "ownership.offered": a("Ownership offered", "access", "ownership_transfer", "create", "security"),
  "ownership.accepted": a(
    "Ownership handed over",
    "access",
    "ownership_transfer",
    "transition",
    "security",
  ),
  "ownership.declined": a(
    "Ownership offer declined",
    "access",
    "ownership_transfer",
    "transition",
    "security",
  ),
  "ownership.cancelled": a(
    "Ownership offer withdrawn",
    "access",
    "ownership_transfer",
    "transition",
    "security",
  ),
  // ACA-2894: a grant of owner rank refused (not an owner over the node); ids, the rule, the outcome
  "grant.refused": a("Access refused", "access", "grant", "transition", "security"),
  // naming the safeguarding lead (ACA-2881): who asked whom (ids), and the outcome; never a case
  "dsl_nomination.created": a(
    "Safeguarding lead asked",
    "access",
    "dsl_nomination",
    "create",
    "security",
  ),
  "dsl_nomination.accepted": a(
    "Safeguarding lead accepted",
    "access",
    "dsl_nomination",
    "transition",
    "security",
  ),
  "dsl_nomination.declined": a(
    "Safeguarding lead declined",
    "access",
    "dsl_nomination",
    "transition",
    "security",
  ),
  "dsl_nomination.cancelled": a(
    "Safeguarding lead request cancelled",
    "access",
    "dsl_nomination",
    "transition",
    "security",
  ),
  // the 90-day rule (ACA-2885): a dsl grant refused until another owner confirms; ids, the rule
  // and the outcome only (actor, grantee, giver), never a case
  "dsl_grant.confirmation_required": a(
    "Safeguarding lead grant needs an owner's confirmation",
    "access",
    "dsl_grant_confirmation",
    "create",
    "security",
  ),
  "dsl_grant.confirmed": a(
    "Safeguarding lead grant confirmed",
    "access",
    "dsl_grant_confirmation",
    "transition",
    "security",
  ),
  // ACA-2929: safety's rota check found the safeguarding lead rota out of step with iam's `dsl`
  // grants and repaired it from iam; counts only (added, removed), never a person, a case or a child.
  // Routed to Ops (#acx-alerts-prod).
  "consistency.dsl_rota_repaired": a(
    "Safeguarding lead rota repaired from access grants",
    "safety",
    "consistency_check",
    "update",
    "safeguarding",
  ),
  // ACA-2584 f2: safety's one-off resync filled athlete birth dates missing in its copy from people
  // (an unknown birth date fails closed); counts only (filled, left empty), never a date or a child.
  "consistency.athlete_birth_dates_resynced": a(
    "Athlete birth dates filled from people by the resync",
    "safety",
    "consistency_check",
    "update",
  ),
  // ACA-2894: a confirmer refused (not an owner, in the grant, or an owner made lately by someone
  // in it); ids, the rule and the outcome only
  "dsl_grant.confirm_refused": a(
    "Safeguarding lead confirmation refused",
    "access",
    "dsl_grant_confirmation",
    "transition",
    "security",
  ),
  // the emailed step-up code (identity step-up.ts): ids and the way only. step_up.succeeded / failed
  // are identity security events (security-events-store.ts), not audit lines.
  "step_up.code_sent": a("Confirmation code emailed", "access", "user", "create", "security"),
  "step_up.confirmed": a("Identity confirmed again", "access", "user", "transition", "security"),
  // the session lock (identity session-lock.ts): ids and the way (manual / idle / the factor) only
  "session.locked": a("Session locked", "access", "user", "transition", "security"),
  "session.unlocked": a("Session unlocked", "access", "user", "transition", "security"),
  // an organization owner's break-glass passkey while its single sign-on is required (identity
  // org-sso-sign-in.ts, tenancy org-break-glass.ts): one line per academy, actor and organization ids only
  "organization.break_glass_sign_in": a(
    "Break-glass sign-in to the organization",
    "access",
    "user",
    "transition",
    "security",
  ),
  // an academy owner's break-glass passkey entry to the academy (identity realm-entry.ts): one line
  // per session and academy, the actor's user id only (ACA-3014)
  "academy.break_glass_entry": a(
    "Break-glass entry to the academy",
    "access",
    "user",
    "transition",
    "security",
  ),
  // an organization owner or admin ended its members' sessions ("Sign everyone out now", tenancy
  // org-sign-out.ts): one line per academy, actor and organization ids only
  "organization.sessions_ended": a(
    "Everyone signed out of the organization",
    "access",
    "user",
    "transition",
    "security",
  ),
  // a guest (off the organization's verified single sign-on domains) found holding an owner or
  // admin role at sign-in: refused and the grant flagged (identity org-sso-sign-in.ts)
  "organization.guest_role_flagged": a(
    "Guest's owner or admin role flagged",
    "access",
    "user",
    "transition",
    "security",
  ),
  // ACA-2901 f4 (identity email-unlock.ts, wasnt-me.ts): a member with a passkey or an app used the
  // emailed code (the factor, the surface, hashed IP / UA), and "This wasn't me" ended every
  // session (the count). Ids and counts only.
  "step_up.email_code_used": a(
    "Confirmed with an email code",
    "access",
    "user",
    "transition",
    "security",
  ),
  "session.ended_everywhere": a(
    "Every session ended (This wasn't me)",
    "access",
    "user",
    "transition",
    "security",
  ),
  "custom_role.created": a("Custom role created", "access", "custom_role", "create", "security"),
  "custom_role.changed": a("Custom role changed", "access", "custom_role", "update", "security"),
  "custom_role.deleted": a("Custom role deleted", "access", "custom_role", "delete", "security"),
  "sport.toggled": a("Sport enabled / disabled", "structure", "sport", "update"),
  // safety
  "medical_card.updated": a(
    "Medical card updated",
    "safety",
    "medical_card",
    "update",
    "safeguarding",
  ),
  "pickup_person.saved": a(
    "Pickup person saved",
    "safety",
    "pickup_person",
    "update",
    "safeguarding",
  ),
  "pickup_person.revoked": a(
    "Pickup person revoked",
    "safety",
    "pickup_person",
    "transition",
    "safeguarding",
  ),
  // ACA-2769: a person suspended because the guardian who added them lost their link, confirmed
  // again by a remaining guardian (ids only).
  "pickup_person.reconfirmed": a(
    "Pickup person confirmed again",
    "safety",
    "pickup_person",
    "transition",
    "safeguarding",
  ),
  // ACA-2769: a guardian's link to a child ended (or their return hold opened): their live codes
  // cancelled and the people they added suspended (counts only, never a name or a reason).
  "pickup_access.guardian_ended": a(
    "Removed guardian's pickup access ended",
    "safety",
    "pickup_person",
    "transition",
    "safeguarding",
  ),
  "incident.reported": a("Incident reported", "safety", "incident", "create", "safeguarding"),
  "safeguarding_case.raised": a(
    "Concern raised",
    "safety",
    "safeguarding_case",
    "create",
    "safeguarding",
  ),
  "safeguarding_case.updated": a(
    "Safeguarding record updated",
    "safety",
    "safeguarding_case",
    "update",
    "safeguarding",
  ),
  // ACA-3088: a concern was raised in a branch with no safeguarding lead of its own, so it went to
  // the academy root's leads; the case id and the count of root leads only, never a child or a
  // name. Routed to Ops (#acx-alerts-prod).
  "safeguarding_case.routed_to_root": a(
    "Concern routed to the academy's leads (no branch lead)",
    "safety",
    "safeguarding_case",
    "update",
    "safeguarding",
  ),
  // ACA-3088 s4: the daily no-lead reminder found open concerns that no safeguarding lead covers
  // (per case: a root case needs a root lead, a branch case its branch's lead or a root lead); the
  // count only, never a case, a child or a name. Routed to Ops (#acx-alerts-prod).
  "safeguarding_case.left_without_lead": a(
    "Open concerns with no safeguarding lead (daily check)",
    "safety",
    "consistency_check",
    "update",
    "safeguarding",
  ),
  // ACA-3101 s6: the no-lead reminder run failed for an academy (iam, tenancy, the database or
  // telling the owners); the attempt number and the uncovered count when known, never a case, a
  // child or a name. At most once per academy per hour; retried hourly. Routed to Ops
  // (#acx-alerts-prod).
  "safeguarding_reminder.check_failed": a(
    "No-lead reminder could not run (retrying hourly)",
    "safety",
    "consistency_check",
    "update",
    "safeguarding",
  ),
  // ACA-3115: the no-lead reminder run could not list academies at all (the safety database, for
  // one, was down), so no academy was checked. Platform-level: tied to no academy, never sealed on
  // a tenant chain; safety hands it to support's `opsPlatformAlert`, which posts it to Ops
  // (#acx-alerts-prod). The run time and the error class only; at most once per hour; the next
  // hourly run retries the whole run.
  "safeguarding_reminder.run_failed": a(
    "No-lead reminder could not list academies (retrying hourly)",
    "safety",
    "consistency_check",
    "update",
    "safeguarding",
  ),
  // ACA-3101 s6: a late-pickup or incident notice could not be narrowed to the child's leads (iam
  // or tenancy did not answer), so it went to the whole safeguarding lead rota; the rota count
  // only. At most once per academy, notice type and hour. Routed to Ops (#acx-alerts-prod).
  "safeguarding_notice.sent_to_whole_rota": a(
    "Safety notice sent to the whole lead rota (leads unknown)",
    "safety",
    "consistency_check",
    "update",
    "safeguarding",
  ),
  "credential.saved": a("Staff credential saved", "safety", "credential", "update"),
  // Training hours against a credential (ACA-1507; flag `safety.trainingHours`): minutes, the
  // day and ids only; never the course title or the certificate.
  "credential.training_logged": a("Training hours logged", "safety", "credential", "update"),
  "credential.training_target_set": a(
    "Training hours needed set",
    "safety",
    "credential",
    "update",
  ),
  // the vetting gate refused a team / session / private-session assignment (kind + status only)
  "staff.assignment_blocked": a("Staff assignment blocked", "safety", "staff", "transition"),
  // staff under 18 and volunteers (ACA-1372): the two yes / no answers only, never a date
  "staff.standing_set": a("Staff standing recorded", "safety", "staff", "update"),
  // wallet passes (services/pay/wallet): ids and kind only, never the QR token
  "wallet_pass.issued": a("Wallet pass issued", "access", "wallet_pass", "create"),
  "wallet_pass.revoked": a("Wallet pass revoked", "access", "wallet_pass", "transition"),
  // identity verification (services/platform/verification): ids, statuses and reason codes only
  "verification_case.opened": a("Identity check opened", "safety", "verification_case", "create"),
  "verification_case.session_created": a(
    "Identity check started",
    "safety",
    "verification_case",
    "transition",
  ),
  "verification_case.in_progress": a(
    "Identity check in progress",
    "safety",
    "verification_case",
    "transition",
  ),
  "verification_case.submitted": a(
    "Identity check submitted",
    "safety",
    "verification_case",
    "transition",
  ),
  "verification_case.needs_review": a(
    "Identity check needs review",
    "safety",
    "verification_case",
    "transition",
  ),
  "verification_case.verified": a("Identity verified", "safety", "verification_case", "transition"),
  "verification_case.rejected": a(
    "Identity check rejected",
    "safety",
    "verification_case",
    "transition",
  ),
  "verification_case.expired": a(
    "Identity check expired",
    "safety",
    "verification_case",
    "transition",
  ),
  "verification_case.cancelled": a(
    "Identity check cancelled",
    "safety",
    "verification_case",
    "transition",
  ),
  "verification_evidence.deleted": a(
    "Identity check evidence deleted (retention)",
    "safety",
    "verification_evidence",
    "delete",
  ),
  "emergency.sent": a("Emergency broadcast sent", "safety", "emergency", "create", "safeguarding"),
  // settings
  "settings.updated": a("Settings changed", "settings", "settings", "update"),
  // Settings → Integrations & API: tenant API keys (shown once, hashed at rest)
  "api_key.created": a("API key created", "settings", "api_key", "create", "security"),
  "api_key.revoked": a("API key revoked", "settings", "api_key", "delete", "security"),
  // Settings → Domains: a custom domain, its DNS check and removal
  "custom_domain.added": a("Custom domain added", "settings", "custom_domain", "create"),
  "custom_domain.verified": a("Custom domain verified", "settings", "custom_domain", "transition"),
  "custom_domain.removed": a("Custom domain removed", "settings", "custom_domain", "delete"),
  // a custom domain taken out of service by the daily health run (tenancy domain-health.ts): ids only
  "custom_domain.taken_out_of_service": a(
    "Custom domain taken out of service",
    "settings",
    "custom_domain",
    "transition",
  ),
  // Settings → Branding: a brand proposal read from the academy's public website (nothing saved;
  // the audit names the domain only). Plan 2026-11-11 item 12, `branding.import.contextDev`.
  "branding.import_previewed": a(
    "Brand imported from website (preview)",
    "settings",
    "settings",
    "view",
  ),
  // The website's logo copied into the academy's files by the server (safety finding #26):
  // the domain only, never the provider's logo address.
  "branding.import_logo_copied": a("Logo copied from website", "settings", "settings", "create"),
  // Settings → Domains: the workspace address (<slug>.) changed; the old one redirects 90 days
  "workspace.slug_changed": a("Workspace address changed", "settings", "settings", "update"),
  // Settings → Branding: the Reply-To address is proved by a mailed code (spec 057 V.7)
  "branding_reply_to.code_sent": a("Reply-To code sent", "settings", "settings", "update"),
  "branding_reply_to.verified": a(
    "Reply-To address verified",
    "settings",
    "settings",
    "transition",
  ),
  // AI engine (services/platform/ai, apps/academorix/docs/src/internal/adr/0007-ai-engine.md): ids and counts only, never prompt text
  // OCR (services/platform/ocr): ids, kind and field counts only, never an extracted value
  "ocr_job.submitted": a("Document scan submitted", "settings", "ocr_job", "create"),
  "ocr_job.confirmed": a("Document scan confirmed", "settings", "ocr_job", "transition"),
  "ocr_job.discarded": a("Document scan discarded", "settings", "ocr_job", "transition"),
  "ocr_job.retried": a("Document scan retried", "settings", "ocr_job", "transition"),
  "ai.generated": a("AI draft generated", "settings", "ai_call", "create"),
  "ai_settings.changed": a("AI settings changed", "settings", "ai_settings", "update"),
  // AI credits (ADR 0038): an owner set one member's monthly cap (ids and numbers only)
  "ai_member_cap.changed": a("Member AI credit cap changed", "settings", "ai_settings", "update"),
  // The academy's own AI provider key (ACA-1390 / AI-D11, services/platform/ai/src/modules/ai/actions/academy-key.action.ts): the
  // provider and the field name or test status only, never the key
  "ai.academy_key_set": a("Own AI key set", "settings", "ai_settings", "update"),
  "ai.academy_key_removed": a("Own AI key removed", "settings", "ai_settings", "delete"),
  "ai.academy_key_tested": a("Own AI key tested", "settings", "ai_settings", "update"),
  // An operator read AI feedback with draft text inside a support session (ids and counts only)
  "ai_feedback.reviewed": a(
    "AI feedback reviewed in a support session",
    "settings",
    "ai_call",
    "view",
  ),
  // The assistant ran a write the person approved (book / cancel through MCP or the chat agent):
  // tool, channel and the record's id only, never text or arguments
  "assistant.tool_executed": a(
    "AI assistant action approved and run",
    "settings",
    "session_booking",
    "create",
  ),
  // A member opted in to (or out of) a scheduled AI workflow for themself: the workflow kind and
  // the optedIn flag only (services/academorix/assistant/src/modules/workflows/actions/api.action.ts)
  "assistant.workflow_opted_in": a(
    "AI workflow turned on",
    "settings",
    "ai_workflow",
    "transition",
  ),
  "assistant.workflow_opted_out": a(
    "AI workflow turned off",
    "settings",
    "ai_workflow",
    "transition",
  ),
  // A member switched their morning brief on, changed it, or turned it off (in the settings or from
  // a brief's opt-out link): the time, the channels, the language or the source only
  // (services/academorix/assistant/src/modules/ai_consent/functions/brief/api.ts)
  "assistant.brief_opted_in": a(
    "AI morning brief turned on",
    "settings",
    "ai_workflow",
    "transition",
  ),
  "assistant.brief_changed": a("AI morning brief changed", "settings", "ai_workflow", "update"),
  "assistant.brief_opted_out": a(
    "AI morning brief turned off",
    "settings",
    "ai_workflow",
    "transition",
  ),
  // A member chose what the assistant may do (preset + switches) and an owner set the academy's AI
  // ceiling: field names and values of the choice only (services/academorix/assistant/src/modules/sidekick/actions/permissions.action.ts)
  "assistant.permissions_changed": a(
    "AI assistant permissions changed",
    "settings",
    "ai_settings",
    "update",
  ),
  // An owner or admin changed the academy's AI policy (channels, who may connect, generated tools
  // by role, approval mode, morning brief, transcript days), or an organization owner / admin its
  // ceiling over every academy: field, before and after as words, tool names and numbers only
  // (services/academorix/assistant/src/modules/ai_consent/functions/policy/api.ts)
  "assistant.ai_policy_changed": a(
    "Academy AI policy changed",
    "settings",
    "ai_settings",
    "update",
  ),
  "assistant.ai_policy_ceiling_changed": a(
    "Organization AI ceiling changed",
    "settings",
    "ai_settings",
    "update",
  ),
  "assistant.academy_features_changed": a(
    "Academy AI features changed",
    "settings",
    "ai_settings",
    "update",
  ),
  // The academy owner let staff connect outside AI apps, or stopped it (ai.connectors.staff): the
  // switch's before and after only (services/academorix/assistant/src/modules/ai_consent/functions/connectors/staff-switch.ts)
  "assistant.connectors_staff_changed": a(
    "Outside AI apps for staff switched",
    "settings",
    "ai_settings",
    "update",
  ),
  // An outside AI app was connected, disconnected or used a tool with the member's consent: client
  // name, scopes, kind, expiry and tool name only (services/academorix/assistant/src/modules/connectors/actions/connectors.action.ts)
  "assistant.connector_granted": a("AI app connected", "settings", "ai_connector_grant", "create"),
  "assistant.connector_revoked": a(
    "AI app disconnected",
    "settings",
    "ai_connector_grant",
    "transition",
  ),
  "assistant.connector_used": a("AI app used a tool", "settings", "ai_connector_grant", "view"),
  // A member pressed Approve, Change or Cancel under a write the assistant previewed in a chat app
  // (WhatsApp, Telegram, Apple Messages, an email link), or a press was refused: the set's id, the
  // tool, the channel and the outcome or reason only, never the preview (approvals/store.ts)
  "assistant.approval_approved": a(
    "AI change approved in a chat app",
    "settings",
    "ai_approval",
    "transition",
  ),
  "assistant.approval_changed": a(
    "AI change sent back to be changed",
    "settings",
    "ai_approval",
    "transition",
  ),
  "assistant.approval_cancelled": a(
    "AI change cancelled in a chat app",
    "settings",
    "ai_approval",
    "transition",
  ),
  "assistant.approval_refused": a("AI approval button refused", "settings", "ai_approval", "view"),
  // An outside assistant connected with OAuth called a tool on the MCP server, or was refused one
  // (services/academorix/assistant/src/modules/ai_consent/functions/mcp/server.ts, ACA-2725): the tool name, its kind or the refusal
  // code and the grant only; never an argument, a result or a token
  "assistant.mcp_tool_called": a("Outside app used a tool", "settings", "oauth_grant", "view"),
  "assistant.mcp_tool_refused": a(
    "Outside app refused a tool",
    "settings",
    "oauth_grant",
    "transition",
  ),
  // A blocked outside app tried again (ACA-2895): its registered id, or a new registration from one
  // of a blocked app's origins, at the MCP server or the consent screen. Ids and counts only: the
  // grant (or client) id, how the block matched, where, and how many origins the client has
  "assistant.ai_client_refused": a(
    "Blocked outside app refused",
    "settings",
    "oauth_grant",
    "transition",
    "security",
  ),
  // An owner or admin recorded (or removed) the provider an assistant chat channel passes through:
  // the channel, the processor register key and its place only (insights/assistant/policy/residency-api.ts)
  "assistant.channel_provider_recorded": a(
    "AI chat channel provider recorded",
    "settings",
    "ai_settings",
    "update",
  ),
  "assistant.channel_provider_removed": a(
    "AI chat channel provider removed",
    "settings",
    "ai_settings",
    "delete",
  ),
  // A member's assistant channel switch, unlink, STOP and leaver erasure: the channel, on / off and
  // counts only, never a sender id (insights/assistant/consent-channels.ts, ACA-2755)
  "assistant.channel_consent_changed": a(
    "AI chat channel switched on or off",
    "settings",
    "ai_channel",
    "update",
  ),
  "assistant.channel_unlinked": a("AI chat channel unlinked", "settings", "ai_channel", "delete"),
  // Channel account linking (ACA-2718): ids only (the link, the member, the channel word).
  "assistant.channel_linked": a("AI chat channel linked", "settings", "ai_channel", "create"),
  "assistant.channel_link_moved": a(
    "AI chat channel moved to another academy",
    "settings",
    "ai_channel",
    "update",
  ),
  "assistant.channel_stepped_up": a(
    "AI chat channel confirmed with a fresh sign-in",
    "settings",
    "ai_channel",
    "update",
  ),
  "assistant.channel_stopped": a(
    "AI chat channel stopped by STOP",
    "settings",
    "ai_channel",
    "update",
  ),
  "assistant.channels_erased": a(
    "AI chat channels erased for a member who left",
    "settings",
    "user",
    "delete",
  ),
  // The assistant saved an app guide for the member: app and step count only (guides.ts)
  "assistant.guide_saved": a("AI guide saved", "settings", "ai_saved_guide", "create"),
  // A write an outside assistant asked for and the person's approval of it (ACA-2723): ids, the
  // tool, the control and the outcome or reason only, never the card (approvals/outside-store.ts).
  "assistant.outside_approval_requested": a(
    "Outside AI app asked for approval",
    "settings",
    "ai_outside_approval",
    "create",
  ),
  "assistant.outside_approval_approved": a(
    "Outside AI app change approved",
    "settings",
    "ai_outside_approval",
    "update",
  ),
  "assistant.outside_approval_declined": a(
    "Outside AI app change declined",
    "settings",
    "ai_outside_approval",
    "update",
  ),
  "assistant.outside_approval_refused": a(
    "Outside AI app approval refused",
    "settings",
    "ai_outside_approval",
    "view",
  ),
  // An owner or admin exported the academy's AI activity view as CSV (ACA-2745,
  // services/platform/audit/src/modules/audit/actions/ai-activity.ts): the row count and the filter's words only, never a row
  "ai_activity.exported": a("AI activity exported", "access", "report", "export", "access"),
  // settings framework (spec 049): one key at one scope; values masked by sensitivity
  "setting.changed": a("Setting changed", "settings", "setting", "update"),
  "setting.reset": a("Setting reset to inherited", "settings", "setting", "update"),
  // an operator's platform-scope or operator-only write (reason required; values masked)
  "setting.platform_changed": a("Platform setting changed", "settings", "setting", "update"),
  "setting.platform_reset": a("Platform setting reset", "settings", "setting", "update"),
  // self-serve sign-up: the founder creates the academy; its Academorix plan
  "academy.created": a("Academy created", "settings", "settings", "create"),
  "plan.changed": a("Plan changed", "settings", "settings", "update"),
  // the add-ons an academy has (Apps marketplace; tenancy add-ons.ts, ACA-764): the add-on id and source only
  "add_on.started": a("Add-on started", "settings", "settings", "create"),
  "add_on.ended": a("Add-on ended", "settings", "settings", "transition"),
  // An operator's grant of an add-on from Ops and its end (ACA-2501): the operator, the source and
  // the reason; tenancy's add_on.started / add_on.ended lines record the same stretch as a system.
  "add_on.granted": a("Add-on granted by Academorix", "settings", "settings", "create"),
  "add_on.grant_ended": a("Add-on grant ended", "settings", "settings", "transition"),
  // A subscription checkout was opened (L13 review): plan, interval and the amount Stripe will
  // charge, with the founding offer that priced it. The webhook's plan.changed follows on payment.
  "plan.checkout_started": a("Subscription checkout started", "settings", "settings", "create"),
  // setup mode (feedback #37 / #49): the owner pressed Go live
  "academy.went_live": a("Academy went live", "settings", "settings", "transition"),
  // Self-service requirements (ACA-2165): ids, keys, versions and status words only; never a
  // document, a number, a file name or the reviewer's free-text reason. An acceptance is a
  // contractual record, kept like the financial ones.
  "agreement.accepted": a("Agreement accepted", "settings", "agreement", "create", "financial"),
  // T16 (Legal Framework v2.2): an owner or admin exported the academy's acceptance record as proof
  // (CSV or JSON); the format, the count, the acceptance ids and the file's SHA-256, never a name.
  "agreement.proof_exported": a(
    "Agreement record exported",
    "settings",
    "agreement",
    "export",
    "financial",
  ),
  "requirement.submitted": a(
    "Requirement submitted for review",
    "settings",
    "requirement",
    "update",
  ),
  "requirement.decided": a("Requirement reviewed", "settings", "requirement", "transition"),
  "requirement.document_viewed": a(
    "Requirement document opened",
    "settings",
    "requirement",
    "view",
  ),
  "requirement.review_viewed": a("Requirement review opened", "settings", "requirement", "view"),
  // Ops asks an academy for a document (ACA-2444, services/platform/verification): kind, requester
  // and state only. A reveal is an operator's step-up read of the full reference (licence number):
  // the record names the field and the reason, never the value, so there is nothing to mask.
  "requirement.asked": a("Requirement asked of the academy", "settings", "requirement", "create"),
  "requirement.reference_revealed": a(
    "Requirement reference revealed",
    "settings",
    "requirement",
    "view",
    "access",
  ),
  "requirement_member.erased": a(
    "Member's requirement details erased",
    "settings",
    "user",
    "delete",
  ),
  // AI top-up pack paid (row 20.32): pack, credits and amount only
  "ai_credits.purchased": a("AI credits purchased", "settings", "settings", "create"),
  // Video Analytics allowance (owner decision 2026-11-12): a pack paid; a job's videos reserved,
  // given back (failed / cancelled). Ids, videos and minutes only — never footage or a name.
  "video_allowance.purchased": a(
    "Video Analytics videos purchased",
    "settings",
    "settings",
    "create",
  ),
  "video_allowance.reserved": a(
    "Video Analytics videos reserved",
    "settings",
    "settings",
    "create",
  ),
  "video_allowance.released": a(
    "Video Analytics videos given back",
    "settings",
    "settings",
    "update",
  ),
  // sandbox academy (row 20.28): created on demand; its settings copied to the live academy
  "sandbox.created": a("Sandbox academy created", "settings", "settings", "create"),
  "sandbox.copied_to_live": a("Sandbox settings copied to live", "settings", "settings", "update"),
  // commerce copies the sandbox's plans, packs and price versions to the live academy (counts only)
  "sandbox.catalogue_copied": a(
    "Sandbox catalogue copied to live",
    "settings",
    "settings",
    "update",
  ),
  // tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): closing an academy and cancelling it
  "tenant.closure_requested": a("Academy closure requested", "settings", "settings", "transition"),
  "tenant.closure_cancelled": a("Academy closure cancelled", "settings", "settings", "transition"),
  // every service reported its erasure: erasing -> erased
  "tenant.erased": a("Academy erased", "settings", "settings", "transition"),
  // T09: a restored backup brought back an academy whose erasure had started; erasure replayed
  "tenant.erasure_replayed": a(
    "Academy erasure replayed after a restore",
    "settings",
    "settings",
    "transition",
  ),
  // the certificate of erasure (ACA-854): issued once erased, deleted after retention.audit.years
  "erasure_certificate.issued": a(
    "Certificate of erasure issued",
    "settings",
    "settings",
    "create",
  ),
  "erasure_certificate.deleted": a(
    "Certificate of erasure deleted",
    "settings",
    "settings",
    "delete",
  ),
  // a Platform Operator suspended / reinstated the academy (row 2.41), with a reason
  "tenant.suspended": a("Academy suspended", "settings", "settings", "transition"),
  "tenant.reinstated": a("Academy reinstated", "settings", "settings", "transition"),
  // ops console (feedback #62): a Platform Operator's account actions, each with a reason
  "plan.trial_extended": a("Trial extended", "settings", "settings", "update"),
  // ACA-2583: a Platform Operator added modules to the academy's business type, or removed them
  // (ids and module keys only); the one-time move of config's overrides of true into that list
  "academy.type_modules_changed": a(
    "Modules added to the business type changed",
    "settings",
    "settings",
    "update",
  ),
  "academy.type_modules_moved": a(
    "Modules added to the business type moved from flag overrides",
    "settings",
    "settings",
    "update",
  ),
  "billing.credit_applied": a("Account credit applied", "settings", "settings", "update"),
  "billing.coupon_applied": a("Coupon applied", "settings", "settings", "update"),
  // ACA-2492: a Platform Operator excused the academy from the add-on stacking comparison, or ended it
  "billing.stacking_exception_set": a(
    "Add-on stacking exception set",
    "settings",
    "settings",
    "update",
  ),
  "billing.stacking_exception_cleared": a(
    "Add-on stacking exception cleared",
    "settings",
    "settings",
    "update",
  ),
  "owner.verification_resent": a(
    "Owner verification email resent",
    "settings",
    "settings",
    "update",
  ),
  "support_access.requested": a("Support access requested", "access", "settings", "create"),
  // organizations above academies (BL 2.12): an academy moved from one organization to another
  "academy.moved": a("Academy moved to another organization", "settings", "settings", "transition"),
  // remote config (042): a Platform Operator overrode a feature flag for this academy
  "feature_flag.overridden": a("Feature flag changed", "settings", "settings", "update"),
  // ops console (ACA-505): a Platform Operator sent a dead-lettered notification delivery again
  "delivery.retried": a("Notification delivery retried", "communication", "settings", "transition"),
  // onboarding (045): "start with sample data" and its one-click removal (size + row counts)
  "sample_data.loaded": a("Sample data loaded", "settings", "settings", "create"),
  "sample_data.removed": a("Sample data removed", "settings", "settings", "delete"),
  "policy.updated": a("Policy changed", "settings", "policy", "update"),
  "sport.terminology_changed": a("Sport terminology changed", "settings", "sport", "update"),
  "sport.attributes_changed": a("Sport attributes changed", "settings", "sport", "update"),
  "custom_attribute.created": a("Custom field added", "settings", "custom_attribute", "create"),
  "custom_attribute.updated": a("Custom field changed", "settings", "custom_attribute", "update"),
  "custom_attribute.archived": a(
    "Custom field archived",
    "settings",
    "custom_attribute",
    "transition",
  ),
  // enrollment & CRM (M4)
  "lead.created": a("Lead added", "enrollment", "lead", "create"),
  "lead.updated": a("Lead updated", "enrollment", "lead", "update"),
  "lead.moved": a("Lead moved", "enrollment", "lead", "transition"),
  "lead.messaged": a("Leads messaged", "enrollment", "lead", "create"),
  // Unconverted website leads past the retention period deleted by the daily purge
  // (academorix/people/src/modules/crm/actions/website-lead.action.ts, follow-up 38): the count and the months only
  "website_lead.purged": a("Website leads purged (retention)", "enrollment", "lead", "delete"),
  "trial_booking.saved": a("Trial booked / recorded", "enrollment", "trial_booking", "update"),
  "registration.submitted": a("Registration requested", "enrollment", "registration", "create"),
  "registration.decided": a("Registration decided", "enrollment", "registration", "transition"),
  // A dead-lettered registration kit put-back put back on people's relay queue by an academy admin
  // or a platform operator (ACA-1912 follow-up, academy/people/crm/registration-kit-retry.ts,
  // platform/support/ops-jobs.ts): ids and the re-queued count only
  "registration.kit_put_back_retried": a(
    "Registration kit put-back retried",
    "enrollment",
    "registration",
    "update",
  ),
  "waitlist_entry.saved": a("Waitlist changed", "enrollment", "waitlist_entry", "update"),
  "offer.sent": a("Place offered", "enrollment", "offer", "create"),
  "offer.decided": a("Offer answered / withdrawn", "enrollment", "offer", "transition"),
  "offer.extended": a("Offer deadline extended", "enrollment", "offer", "update"),
  // front desk (M9)
  "visitor.checked_in": a("Visitor signed in", "front_desk", "visitor", "create", "safeguarding"),
  "visitor.checked_out": a(
    "Visitor signed out",
    "front_desk",
    "visitor",
    "transition",
    "safeguarding",
  ),
  "visitor.escorted": a(
    "Visitor escort assigned",
    "front_desk",
    "visitor",
    "update",
    "safeguarding",
  ),
  "visitor.redacted": a("Visitor redacted (retention)", "front_desk", "visitor", "update"),
  "day_pass.sold": a("Day pass sold", "front_desk", "day_pass", "create", "financial"),
  "day_pass.redeemed": a("Day pass used", "front_desk", "day_pass", "transition"),
  // cashier sessions / till (X.71)
  "till.opened": a("Till opened", "front_desk", "cashier_session", "create", "financial"),
  "till.cash_in": a("Cash paid in", "front_desk", "cashier_session", "update", "financial"),
  "till.cash_out": a("Cash paid out", "front_desk", "cashier_session", "update", "financial"),
  "till.payment_taken": a(
    "Till payment taken",
    "front_desk",
    "cashier_session",
    "create",
    "financial",
  ),
  "till.close_requested": a(
    "Till close sent for review",
    "front_desk",
    "cashier_session",
    "transition",
    "financial",
  ),
  "till.closed": a("Till closed", "front_desk", "cashier_session", "transition", "financial"),
  "till.variance_approved": a(
    "Till variance approved",
    "front_desk",
    "cashier_session",
    "transition",
    "financial",
  ),
  "approval_request.decided": a(
    "Request approved / declined",
    "front_desk",
    "approval_request",
    "transition",
  ),
  // facilities & bookings (M11)
  "facility.updated": a("Facility settings changed", "facilities", "facility", "update"),
  "facility.subdivided": a("Facility divided", "facilities", "facility", "create"),
  "facility.blocked": a("Blackout / maintenance added", "facilities", "facility", "create"),
  "facility.unblocked": a("Blackout / maintenance removed", "facilities", "facility", "delete"),
  "facility_booking.created": a(
    "Facility booked",
    "facilities",
    "facility_booking",
    "create",
    "financial",
  ),
  "facility_booking.cancelled": a(
    "Facility booking cancelled",
    "facilities",
    "facility_booking",
    "transition",
    "financial",
  ),
  "facility_booking.deposit_settled": a(
    "Hire deposit released / kept",
    "facilities",
    "facility_booking",
    "transition",
    "financial",
  ),
  "facility_hire_series.created": a(
    "Recurring hire booked",
    "facilities",
    "facility_hire_series",
    "create",
    "financial",
  ),
  "facility_hire_series.occurrence_skipped": a(
    "Recurring hire date skipped",
    "facilities",
    "facility_hire_series",
    "update",
    "financial",
  ),
  "facility_hire_series.cancelled": a(
    "Recurring hire cancelled",
    "facilities",
    "facility_hire_series",
    "transition",
    "financial",
  ),
  // Venue in 3D: the venue's shape (ADR 0058); records carry versions and counts, never a person
  "venue.draft_saved": a("Venue plan draft saved", "facilities", "venue", "update"),
  "venue.published": a("Venue plan published", "facilities", "venue", "transition"),
  "venue.restored": a("Venue plan version restored", "facilities", "venue", "transition"),
  // The virtual tour on the academy's website (LV9; behind `facilities.venueTour`): switches and counts, never a name.
  "venue.tour_updated": a("Venue tour on the website changed", "facilities", "venue", "update"),
  // Camera planning on the plan (LV13; behind `facilities.cameraPlan`): ids, the space id and figures, never the note.
  "planned_camera.added": a(
    "Camera planned on the venue plan",
    "facilities",
    "planned_camera",
    "create",
  ),
  "planned_camera.changed": a("Planned camera changed", "facilities", "planned_camera", "update"),
  "planned_camera.removed": a(
    "Planned camera removed from the plan",
    "facilities",
    "planned_camera",
    "delete",
  ),
  // Venue income (wave 6; behind `facilities.hireIncome`): ids, words and numbers only, never a hirer's contact or a name
  "hire.terms_set": a("Hire terms of a space set", "facilities", "facility", "update"),
  "hire.terms_off": a("A space taken off hire", "facilities", "facility", "update"),
  "hire.extra_created": a("Hire extra added", "facilities", "hire_extra", "create"),
  "hire.extra_updated": a("Hire extra changed", "facilities", "hire_extra", "update"),
  "hire.extra_switched": a("Hire extra switched on or off", "facilities", "hire_extra", "update"),
  // Hirer-contact retention (ACA-749): the daily job cleared outside hirers' contacts 24 months after the hire; the
  // record carries the counts of quotes, bookings and series cleared, never a name, an address or a number
  "hire.contacts_cleared": a(
    "Hirers' contact details cleared (retention)",
    "facilities",
    "settings",
    "delete",
  ),
  // Venue cameras and the venue recorder (ACA-2832; behind `venue.cameras` + `venue.cameras.available`): ids, counts
  // and words only. A pairing code, a recorder credential, an athlete's name or a consent answer is never in a record.
  "camera.created": a("Camera added", "facilities", "venue_camera", "create"),
  "camera.updated": a("Camera changed", "facilities", "venue_camera", "update"),
  "camera.removed": a("Camera removed", "facilities", "venue_camera", "delete"),
  "camera.session_recording_set": a(
    "Recording switched on or off for a session",
    "facilities",
    "venue_camera",
    "update",
  ),
  "camera.recording_armed": a(
    "Camera recording armed by the consent gate",
    "facilities",
    "venue_camera",
    "transition",
  ),
  "camera.recording_accepted": a(
    "Recording file accepted for upload",
    "facilities",
    "venue_camera",
    "transition",
  ),
  "camera.recording_discarded": a(
    "Recording file discarded by the server",
    "facilities",
    "venue_camera",
    "transition",
  ),
  "camera.recording_stored": a("Recording file stored", "facilities", "venue_camera", "transition"),
  // The coach live view (ACA-2833, ADR 0081): ids, the way (venue | remote) and the reason word; never a name.
  "camera.live_view_opened": a(
    "Camera watched live by a coach",
    "facilities",
    "venue_camera",
    "view",
  ),
  "camera.live_view_ended": a(
    "Live view of a camera ended",
    "facilities",
    "venue_camera",
    "transition",
  ),
  "camera.recording_purged": a(
    "Recording file purged after 30 days",
    "facilities",
    "venue_camera",
    "delete",
  ),
  // Cameras that stream themselves (ACA-2830): ids, counts, hold words and the key's last four characters at most.
  // A stream key, an ingest address, a phone credential, a name or a consent answer is never in a record.
  "camera.stream_key_shown": a(
    "Camera stream key shown once",
    "facilities",
    "venue_camera",
    "view",
  ),
  "camera.stream_key_replaced": a(
    "Camera stream key replaced",
    "facilities",
    "venue_camera",
    "update",
  ),
  "camera.stream_added": a(
    "Camera that streams itself added",
    "facilities",
    "venue_camera",
    "transition",
  ),
  "camera.stream_draft_expired": a(
    "Unfinished camera removed after a day",
    "facilities",
    "venue_camera",
    "delete",
  ),
  "camera.stream_armed": a(
    "Camera stream recording armed by the consent gate",
    "facilities",
    "venue_camera",
    "transition",
  ),
  "camera.stream_stopped": a(
    "Camera stream recording stopped",
    "facilities",
    "venue_camera",
    "transition",
  ),
  "camera.stream_purged": a(
    "Camera stream recordings purged after 30 days",
    "facilities",
    "venue_camera",
    "delete",
  ),
  "camera.phone_code_created": a(
    "Phone camera pairing code made",
    "facilities",
    "venue_camera",
    "create",
  ),
  "camera.phone_code_cancelled": a(
    "Phone camera pairing code cancelled",
    "facilities",
    "venue_camera",
    "update",
  ),
  "camera.phone_paired": a("Phone camera paired", "facilities", "venue_camera", "create"),
  "camera.phone_record_set": a(
    "Record pressed or stopped on a phone camera",
    "facilities",
    "venue_camera",
    "update",
  ),
  // A coach marks the pitch a camera sees (camera-pitch.ts): the mark count and the share word only.
  "camera.pitch_marked": a("Camera pitch marked", "facilities", "venue_camera", "update"),
  // A session's recording reached its final answer (session-videos.ts): ids, the state and reason
  // words and the file count only; never a frame or a name.
  "camera.session_video_decided": a(
    "Session recording filed or set aside",
    "facilities",
    "camera_session_video",
    "transition",
  ),
  "recorder.code_created": a(
    "Recorder pairing code made",
    "facilities",
    "venue_recorder",
    "create",
  ),
  "recorder.code_cancelled": a(
    "Recorder pairing code cancelled",
    "facilities",
    "venue_recorder",
    "update",
  ),
  "recorder.paired": a("Venue recorder paired", "facilities", "venue_recorder", "create"),
  "recorder.unpaired": a("Venue recorder unpaired", "facilities", "venue_recorder", "delete"),
  "hire.quote_created": a("Hire quote drafted", "facilities", "hire_quote", "create", "financial"),
  "hire.quote_status": a(
    "Hire quote status changed",
    "facilities",
    "hire_quote",
    "transition",
    "financial",
  ),
  "hire.quote_replaced": a(
    "Hire quote replaced by a new version",
    "facilities",
    "hire_quote",
    "transition",
    "financial",
  ),
  // Events and parties packages (ACA-1498; behind `facilities.eventPackages` and the `payments` gate): ids, words and
  // minor units only, never a hirer's detail or a package's name. A package quote anyone under 18 takes part in is
  // approved by a second manager; the pay link's invoice is commerce's (one per quote).
  "hire.package_created": a(
    "Event or party package added",
    "facilities",
    "hire_package",
    "create",
    "financial",
  ),
  "hire.package_updated": a(
    "Event or party package changed",
    "facilities",
    "hire_package",
    "update",
    "financial",
  ),
  "hire.package_switched": a(
    "Event or party package switched on or off",
    "facilities",
    "hire_package",
    "update",
  ),
  "hire.package_quote_approved": a(
    "Package quote approved by a second manager",
    "facilities",
    "hire_quote",
    "transition",
    "financial",
  ),
  "hire.package_pay_link_sent": a(
    "Package quote pay link sent",
    "facilities",
    "hire_quote",
    "transition",
    "financial",
  ),
  "hire.package_pay_link_withdrawn": a(
    "Package quote pay link withdrawn",
    "facilities",
    "hire_quote",
    "transition",
    "financial",
  ),
  "hire.package_paid": a(
    "Package quote paid through its pay link",
    "facilities",
    "hire_quote",
    "transition",
    "financial",
  ),
  // Use and money by space, off-peak price suggestions (ACA-1495; behind `facilities.spaceMoney` and the `payments`
  // gate): ids and numbers only. A suggestion never applies itself; a second manager approves a proposed price.
  "price_suggestion.made": a(
    "Off-peak price suggested for a space",
    "facilities",
    "facility",
    "create",
    "financial",
  ),
  "price_suggestion.dismissed": a(
    "Off-peak price suggestion dismissed",
    "facilities",
    "facility",
    "transition",
    "financial",
  ),
  "price_change.proposed": a(
    "Off-peak price change proposed",
    "facilities",
    "facility",
    "transition",
    "financial",
  ),
  "price_change.applied": a(
    "Off-peak price change approved and applied",
    "facilities",
    "facility",
    "update",
    "financial",
  ),
  "price_change.rejected": a(
    "Off-peak price change rejected",
    "facilities",
    "facility",
    "transition",
    "financial",
  ),
  "price_change.withdrawn": a(
    "Off-peak price change withdrawn",
    "facilities",
    "facility",
    "transition",
    "financial",
  ),
  // Assistant draft from a description (E5): counts only, never the text; nothing is saved by it
  "venue.draft_suggested": a(
    "Venue plan draft suggested by the Assistant",
    "facilities",
    "venue",
    "view",
  ),
  // Planner by Academorix: plans for a new venue or a change; records carry ids, versions and counts only
  "venue_plan.created": a("Venue plan created", "facilities", "venue_plan", "create"),
  "venue_plan.updated": a("Venue plan changed", "facilities", "venue_plan", "update"),
  "venue_plan.archived": a("Venue plan archived", "facilities", "venue_plan", "transition"),
  // Academorix ID links (cross-academy)
  "person.looked_up": a("Academorix ID looked up", "access", "person_link", "view", "access"),
  "person_link.requested": a("Academorix ID link requested", "athletes", "person_link", "create"),
  "person_link.decided": a(
    "Academorix ID link approved / declined",
    "athletes",
    "person_link",
    "transition",
  ),
  "person_link.ended": a(
    "Academorix ID link revoked / withdrawn",
    "athletes",
    "person_link",
    "transition",
  ),
  "person_link.shared_read": a(
    "Shared Academorix ID record viewed",
    "access",
    "person_link",
    "view",
    "access",
  ),
  // development + competition (M11)
  "test_session.recorded": a(
    "Performance-test results recorded",
    "development",
    "test_session",
    "update",
  ),
  "assessment.recorded": a("Player card assessed", "development", "athlete", "update"),
  "pb_suggestion.decided": a(
    "Personal best approved / rejected",
    "development",
    "pb_suggestion",
    "transition",
  ),
  "pathway.saved": a("Pathway saved", "development", "pathway", "update"),
  "athlete.promoted": a("Athlete promoted on a pathway", "development", "athlete", "transition"),
  "scouting_note.added": a("Scouting note added", "development", "scouting_note", "create"),
  "prospect.saved": a("Prospect saved", "development", "prospect", "update"),
  "prospect.invited": a("Prospect invited to a trial", "development", "prospect", "transition"),
  "watch_list.saved": a("Watch list changed", "development", "watch_list", "update"),
  "award_template.saved": a("Award template saved", "development", "award_template", "update"),
  "award.issued": a("Award issued", "development", "award", "create"),
  "award.revoked": a("Award revoked", "development", "award", "transition"),
  "award.certificates_exported": a("Certificates exported", "development", "award", "export"),
  "grading.created": a("Grading planned", "development", "grading", "create"),
  "grading.updated": a("Grading changed", "development", "grading", "update"),
  "grading.result_recorded": a("Grading result recorded", "development", "grading", "update"),
  "grading.completed": a("Grading completed", "development", "grading", "transition"),
  "grading.cancelled": a("Grading cancelled", "development", "grading", "transition"),
  "coach_note.added": a("Coach note added", "development", "coach_note", "create"),
  "coach_note.visibility_changed": a(
    "Coach note shared or unshared",
    "development",
    "coach_note",
    "update",
  ),
  "goal.created": a("Goal set", "development", "goal", "create"),
  "goal.proposed": a("Goal proposed", "development", "goal", "create"),
  "goal.approved": a("Goal approved", "development", "goal", "transition"),
  "goal.declined": a("Goal declined", "development", "goal", "transition"),
  "goal.checked_in": a("Goal check-in", "development", "goal", "update"),
  "goal.cheered": a("Goal cheer", "development", "goal", "update"),
  "goal.achieved": a("Goal achieved", "development", "goal", "transition"),
  "goal.missed": a("Goal missed", "development", "goal", "transition"),
  "goal.extended": a("Goal extended", "development", "goal", "update"),
  "goal.dropped": a("Goal dropped", "development", "goal", "transition"),
  "goal_settings.updated": a("Goal limit changed", "development", "settings", "update"),
  // L-C1 (ACA-1452; behind `match.scoreboardLink`): the fixture id, expiry and the opponent switch only, never a token.
  "scoreboard_link.created": a(
    "Live scoreboard link shared",
    "development",
    "scoreboard_link",
    "create",
  ),
  "scoreboard_link.revoked": a(
    "Live scoreboard link stopped",
    "development",
    "scoreboard_link",
    "transition",
  ),
  "share_link.created": a("Share link created", "development", "share_link", "create"),
  "share_link.revoked": a("Share link revoked", "development", "share_link", "transition"),
  "competition.saved": a("Competition saved", "development", "competition", "update"),
  "fixture.scheduled": a("Fixture scheduled / moved", "development", "fixture", "update"),
  "fixture.result_entered": a("Fixture result entered", "development", "fixture", "update"),
  "competition.archived": a("Competition archived", "development", "competition", "transition"),
  "ladder.saved": a("Ladder saved", "development", "ladder", "update"),
  "ladder.archived": a("Ladder archived", "development", "ladder", "transition"),
  "ladder.player_added": a("Player added to a ladder", "development", "ladder", "update"),
  "ladder.player_removed": a("Player removed from a ladder", "development", "ladder", "update"),
  "ladder.reordered": a("Ladder re-seeded", "development", "ladder", "update"),
  "ladder_challenge.created": a(
    "Ladder challenge made",
    "development",
    "ladder_challenge",
    "create",
  ),
  "ladder_challenge.decided": a(
    "Ladder challenge decided",
    "development",
    "ladder_challenge",
    "transition",
  ),
  "ladder_challenge.withdrawn": a(
    "Ladder challenge withdrawn",
    "development",
    "ladder_challenge",
    "transition",
  ),
  "competition.entry_added": a("Competition entry added", "development", "competition", "update"),
  "competition.entry_withdrawn": a(
    "Competition entry withdrawn",
    "development",
    "competition",
    "transition",
  ),
  "fixture.cancelled": a("Fixture cancelled", "development", "fixture", "transition"),
  // Match Day (plan ai-full-scope §16): ids, kinds and counts only; never a note or a name
  "match.event_voided": a("Match event voided", "development", "fixture", "update"),
  "match.full_time_confirmed": a("Match full time confirmed", "development", "fixture", "update"),
  "match_report.approved": a(
    "Match report approved for families",
    "development",
    "fixture",
    "transition",
  ),
  "match_report.discarded": a("Match report discarded", "development", "fixture", "transition"),
  // Auto stories (plan ai-full-scope §17): ids, the trigger word and counts only; never a caption
  "story_draft.approved": a(
    "Story draft approved and posted",
    "communication",
    "team",
    "transition",
  ),
  "story_draft.auto_posted": a(
    "Score card story posted automatically",
    "communication",
    "team",
    "transition",
  ),
  "story_draft.edited": a("Story draft edited", "communication", "team", "update"),
  "story_draft.discarded": a("Story draft discarded", "communication", "team", "transition"),
  // reports & analytics
  "report.exported": a("Report exported (CSV)", "reports", "report", "export", "access"),
  // ACA-3966: an on-screen run that returned rows naming people (a page of up to 200, or the
  // drop-out risk list); the record keeps the report, filters (ids) and row counts, never a row.
  "report.viewed": a("Report rows viewed", "reports", "report", "view", "access"),
  "report.saved": a("Saved report changed", "reports", "report", "update"),
  "report_schedule.saved": a("Report schedule changed", "reports", "report_schedule", "update"),
  // A member's account erased: reports' directory row, saved-report owner name and an adult
  // athlete's own row masked (services/academorix/reports/src/modules/reports/listeners/member-erasure.listener.ts, ACA-2104); counts only.
  "reports_member.erased": a("Member's name in reports erased", "reports", "user", "delete"),
  // messaging (M10) — safeguarding evidence: kept with the thread's retention
  "message_thread.created": a(
    "Message thread started",
    "communication",
    "message_thread",
    "create",
    "safeguarding",
  ),
  "message.sent": a("Message sent", "communication", "message", "create", "safeguarding"),
  "message.hidden": a(
    "Message hidden from own view",
    "communication",
    "message",
    "update",
    "safeguarding",
  ),
  "message.edited": a(
    "Message edited (original kept)",
    "communication",
    "message",
    "update",
    "safeguarding",
  ),
  "message.reported": a(
    "Message reported to safeguarding",
    "communication",
    "message",
    "transition",
    "safeguarding",
  ),
  // documents & e-signature
  "document.rejected": a("Document returned for a new copy", "athletes", "document", "transition"),
  "document.file_attached": a("Document file attached", "athletes", "document", "update"),
  "document.archived": a("Document archived", "athletes", "document", "transition"),
  "document.restored": a("Document restored", "athletes", "document", "transition"),
  "document.replaced": a("Document replaced with a new copy", "athletes", "document", "transition"),
  "document_template.saved": a("Form template saved", "athletes", "document_template", "update"),
  "signature_request.sent": a("Form sent for signature", "athletes", "signature_request", "create"),
  "signature_request.signed": a("Form signed", "athletes", "signature_request", "transition"),
  "signature_request.declined": a("Form declined", "athletes", "signature_request", "transition"),
  "signature_request.cancelled": a(
    "Signature request cancelled",
    "athletes",
    "signature_request",
    "transition",
  ),
  // medical (M11) — special category
  "medical_profile.updated": a("Medical profile updated", "medical", "medical_profile", "update"),
  "clearance.recorded": a("Medical clearance recorded", "medical", "clearance", "create"),
  "injury.recorded": a("Injury recorded", "medical", "injury", "create"),
  "injury.updated": a("Injury timeline updated", "medical", "injury", "update"),
  // ACA-3500 f6: one internal entry per medical list read (team status, roster): the list, its team
  // or roster reach and the athlete count. Status words are no record read (R1): never an athlete
  // on the target, a name or an id list, and never a line in a family's access log.
  "medical_status_list.viewed": a(
    "Medical status list viewed",
    "medical",
    "team",
    "view",
    "access",
  ),
  // scheduling + attendance (agent-be-ops)
  "session.created": a("Session scheduled", "scheduling", "session", "create"),
  // The upcoming-sessions import of a migrating academy (ACA-686): one record per run, counts and ids only.
  "scheduling_session.upcoming_imported": a(
    "Upcoming sessions imported",
    "scheduling",
    "session",
    "create",
  ),
  "session.import_undone": a("Imported sessions removed", "scheduling", "session", "delete"),
  "session.moved": a("Session moved / resized", "scheduling", "session", "update"),
  "session.coach_assigned": a("Coach added to a session", "scheduling", "session", "update"),
  "session.cancelled": a("Session cancelled", "scheduling", "session", "transition"),
  "session.no_show": a("Private session marked no-show", "scheduling", "session", "transition"),
  "session.requested": a("Private session requested", "scheduling", "session", "create"),
  "session.proposed": a("Private session time proposed", "scheduling", "session", "transition"),
  "session.picture_saved": a("Session picture saved", "scheduling", "session", "update"),
  "resource.saved": a("Resource saved", "scheduling", "resource", "update"),
  "resource.picture_saved": a("Venue picture saved", "scheduling", "resource", "update"),
  "rsvp.answered": a("RSVP answered", "scheduling", "rsvp", "transition"),
  "session.booking_settings_saved": a(
    "Session booking settings saved",
    "scheduling",
    "session",
    "update",
  ),
  "session_booking.created": a("Session booked", "scheduling", "session_booking", "create"),
  "session_booking.cancelled": a(
    "Session booking cancelled",
    "scheduling",
    "session_booking",
    "transition",
  ),
  "session_waitlist.joined": a(
    "Joined a session waitlist",
    "scheduling",
    "waitlist_entry",
    "create",
  ),
  "session_waitlist.left": a(
    "Left a session waitlist",
    "scheduling",
    "waitlist_entry",
    "transition",
  ),
  "calendar_feed.created": a("Calendar feed created", "scheduling", "calendar_feed", "create"),
  "calendar_feed.revoked": a("Calendar feed revoked", "scheduling", "calendar_feed", "transition"),
  "attendance_register.saved": a("Attendance saved", "scheduling", "attendance_register", "update"),
  "attendance_register.import_undone": a(
    "Imported attendance removed",
    "scheduling",
    "attendance_register",
    "delete",
  ),
  "attendance_register.submitted": a(
    "Attendance submitted",
    "scheduling",
    "attendance_register",
    "transition",
  ),
  "attendance_register.locked": a(
    "Attendance confirmed + locked",
    "scheduling",
    "attendance_register",
    "transition",
  ),
  "attendance_register.rejected": a(
    "Attendance sent back for correction",
    "scheduling",
    "attendance_register",
    "transition",
  ),
  "attendance_register.mark_corrected": a(
    "Attendance mark corrected",
    "scheduling",
    "attendance_register",
    "update",
  ),
  // Coach Studio
  "studio_board.saved": a("Studio board saved", "development", "studio_board", "update"),
  "studio_board.archived": a("Studio board archived", "development", "studio_board", "delete"),
  /** One committed operation batch (a gesture, a formation applied, an undo): ids + counts only. */
  "studio_board.batch_committed": a("Studio board edited", "development", "studio_board", "update"),
  /** Version history (row 5): an earlier version made current again, as a new version. */
  "studio_board.restored": a(
    "Studio board version restored",
    "development",
    "studio_board",
    "update",
  ),
  /** Session plan sent to the team's other coaches through Messages (row 26): ids and counts. */
  "session_plan.sent_to_coaches": a(
    "Session plan sent to coaches",
    "development",
    "session_plan",
    "update",
  ),
  "drill.saved": a("Drill saved", "development", "drill", "update"),
  "drill.archived": a("Drill archived", "development", "drill", "delete"),
  "session_plan.saved": a("Session plan saved", "development", "session_plan", "update"),
  "session_plan.archived": a("Session plan archived", "development", "session_plan", "delete"),
  "curriculum.created": a("Curriculum created", "development", "curriculum", "create"),
  "curriculum.updated": a("Curriculum changed", "development", "curriculum", "update"),
  "curriculum.archived": a("Curriculum archived", "development", "curriculum", "delete"),
  "lineup.saved": a("Lineup saved", "development", "lineup", "update"),
  "lineup.archived": a("Lineup archived", "development", "lineup", "delete"),
  "studio_formation.saved": a("Formation saved", "development", "studio_formation", "update"),
  /** Archived: it leaves the list and the pickers; lineups that use it keep their version. */
  "studio_formation.archived": a("Formation archived", "development", "studio_formation", "delete"),
  /** A prop asset (kit, ball, cones, trophy) made from a reference image (row 12.25). */
  "studio_prop.created": a("Studio prop created", "development", "studio_prop", "create"),
  "studio_prop.archived": a("Studio prop archived", "development", "studio_prop", "delete"),
  /** A team's season plan (rows 32-34): a phase or a week's theme / note changed. */
  "studio_season_plan.saved": a("Season plan saved", "development", "studio_season_plan", "update"),
  // care services (agent-be-care): safety, files, messaging retention
  "pickup_code.issued": a(
    "Pickup code issued",
    "safety",
    "pickup_person",
    "create",
    "safeguarding",
  ),
  "pickup_code.cancelled": a(
    "Pickup code cancelled",
    "safety",
    "pickup_person",
    "transition",
    "safeguarding",
  ),
  "pickup.verified": a(
    "Pickup released / blocked",
    "safety",
    "pickup_event",
    "create",
    "safeguarding",
  ),
  "incident.signed_off": a(
    "Incident signed off",
    "safety",
    "incident",
    "transition",
    "safeguarding",
  ),
  "incident.rtp_updated": a(
    "Return-to-play progress recorded",
    "safety",
    "incident",
    "update",
    "safeguarding",
  ),
  "emergency.closed": a(
    "Emergency broadcast closed",
    "safety",
    "emergency",
    "transition",
    "safeguarding",
  ),
  // A recipient's own answer to an alert ("safe" / "need help"), per child, status words only.
  "emergency.acknowledged": a(
    "Emergency alert answered",
    "safety",
    "emergency",
    "transition",
    "safeguarding",
  ),
  // An alert stored but not handed to notifications (ids and counts only), and one staff discarded
  // instead of sending again. `emergency.sent` is recorded only once the hand-off succeeded.
  "emergency.send_failed": a(
    "Emergency broadcast not sent",
    "safety",
    "emergency",
    "transition",
    "safeguarding",
  ),
  // ACA-2251: staff confirmed reaching people the alert could not be delivered to another way
  // (their acknowledgement); user ids and a count only.
  "emergency.reached_otherwise": a(
    "Emergency recipients confirmed reached another way",
    "safety",
    "emergency",
    "update",
    "safeguarding",
  ),
  "emergency.discarded": a(
    "Unsent emergency broadcast discarded",
    "safety",
    "emergency",
    "transition",
    "safeguarding",
  ),
  "credential.expired": a("Staff credential expired", "safety", "credential", "transition"),
  "file.uploaded": a("File uploaded", "athletes", "file", "create"),
  "file.scanned": a("File scanned", "athletes", "file", "transition", "security"),
  // Written by the virus scan when an upload is infected or unscannable (files/scan.ts).
  "file.quarantined": a("File quarantined", "athletes", "file", "transition", "security"),
  // ACA-893: a media library item taken down by staff (media.manage) or by a family's consent
  // withdrawal: actor, reason and item id; never a file name.
  "file.taken_down": a("Media taken down", "athletes", "file", "transition", "security"),
  // ACA-683 #8c: a family-visible copy carrying a staff photo whose staff member has not
  // acknowledged the photo notice is hidden (never deleted), and restored by itself once they do.
  // #8d d2: also while its source staff photo is replaced, its staff member left, or it was
  // withdrawn (a value-free `reason`). File ids only; never a name.
  "file.notice_held": a(
    "Media hidden until a staff photo notice is acknowledged",
    "athletes",
    "file",
    "transition",
    "security",
  ),
  "file.notice_restored": a(
    "Media restored after its staff photo was cleared for families",
    "athletes",
    "file",
    "transition",
    "security",
  ),
  // ACA-683 #8d: an upload into a slot families see matched (exact decoded-image hash) a staff
  // photo not cleared for families (pending, waiting for the notice, withdrawn): refused, nothing
  // kept. The refused file id and the matched staff photo file ids only; never a hash or a name.
  "file.staff_photo_match_refused": a(
    "Upload refused: it matches a staff photo not cleared for families",
    "athletes",
    "file",
    "delete",
    "security",
  ),
  // ACA-683 #8d d5: a person's staff photo hashes deleted with them (30-day leaver purge, late
  // return, account erasure). Target the staff record; counts only (rows, photos, held copies kept,
  // unheld copies); never a copy's id, a hash or a name.
  "file.staff_photo_hashes_removed": a(
    "Staff photo hashes deleted with the staff member's photos",
    "athletes",
    "staff",
    "delete",
    "security",
  ),
  // ACA-683 #8d d5: hashes of staff photo uploads never attached to a staff record, deleted a day
  // after their file is gone (the backfill cron). Counts only.
  "file.staff_photo_hash_orphans_removed": a(
    "Unattached staff photo upload hashes deleted",
    "athletes",
    "consistency_check",
    "delete",
    "security",
  ),
  // C-12: an object removal that kept failing (object key + attempts, never a file name).
  "file.object_cleanup_stuck": a(
    "File cleanup stuck",
    "athletes",
    "file",
    "transition",
    "security",
  ),
  "message.purged": a(
    "Messages purged (retention)",
    "communication",
    "message",
    "delete",
    "safeguarding",
  ),
  // ACA-2889: an inbound reply held while messaging was closed for the academy, and the replay
  // that later put the held replies into their threads. Ids and counts only, never a body.
  "message.held": a(
    "Inbound reply held (messaging closed)",
    "communication",
    "message",
    "create",
    "safeguarding",
  ),
  "message.replayed": a(
    "Held inbound replies delivered",
    "communication",
    "message",
    "transition",
    "safeguarding",
  ),
  // academy community (spec 055): ids and counts only, never a caption, comment or name.
  // Content, reports and moderation are safeguarding evidence (kept like messages).
  "community_post.created": a(
    "Community post created",
    "communication",
    "community_post",
    "create",
    "safeguarding",
  ),
  "community_post.edited": a(
    "Community post edited (previous version kept)",
    "communication",
    "community_post",
    "update",
    "safeguarding",
  ),
  "community_post.deleted": a(
    "Community post deleted",
    "communication",
    "community_post",
    "delete",
    "safeguarding",
  ),
  "community_post.pinned": a(
    "Community post pinned on its space",
    "communication",
    "community_post",
    "transition",
    "safeguarding",
  ),
  "community_post.unpinned": a(
    "Community post unpinned",
    "communication",
    "community_post",
    "transition",
    "safeguarding",
  ),
  "community_post.held": a(
    "Community posts held (consent changed)",
    "communication",
    "community_post",
    "transition",
    "safeguarding",
  ),
  // ACA-683 #8d d2: a post held only because its image check waited on a staff photo notice hold
  // is published again once that photo hold lifted and the check passed (ids only).
  "community_post.released": a(
    "Community post released (its image check passed)",
    "communication",
    "community_post",
    "transition",
    "safeguarding",
  ),
  "community_post.shared_external": a(
    "Community post shared to a social channel",
    "communication",
    "community_post",
    "transition",
  ),
  "community_post.external_consent_withdrawn": a(
    "Shared community posts marked for taking down (consent withdrawn)",
    "communication",
    "community_post",
    "transition",
  ),
  "community_post.external_unconfirmed": a(
    "Social channel take-down not yet confirmed",
    "communication",
    "community_post",
    "transition",
  ),
  "community_comment.created": a(
    "Community comment added",
    "communication",
    "community_comment",
    "create",
    "safeguarding",
  ),
  "community_comment.deleted": a(
    "Community comment deleted",
    "communication",
    "community_comment",
    "delete",
    "safeguarding",
  ),
  "community_content.reported": a(
    "Community content reported",
    "communication",
    "community_post",
    "transition",
    "safeguarding",
  ),
  "community_content.purged": a(
    "Community content purged (retention)",
    "communication",
    "community_post",
    "delete",
    "safeguarding",
  ),
  "community_moderation.approved": a(
    "Community item approved",
    "communication",
    "community_post",
    "transition",
    "safeguarding",
  ),
  "community_moderation.removed": a(
    "Community item removed",
    "communication",
    "community_post",
    "transition",
    "safeguarding",
  ),
  "community_moderation.restored": a(
    "Community item restored",
    "communication",
    "community_post",
    "transition",
    "safeguarding",
  ),
  "community_moderation.escalated": a(
    "Community item escalated to the safeguarding lead",
    "communication",
    "community_post",
    "transition",
    "safeguarding",
  ),
  "community_moderation.closed": a(
    "Community review closed",
    "communication",
    "community_post",
    "transition",
    "safeguarding",
  ),
  "community_live.started": a(
    "Community live stream started",
    "communication",
    "community_live",
    "create",
    "safeguarding",
  ),
  "community_live.ended": a(
    "Community live stream ended",
    "communication",
    "community_live",
    "transition",
    "safeguarding",
  ),
  "community_member.blocked": a(
    "Community member blocked",
    "communication",
    "community_member",
    "update",
    "safeguarding",
  ),
  "community_member.unblocked": a(
    "Community member unblocked",
    "communication",
    "community_member",
    "update",
    "safeguarding",
  ),
  "community_member.erased": a(
    "Community member's content erased",
    "communication",
    "community_member",
    "delete",
  ),
  "community_rules.accepted": a(
    "Community rules accepted",
    "communication",
    "community_rules",
    "create",
  ),
  "community_facts.purged": a(
    "Community switched off: athlete facts purged",
    "communication",
    "settings",
    "delete",
  ),
  // integrations (agent-be-integrations)
  "wearable_connection.consented": a(
    "Footbar data-sharing consent recorded",
    "athletes",
    "wearable_connection",
    "create",
  ),
  "wearable_connection.connected": a(
    "Footbar connected",
    "athletes",
    "wearable_connection",
    "transition",
  ),
  "wearable_connection.flagged": a(
    "Footbar needs reconnecting",
    "athletes",
    "wearable_connection",
    "transition",
  ),
  "wearable_connection.revoked": a(
    "Footbar access revoked by the player",
    "athletes",
    "wearable_connection",
    "transition",
  ),
  "wearable_connection.disconnected": a(
    "Footbar disconnected",
    "athletes",
    "wearable_connection",
    "transition",
  ),
  // video analysis (phase 5a, ADR 0041): ids, statuses and counts only — never a frame or a face.
  "video_match.created": a("Match video analysis started", "development", "video_match", "create"),
  "video_match.uploaded": a("Match video uploaded", "development", "video_match", "transition"),
  "video_match.identity_set": a(
    "Match video player identity confirmed",
    "development",
    "video_match",
    "update",
  ),
  "video_match.approved": a(
    "Match video results approved",
    "development",
    "video_match",
    "transition",
  ),
  // A coach tries a failed analysis again, or cancels the run that is going: attempt and runner only.
  "video_match.retried": a(
    "Match video analysis tried again",
    "development",
    "video_match",
    "transition",
  ),
  "video_match.cancelled": a(
    "Match video analysis cancelled",
    "development",
    "video_match",
    "transition",
  ),
  "video_match.deleted": a("Match video analysis deleted", "development", "video_match", "delete"),
  "video_match.video_purged": a(
    "Raw match video purged (retention)",
    "development",
    "video_match",
    "delete",
  ),
  "video_match.consent_unlinked": a(
    "Match video identities unlinked (consent withdrawn)",
    "development",
    "video_match",
    "update",
  ),
  // A consent withdrawal removed every derived copy (face-blurred copies, job outputs) of the
  // matches that can show the athlete and cancelled their open jobs (video-analysis
  // consent-purge.ts, ACA-2506): the athlete's id and counts only, never a key, a frame or a name.
  "video_match.consent_purged": a(
    "Match video copies purged and jobs cancelled (consent withdrawn)",
    "development",
    "video_match",
    "delete",
  ),
  // video core (AI scope wave 2): a venue's pitch calibration — landmark count only, never a frame.
  "video_match.calibration_set": a(
    "Match video venue calibration set",
    "development",
    "video_match",
    "update",
  ),
  // A coach opened a moment of the match in Coach Studio: ids and time only (moment.ts).
  "video_match.moment_opened": a(
    "Match video moment opened in Coach Studio",
    "development",
    "video_match",
    "view",
  ),
  // A match's spoken note (video.matchNote): ids, length and whether it replaced one — never the audio.
  // "played" is written at most once per person and note every five minutes.
  "video_note.recorded": a("Match spoken note recorded", "development", "video_match", "create"),
  "video_note.removed": a("Match spoken note removed", "development", "video_match", "delete"),
  "video_note.played": a("Match spoken note played", "development", "video_match", "view"),
  // An operator removed what sample (demo-engine) results left in development and Coach Studio
  // (video-analysis sample-purge.ts): ids and counts only — never a value, a name or a board's content.
  "video_match.sample_purged": a(
    "Sample video results removed from progress and Coach Studio",
    "development",
    "video_match",
    "delete",
  ),
  // A session recording filed as the match's video (session-video.ts): ids, the file count, the
  // size and the runner word only.
  "video_match.filed_from_session": a(
    "Match video filed from a session recording",
    "development",
    "video_match",
    "transition",
  ),
  // The data platform (ADR 0080): the period count, the recompute's outcome word and the tracking
  // file's deletion reason word only; never a number about a player or a name.
  "video_match.periods_set": a("Match video periods set", "development", "video_match", "update"),
  "video_match.recomputed": a(
    "Match video numbers recomputed",
    "development",
    "video_match",
    "transition",
  ),
  "video_match.tracking_file_deleted": a(
    "Match video tracking file deleted",
    "development",
    "video_match",
    "delete",
  ),
  // player highlight reels (video.highlights): ids and counts only — never a clip, a frame or a name.
  // L-C1 (ACA-1452; behind `video.seasonReel`): who agreed or withdrew and when, ids and counts only, never a name or a number from the reel.
  "season_reel.consent_given": a(
    "Season reel agreed by a guardian",
    "development",
    "season_reel",
    "create",
  ),
  "season_reel.consent_withdrawn": a(
    "Season reel agreement withdrawn (reel deleted)",
    "development",
    "season_reel",
    "transition",
  ),
  "season_reel.deleted": a(
    "Season reel deleted (retention or consent)",
    "development",
    "season_reel",
    "transition",
  ),
  "video_highlight.cut": a("Highlight reels cut", "development", "video_highlight", "create"),
  "video_highlight.refused": a(
    "Highlight clip result refused (someone left visible)",
    "development",
    "video_highlight",
    "transition",
  ),
  "video_highlight.approved": a(
    "Highlight reel shared with the family",
    "development",
    "video_highlight",
    "transition",
  ),
  "video_highlight.rejected": a(
    "Highlight reel rejected",
    "development",
    "video_highlight",
    "transition",
  ),
  "video_highlight.consent_withdrawn": a(
    "Highlight reels deleted (consent withdrawn)",
    "development",
    "video_highlight",
    "delete",
  ),
  "video_highlight.retention_deleted": a(
    "Highlight reels deleted (season ended)",
    "development",
    "video_highlight",
    "delete",
  ),
  // Media day (MD-14): the portrait's checks, its review and a withdrawal. The job's own steps
  // (requested, started, made, failed, cancelled) sit with the service (MD-1). Ids, status words
  // and counts only: never a photo, a file id, a check's score, a prompt or the provider's text.
  "portrait.checks_passed": a(
    "AI portrait passed the likeness, age and kit checks",
    "development",
    "portrait",
    "transition",
  ),
  "portrait.refused": a(
    "AI portrait refused by the likeness, age or kit check",
    "development",
    "portrait",
    "transition",
  ),
  "portrait.coach_approved": a(
    "AI portrait passed the coach's review",
    "development",
    "portrait",
    "transition",
  ),
  "portrait.coach_returned": a(
    "AI portrait sent back by the coach",
    "development",
    "portrait",
    "transition",
  ),
  "portrait.approved": a(
    "AI portrait approved by the family or the adult athlete",
    "development",
    "portrait",
    "transition",
  ),
  "portrait.declined": a(
    "AI portrait declined by the family or the adult athlete",
    "development",
    "portrait",
    "transition",
  ),
  "portrait.withdrawn": a(
    "AI portraits deleted after a withdrawal",
    "development",
    "portrait",
    "delete",
  ),
  // trial-day assessment from video (video.trialDay): ids and counts only — never a clip or a name.
  "video_trial.created": a("Trial video started", "enrollment", "video_trial", "create"),
  "video_trial.uploaded": a("Trial video uploaded", "enrollment", "video_trial", "update"),
  "video_trial.track_linked": a(
    "Trialist linked to a track",
    "enrollment",
    "video_trial",
    "update",
  ),
  "video_trial.assessed": a("Trialist clips cut", "enrollment", "video_trial", "create"),
  "video_trial.refused": a(
    "Trial clip result refused (someone left visible)",
    "enrollment",
    "video_trial",
    "transition",
  ),
  "video_trial.deleted": a("Trial video deleted", "enrollment", "video_trial", "delete"),
  "video_trial.consent_withdrawn": a(
    "Trialist clips and stats deleted (consent withdrawn)",
    "enrollment",
    "video_trial",
    "delete",
  ),
  "video_trial.retention_deleted": a(
    "Trialist clips and stats deleted (retention)",
    "enrollment",
    "video_trial",
    "delete",
  ),
  "video_trial.settings_saved": a(
    "Trial video retention changed",
    "enrollment",
    "video_trial",
    "update",
  ),
  // skills challenges (AI scope wave 2): ids, kinds, statuses and counts only — never a clip,
  // a keypoint or a child's name.
  "skill_challenge.created": a("Skills challenge set", "development", "skill_challenge", "create"),
  "skill_challenge.closed": a(
    "Skills challenge closed",
    "development",
    "skill_challenge",
    "transition",
  ),
  "skill_attempt.reviewed": a(
    "Skills challenge attempt checked by a coach",
    "development",
    "skill_attempt",
    "transition",
  ),
  "skill_attempt.deleted": a(
    "Skills challenge attempt deleted",
    "development",
    "skill_attempt",
    "delete",
  ),
  "skill_attempt.clip_purged": a(
    "Raw skills clip purged (retention)",
    "development",
    "skill_attempt",
    "delete",
  ),
  "skill_attempt.consent_removed": a(
    "Skills attempts removed (consent withdrawn)",
    "development",
    "skill_attempt",
    "delete",
  ),
  "epts_request.confirmed": a(
    "Paid EPTS timeline confirmed",
    "development",
    "epts_request",
    "create",
    "financial",
  ),
  "epts_request.completed": a(
    "EPTS timeline fetched",
    "development",
    "epts_request",
    "transition",
    "financial",
  ),
  "epts_request.skipped": a(
    "EPTS timeline skipped (family data consent withdrawn)",
    "development",
    "epts_request",
    "transition",
  ),
  "calendar_connection.connected": a(
    "Calendar connected",
    "scheduling",
    "calendar_connection",
    "create",
  ),
  "calendar_connection.flagged": a(
    "Calendar needs reconnecting",
    "scheduling",
    "calendar_connection",
    "transition",
  ),
  "calendar_connection.updated": a(
    "Calendar connection updated",
    "scheduling",
    "calendar_connection",
    "update",
  ),
  "calendar_connection.disconnected": a(
    "Calendar disconnected",
    "scheduling",
    "calendar_connection",
    "transition",
  ),
  "global_person.registered": a("Academorix ID issued", "athletes", "global_person", "create"),
  // support access (spec 046): grants, operator sessions and every request served in one
  "support_grant.created": a(
    "Support access granted",
    "access",
    "support_grant",
    "create",
    "security",
  ),
  "support_grant.revoked": a(
    "Support access revoked",
    "access",
    "support_grant",
    "transition",
    "security",
  ),
  "support_grant.expired": a(
    "Support access expired",
    "access",
    "support_grant",
    "transition",
    "security",
  ),
  "support_session.entered": a(
    "Support session started",
    "access",
    "support_session",
    "create",
    "security",
  ),
  "support_session.ended": a(
    "Support session ended",
    "access",
    "support_session",
    "transition",
    "security",
  ),
  // The desktop app signed in through the browser, or signed out (ids only, never a token).
  "desktop_session.created": a(
    "Desktop app signed in",
    "access",
    "desktop_session",
    "create",
    "security",
  ),
  "desktop_session.revoked": a(
    "Desktop app signed out",
    "access",
    "desktop_session",
    "delete",
    "security",
  ),
  // An outside assistant connected with OAuth (identity/oauth, ACA-2714). Ids only: the grant, the
  // client id, token family and token ids, scopes; never a code, a token or a redirect address.
  "oauth.grant_issued": a("Outside app allowed", "access", "oauth_grant", "create", "security"),
  "oauth.token_issued": a("Outside app got access", "access", "oauth_grant", "create", "security"),
  "oauth.token_refreshed": a(
    "Outside app renewed its access",
    "access",
    "oauth_grant",
    "update",
    "security",
  ),
  "oauth.token_revoked": a(
    "Outside app gave up its access",
    "access",
    "oauth_grant",
    "delete",
    "security",
  ),
  "oauth.grant_revoked": a("Outside app removed", "access", "oauth_grant", "delete", "security"),
  "oauth.replay_refused": a(
    "Outside app's used code or token refused",
    "access",
    "oauth_grant",
    "transition",
    "security",
  ),
  // Dev tools "Sign in now" on a test environment (dev, preview, staging; never production): a
  // seed account was signed in without its password (services/id/identity/src/database/seeders/dev-seed-sign-in.seeder.ts).
  // Ids, the environment and the salted hash of the Cloudflare Access identity only.
  "auth.dev_sign_in": a(
    "Seed account signed in from Dev tools",
    "access",
    "user",
    "create",
    "security",
  ),
  // A scheduled AI workflow was handed a member's read-only AuthData (a system action,
  // services/id/identity/src/modules/member/actions/member-auth.action.ts): the member id and the purpose only.
  "identity.member_auth_issued": a(
    "Member access issued to an AI workflow",
    "access",
    "user",
    "create",
    "security",
  ),
  // An academy owner or admin reset a staff member's second step (ACA-2767,
  // services/id/identity/src/modules/identity/actions/staff-factor-reset.ts): the member's id, what was removed (counts) and
  // the reason the owner or admin typed; never a factor, code or key.
  "member.factor_reset": a(
    "Staff member's second step reset",
    "access",
    "user",
    "update",
    "security",
  ),
  // An academy owner or admin proposed a staff member's new sign-in address, or withdrew it (ACA-2771,
  // services/id/identity/src/modules/identity/actions/email-change-proposal.ts): the member's id and when it lapses; never
  // an address. The address changes only when the member confirms it (`account.email_changed`).
  "member.email_change_proposed": a(
    "Staff member's new sign-in email proposed",
    "access",
    "user",
    "create",
    "security",
  ),
  "member.email_change_withdrawn": a(
    "Proposed sign-in email withdrawn",
    "access",
    "user",
    "delete",
    "security",
  ),
  // ACA-2772: a change to a member's own account (identity account-events.ts), written for every
  // academy the account is an active member of. Ids and the event word only: never an address, a
  // credential id, a code, a device or a place.
  "account.password_changed": a("Account password changed", "access", "user", "update", "security"),
  "account.sign_in_failed": a(
    "Wrong password at sign-in",
    "access",
    "user",
    "transition",
    "security",
  ),
  "account.sign_in_locked": a(
    "Password sign-in paused after wrong tries",
    "access",
    "user",
    "transition",
    "security",
  ),
  "account.new_country": a(
    "Signed in from a new country",
    "access",
    "user",
    "transition",
    "security",
  ),
  "account.factor_added": a("Second step added", "access", "user", "create", "security"),
  "account.factor_removed": a("Second step removed", "access", "user", "delete", "security"),
  "account.backup_codes_regenerated": a(
    "Backup codes made again",
    "access",
    "user",
    "update",
    "security",
  ),
  "account.email_changed": a(
    "Account email address changed",
    "access",
    "user",
    "update",
    "security",
  ),
  "account.session_revoked": a(
    "Account session signed out",
    "access",
    "user",
    "transition",
    "security",
  ),
  "account.recovery_started": a(
    "Account recovery started",
    "access",
    "user",
    "transition",
    "security",
  ),
  "account.recovery_finished": a(
    "Account recovery completed",
    "access",
    "user",
    "transition",
    "security",
  ),
  // ACA-2777: duplicate accounts merged (identity account-merge*.ts): an Ops-assisted merge asked for
  // or stopped, on each of the two accounts; a merge done, on the kept account (its academies) and on
  // the merged one (`account.merged_away`, the academies it was in). The other account's id and the
  // merge's id only: never an address, a ticket or an operator's reason.
  "account.merge_requested": a(
    "Account merge requested by support",
    "access",
    "user",
    "create",
    "security",
  ),
  "account.merge_cancelled": a("Account merge stopped", "access", "user", "transition", "security"),
  "account.merged": a(
    "Another account merged into this one",
    "access",
    "user",
    "update",
    "security",
  ),
  "account.merged_away": a(
    "Account merged into another and closed",
    "access",
    "user",
    "delete",
    "security",
  ),
  // ACA-2777: each service's own part of a merge, in each academy (services/platform/service-kit/account-merge.ts):
  // the kept account as the target, the merged account's id and row counts only.
  "member.records_merged": a(
    "Member's records moved to their kept account",
    "access",
    "user",
    "update",
    "security",
  ),
  "support_session.requested": a(
    "Support session request",
    "access",
    "support_session",
    "view",
    "security",
  ),
  // support tickets (row 2.50): ids and counts only — a message body never enters the audit log
  "support_ticket.closed": a("Support request closed", "access", "support_ticket", "transition"),
  "support_ticket.resolved": a(
    "Support request resolved",
    "access",
    "support_ticket",
    "transition",
  ),
  // ACA-949: support asked for a file in a request, and the member sent one (ids only)
  "support_ticket.file_requested": a(
    "Support asked for a file",
    "access",
    "support_ticket",
    "create",
  ),
  "support_ticket.file_sent": a("File sent to support", "access", "support_ticket", "update"),
  // ACA-2896: an operator ran AI triage on a request: the provider and how many names, e-mails,
  // phones and person ids were replaced before the call (counts only, never a value)
  "support_ticket.ai_triaged": a(
    "Support request triaged with AI",
    "access",
    "support_ticket",
    "view",
  ),
  // ACA-3116: a member's account erased: their support requests (with every message and file
  // request on them) deleted and their messages on other requests cleared; ids and counts only.
  "support_member.erased": a("Member's support requests erased", "access", "user", "delete"),
  // activity (spec 056 §14): ids only — a comment body never enters the audit log
  "comment.created": a("Comment added", "communication", "comment", "create"),
  "comment.updated": a("Comment edited", "communication", "comment", "update"),
  "comment.deleted": a("Comment deleted", "communication", "comment", "delete"),
  "comment.resolved": a("Comment resolved", "communication", "comment", "transition"),
  "comment.reopened": a("Comment reopened", "communication", "comment", "transition"),
  "comment.pinned": a("Comment pinned", "communication", "comment", "transition"),
  "comment.unpinned": a("Comment unpinned", "communication", "comment", "transition"),
  // record identity (spec 056 §16): QR tokens for a record
  "record_qr.issued": a("Record QR code issued", "access", "record_qr", "create"),
  "record_qr.revoked": a("Record QR code revoked", "access", "record_qr", "transition"),
  // access (reads of sensitive records — the "who viewed" projection)
  "record.viewed": a("Record viewed", "access", "athlete", "view", "access"),
  "record.exported": a("Record exported", "access", "athlete", "export", "access"),
  // phase 2: actions services record that the catalogue lacked
  "billing.country_mismatch": a("Billing country mismatch", "settings", "settings", "update"),
  "access_credential.issued": a("Access band issued", "front_desk", "access_credential", "create"),
  "gate.created": a("Gate added", "front_desk", "gate", "create"),
  "branch.notes_saved": a("Branch notes saved", "structure", "branch", "update"),
  "region.updated": a("Region updated", "structure", "region", "update"),
  "region.billing_saved": a("Billing region saved", "structure", "region", "update"),
  "ledger.exported": a("Ledger exported", "billing", "ledger", "export", "financial"),
  // the tax documents CSV (invoices and credit notes for a period; counts in the audit, no values)
  "export.tax_documents": a("Tax documents exported", "billing", "report", "export", "financial"),
  "referral.qualified": a("Referral qualified", "marketing", "referral", "transition"),
  "referral.reward_applied": a(
    "Referral reward applied",
    "marketing",
    "referral",
    "transition",
    "financial",
  ),
  "short_link.created": a("Short link created", "marketing", "short_link", "create"),
  "short_link.revoked": a("Short link revoked", "marketing", "short_link", "transition"),
  "site.draft_saved": a("Website draft saved", "settings", "site", "update"),
  "site.published": a("Website published", "settings", "site", "transition"),
  "site.reverted": a("Website returned to the classic design", "settings", "site", "transition"),
  "site.unpublished": a("Website taken offline", "settings", "site", "transition"),
  // who sees the website (coming soon, password, live, maintenance): the modes and "set" / "changed"
  // only, never the password, the contact details or the end time (marketing site-visibility.ts)
  "site.visibility_changed": a("Website visibility changed", "settings", "site", "transition"),
  "site_image.registered": a("Website picture added", "settings", "site", "create"),
  "site_image.removed": a("Website picture removed", "settings", "site", "delete"),
  "site_image.updated": a("Website picture details changed", "settings", "site", "update"),
  // website PDFs (sites revamp wave 3f, a download section's file; marketing site-downloads.ts): keys only
  "site_download.registered": a("Website download added", "settings", "site", "create"),
  "site_download.removed": a("Website download removed", "settings", "site", "delete"),
  // sites revamp (15 Nov): news posts, the Assistant's drafts, scheduled publishing, widget keys,
  // the booking forms and the Results switches. Ids, enums and key prefixes only.
  "site.news_created": a("Website news post created", "settings", "site", "create"),
  "site.news_published": a("Website news post published", "settings", "site", "transition"),
  "site.news_scheduled": a("Website news post scheduled", "settings", "site", "transition"),
  "site.news_unpublished": a("Website news post taken off", "settings", "site", "transition"),
  "site.news_deleted": a("Website news post deleted", "settings", "site", "delete"),
  "site.assistant_drafted": a("Website Assistant draft made", "settings", "site", "create"),
  "site.assistant_placed": a("Website Assistant draft put in", "settings", "site", "update"),
  "site.assistant_approved": a(
    "Website Assistant draft approved",
    "settings",
    "site",
    "transition",
  ),
  "site.assistant_discarded": a("Website Assistant draft discarded", "settings", "site", "delete"),
  "site.publish_scheduled": a("Website publish scheduled", "settings", "site", "create"),
  "site.publish_schedule_updated": a("Scheduled publish changed", "settings", "site", "update"),
  "site.publish_schedule_cancelled": a(
    "Scheduled publish cancelled",
    "settings",
    "site",
    "transition",
  ),
  "site.publish_schedule_restored": a(
    "Scheduled publish restored",
    "settings",
    "site",
    "transition",
  ),
  "site.publish_schedule_failed": a(
    "Scheduled publish didn't run",
    "settings",
    "site",
    "transition",
  ),
  "site.widget_key_created": a("Widget key created", "settings", "site", "create"),
  "site.widget_key_sites_changed": a(
    "Widget key allowed sites changed",
    "settings",
    "site",
    "update",
  ),
  "site.widget_key_rotated": a("Widget key rotated", "settings", "site", "transition"),
  "site.widget_key_revoked": a("Widget key revoked", "settings", "site", "transition"),
  "site.widget_host_dismissed": a("Widget site marked not ours", "settings", "site", "update"),
  "site.widget_connection_approved": a(
    "Plugin or app connected to the website widgets",
    "settings",
    "site",
    "create",
  ),
  "site.widget_connection_removed": a(
    "Plugin or app disconnected from the website widgets",
    "settings",
    "site",
    "transition",
  ),
  "site.widget_saved": a("Website widget saved", "settings", "site", "update"),
  "site.widget_deleted": a("Website widget deleted", "settings", "site", "delete"),
  // the website asks (sites revamp, boards CoachConsent and QuotePermission): ids and switches only
  "site.coaches_asked": a("Staff asked about the website", "settings", "site", "create"),
  "site.coach_profile_saved": a("Website profile changed", "settings", "site", "update"),
  // the person in charge confirmed that only adult staff (18+) appear on the public page; who and
  // when are in the event (actor, time), never the site document
  "site.staff_declaration_confirmed": a(
    "Adult staff declaration confirmed for the website",
    "settings",
    "site",
    "transition",
    "safeguarding",
  ),
  "site.quote_asked": a("Guardian asked for a website quote", "settings", "site", "create"),
  "site.quote_answered": a("Website quote answered", "settings", "site", "transition"),
  "site.quote_withdrawn": a("Website quote taken back", "settings", "site", "transition"),
  "site_forms.updated": a("Website form settings changed", "settings", "site", "update"),
  "site.words_changed": a("Website words changed", "settings", "site", "update"),
  "site.words_reset": a("Website words set back to the default", "settings", "site", "update"),
  "site.policy_saved": a("Website policy draft saved", "settings", "site", "update"),
  "site.policy_published": a("Website policy published", "settings", "site", "transition"),
  "site.policy_restored": a(
    "Website policy version restored as a draft",
    "settings",
    "site",
    "update",
  ),
  "site.terms_changed": a("Website trial and VAT words changed", "settings", "site", "update"),
  "site.template_used": a("Website started from a template", "settings", "site", "create"),
  "site_form.sent": a("Website form request sent", "enrollment", "site", "create"),
  "team.website_updated": a("Team website switches changed", "structure", "team", "update"),
  // sites revamp (merge of 16 Nov): the Teams page publish and a hub's main address
  "site.teams_published": a("Website team switches published", "settings", "site", "update"),
  "custom_domain.made_main": a(
    "Main website address set",
    "settings",
    "custom_domain",
    "transition",
  ),
  "custom_domain.main_cleared": a(
    "Main website address cleared",
    "settings",
    "custom_domain",
    "transition",
  ),
  // An erased academy's organisation website hub handed to the heir academy (platform/tenancy
  // erasure-handlers.ts, follow-up 36): counts of hubs unlisted and domains moved only
  "org_site_hub.kept_after_erasure": a(
    "Organisation website hub kept after erasure",
    "settings",
    "settings",
    "transition",
  ),
  // services/platform/service-kit/workflow-runs.ts: an operator cancels a background workflow run
  "workflow_run.cancelled": a(
    "Background workflow cancelled",
    "settings",
    "workflow_run",
    "transition",
  ),
  // services/platform/notifications/src/modules/notifications/actions/jobs.action.ts: the member discards a failed queued job, deleting
  // the input kept for "Try again" (ACA-2467). Ids only.
  "background_job.discarded": a(
    "Failed background job discarded",
    "settings",
    "background_job",
    "transition",
  ),
  "verification_case.appealed": a(
    "Identity check appealed",
    "safety",
    "verification_case",
    "transition",
  ),
  "verification_case.party_added": a(
    "Business check person added",
    "safety",
    "verification_case",
    "update",
  ),
  "verification_case.review_viewed": a(
    "Identity check review viewed",
    "safety",
    "verification_case",
    "view",
  ),
  "webhook_endpoint.created": a("Webhook endpoint added", "settings", "webhook_endpoint", "create"),
  "webhook_endpoint.updated": a(
    "Webhook endpoint updated",
    "settings",
    "webhook_endpoint",
    "update",
  ),
  "webhook_endpoint.secret_rotated": a(
    "Webhook signing secret rotated",
    "settings",
    "webhook_endpoint",
    "transition",
  ),
  // Forms (services/platform/forms): key, version and counts only, never a submission value
  "form_definition.draft_saved": a("Form draft saved", "settings", "form_definition", "update"),
  "form_definition.published": a("Form published", "settings", "form_definition", "transition"),
  "form_definition.draft_discarded": a(
    "Form draft discarded",
    "settings",
    "form_definition",
    "delete",
  ),
  "form_definition.assigned": a("Form use changed", "settings", "form_definition", "update"),
  // Workforce (services/workforce/workforce): ids, states, kinds, flags and counts only. Never a
  // coordinate, a note's text or a leave reason.
  "workforce_shift.created": a("Duty shift created", "scheduling", "workforce_shift", "create"),
  "workforce_shift.assigned": a("Duty shift assigned", "scheduling", "workforce_shift", "update"),
  "workforce_shift.confirmed": a(
    "Duty shift confirmed",
    "scheduling",
    "workforce_shift",
    "transition",
  ),
  "workforce_shift.cancelled": a(
    "Duty shift cancelled",
    "scheduling",
    "workforce_shift",
    "transition",
  ),
  "workforce_template.created": a(
    "Shift template created",
    "scheduling",
    "workforce_template",
    "create",
  ),
  "workforce_template.updated": a(
    "Shift template changed",
    "scheduling",
    "workforce_template",
    "update",
  ),
  "workforce_template.archived": a(
    "Shift template archived",
    "scheduling",
    "workforce_template",
    "transition",
  ),
  "workforce_template.applied": a(
    "Shift template applied to a period",
    "scheduling",
    "workforce_template",
    "update",
  ),
  "workforce_rota.published": a(
    "Duty rota published",
    "scheduling",
    "workforce_rota",
    "transition",
  ),
  "workforce_swap.asked": a("Shift swap asked", "scheduling", "workforce_swap", "create"),
  "workforce_swap.accepted": a("Shift swap accepted", "scheduling", "workforce_swap", "transition"),
  "workforce_swap.declined": a("Shift swap declined", "scheduling", "workforce_swap", "transition"),
  "workforce_swap.cancelled": a(
    "Shift swap cancelled",
    "scheduling",
    "workforce_swap",
    "transition",
  ),
  "workforce_swap.approved": a("Shift swap approved", "scheduling", "workforce_swap", "transition"),
  "workforce_swap.rejected": a("Shift swap rejected", "scheduling", "workforce_swap", "transition"),
  "workforce_availability.saved": a(
    "Availability saved",
    "scheduling",
    "workforce_availability",
    "update",
  ),
  "workforce_leave.requested": a("Leave requested", "scheduling", "workforce_leave", "create"),
  "workforce_leave.approved": a("Leave approved", "scheduling", "workforce_leave", "transition"),
  "workforce_leave.declined": a("Leave declined", "scheduling", "workforce_leave", "transition"),
  "workforce_leave.cancelled": a("Leave cancelled", "scheduling", "workforce_leave", "transition"),
  "workforce_leave_balance.set": a(
    "Leave entitlement set",
    "scheduling",
    "workforce_leave_balance",
    "update",
  ),
  "workforce_clock.recorded": a("Clock event recorded", "scheduling", "workforce_clock", "create"),
  // Duty tasks: ids, the due date and the state only; never the title's words.
  "workforce_task.created": a("Duty task created", "scheduling", "workforce_task", "create"),
  "workforce_task.updated": a("Duty task changed", "scheduling", "workforce_task", "update"),
  "workforce_task.completed": a("Duty task done", "scheduling", "workforce_task", "transition"),
  "workforce_task.reopened": a("Duty task reopened", "scheduling", "workforce_task", "transition"),
  "workforce_task.cancelled": a(
    "Duty task cancelled",
    "scheduling",
    "workforce_task",
    "transition",
  ),
  // Task templates and checklists (ACA-937): ids, the kind, the venue and counts; never a name or a line.
  "workforce_task_template.created": a(
    "Task template created",
    "scheduling",
    "workforce_task_template",
    "create",
  ),
  "workforce_task_template.updated": a(
    "Task template changed",
    "scheduling",
    "workforce_task_template",
    "update",
  ),
  "workforce_task_template.archived": a(
    "Task template archived",
    "scheduling",
    "workforce_task_template",
    "transition",
  ),
  "workforce_task_template.applied": a(
    "Task template applied to a shift",
    "scheduling",
    "workforce_task_template",
    "update",
  ),
  "workforce_device.requested": a(
    "Phone binding requested",
    "scheduling",
    "workforce_device",
    "create",
  ),
  "workforce_device.approved": a(
    "Phone binding approved",
    "scheduling",
    "workforce_device",
    "transition",
  ),
  "workforce_device.rejected": a(
    "Phone binding rejected",
    "scheduling",
    "workforce_device",
    "transition",
  ),
  "workforce_device.revoked": a(
    "Phone binding ended",
    "scheduling",
    "workforce_device",
    "transition",
  ),
  // Presence proof (ACA-1975): the yes / no, method, purpose and ids; never a signature or anything biometric.
  "workforce_presence.proved": a("Presence proved", "scheduling", "workforce_presence", "create"),
  "workforce_presence.recorded_manually": a(
    "Presence recorded by a manager",
    "scheduling",
    "workforce_presence",
    "create",
  ),
  "workforce_presence.used": a(
    "Presence proof used",
    "scheduling",
    "workforce_presence",
    "transition",
  ),
  // Shift handover at clock-out (ACA-1507; flag `workforce.handover`): ids, the four checks and
  // whether a note was written; never the note's words.
  "workforce_handover.sent": a("Shift handover sent", "scheduling", "workforce_handover", "create"),
  "workforce_handover.read": a(
    "Shift handover read",
    "scheduling",
    "workforce_handover",
    "transition",
  ),
  // The daily purge of handovers past their 90 days: counts only.
  "workforce_handover.purged": a(
    "Expired shift handovers deleted",
    "scheduling",
    "workforce_handover",
    "delete",
  ),
  // Staff status (ACA-1837): the status word, its source and the choice of automatic status. Never a
  // place, a session, a shift or a time of day.
  "workforce_status.set": a("Staff status set", "scheduling", "workforce_status", "update"),
  "workforce_status.cleared": a("Staff status cleared", "scheduling", "workforce_status", "update"),
  "workforce_status.auto_changed": a(
    "Automatic staff status switched",
    "scheduling",
    "workforce_status",
    "update",
  ),
  // A member's account erased: their link on workforce records cleared (ids and counts only).
  "workforce_member.erased": a("Member's workforce records erased", "scheduling", "user", "delete"),
  // Media day (services/showcase/mediaday): ids, status words and counts only. Never a file
  // name, a file id, a prompt or the provider's raw error text.
  "portrait.requested": a("AI portrait requested", "development", "portrait", "create"),
  "portrait.started": a("AI portrait started", "development", "portrait", "transition"),
  "portrait.succeeded": a("AI portrait made", "development", "portrait", "transition"),
  "portrait.failed": a("AI portrait failed", "development", "portrait", "transition"),
  "portrait.cancelled": a("AI portrait cancelled", "development", "portrait", "transition"),
  // Media day sets (ACA-867): the daily sweep deleting reference photos (CTO 2 Dec: 30 days after
  // upload unless a scheduled or live set holds them, 30 days after the last set ended, at once
  // when the athlete left). Counts only: never a file id, an athlete's name or a photo.
  "portrait.references_expired": a(
    "Media day reference photos deleted after their retention",
    "development",
    "portrait",
    "delete",
  ),
  // Media day sets (ACA-867, CTO 2 Dec): a reference photo past its retention whose storage object
  // still failed to delete after five tries; the row stays for the next run. Routed to the ops
  // alerts channel. The photo id and counts only: never a file id, a name or a photo.
  "media_day_reference_photo.removal_failed": a(
    "Media day reference photo could not be deleted yet",
    "development",
    "media_day_reference_photo",
    "delete",
  ),
  // Media day sets (ACA-867 slice 2): ids, status words and counts only. Never a file id, a link,
  // a child's name or a photo.
  "media_day_look.changed": a("Media day look changed", "development", "media_day_look", "update"),
  "media_day_processing.accepted": a(
    "Media day processing terms accepted",
    "development",
    "media_day_processing",
    "create",
  ),
  "media_day_set.created": a("Media day set created", "development", "media_day_set", "create"),
  "media_day_set.member_changed": a(
    "Media day set member included or left out",
    "development",
    "media_day_set",
    "update",
  ),
  "media_day_set.families_asked": a(
    "Media day families asked about AI portraits",
    "development",
    "media_day_set",
    "update",
  ),
  "media_day_set.started": a("Media day set started", "development", "media_day_set", "transition"),
  "media_day_set.stopped": a("Media day set stopped", "development", "media_day_set", "transition"),
  "media_day_set.sent": a(
    "Media day set sent to families",
    "development",
    "media_day_set",
    "transition",
  ),
  "media_day_set.downloaded": a(
    "Media day portraits downloaded",
    "development",
    "media_day_set",
    "export",
  ),
  "media_day_reference_photo.added": a(
    "Media day reference photo added",
    "development",
    "media_day_reference_photo",
    "create",
  ),
  "media_day_reference_photo.removed": a(
    "Media day reference photo removed",
    "development",
    "media_day_reference_photo",
    "delete",
  ),
  // Showcase (spec 059): ids, formats, destinations, reason codes and counts only. Never a text
  // layer, a caption, alt text, a file name or a person's name.
  "showcase_piece.created": a(
    "Showcase piece created",
    "communication",
    "showcase_piece",
    "create",
  ),
  "showcase_piece.updated": a(
    "Showcase piece changed",
    "communication",
    "showcase_piece",
    "update",
  ),
  "showcase_piece.deleted": a(
    "Showcase piece deleted",
    "communication",
    "showcase_piece",
    "delete",
  ),
  "showcase_render.queued": a("Showcase render queued", "communication", "showcase_job", "create"),
  "showcase_render.cancelled": a(
    "Showcase render cancelled",
    "communication",
    "showcase_job",
    "transition",
  ),
  "showcase_render.failed": a(
    "Showcase render failed",
    "communication",
    "showcase_job",
    "transition",
  ),
  "showcase_output.published": a(
    "Showcase piece published",
    "communication",
    "showcase_output",
    "transition",
    "safeguarding",
  ),
  "showcase_output.downloaded": a(
    "Showcase file downloaded",
    "communication",
    "showcase_output",
    "export",
  ),
  "showcase_output.taken_down": a(
    "Showcase piece taken down",
    "communication",
    "showcase_output",
    "transition",
    "safeguarding",
  ),
  // ACA-683 #8c: a published output carrying an unacknowledged staff photo, hidden from families
  // until the acknowledgement, then restored by itself (output ids only).
  "showcase_output.notice_hidden": a(
    "Showcase piece hidden until a staff photo notice is acknowledged",
    "communication",
    "showcase_output",
    "transition",
    "safeguarding",
  ),
  "showcase_output.notice_restored": a(
    "Showcase piece restored after a staff photo notice was acknowledged",
    "communication",
    "showcase_output",
    "transition",
    "safeguarding",
  ),
});

export type AuditAction = keyof typeof AUDIT_ACTIONS;

export const AUDIT_MODULE_LABELS: Record<AuditModule, string> = {
  athletes: "Athletes",
  communication: "Communication",
  marketing: "Marketing",
  medical: "Medical",
  enrollment: "Enrollment & CRM",
  billing: "Billing",
  structure: "Structure & seasons",
  safety: "Safety",
  settings: "Settings",
  front_desk: "Front desk",
  facilities: "Facilities",
  development: "Development & competition",
  reports: "Reports",
  scheduling: "Scheduling & attendance",
  access: "Access",
};

export function isAuditAction(value: string): value is AuditAction {
  return Object.prototype.hasOwnProperty.call(AUDIT_ACTIONS, value);
}

export function auditAction(action: AuditAction): AuditActionSpec {
  return AUDIT_ACTIONS[action];
}
