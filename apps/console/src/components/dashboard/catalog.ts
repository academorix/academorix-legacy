/*
 * The module catalogue behind every planned (and partial) console page: what the
 * module is for, the records it will own, their states, and the columns its table
 * will show — condensed from the domain blueprint, Part IV (§10–§16) and §17 waves.
 * Keyed by nav item id (`nav.ts`). Pure data.
 */

export interface ModuleColumn {
  header: string;
  align?: "start" | "end";
}

export interface ModuleState {
  /** Which record the lifecycle belongs to. */
  record: string;
  /** Ordered states; "→" joins are rendered between them. */
  flow: readonly string[];
  /** Side branches, e.g. "WAITLISTED", "DECLINED". */
  branches?: readonly string[];
}

export interface ModulePage {
  /** Blueprint section, e.g. "§12.4". */
  section: string;
  /** Singular noun for the primary action: "Add registration". */
  noun: string;
  description: string;
  records: readonly string[];
  states?: readonly ModuleState[];
  columns: readonly ModuleColumn[];
  /** Blueprint wave, when it differs from the module's own. */
  wave?: string;
}

const end = (header: string): ModuleColumn => ({ header, align: "end" });
const col = (header: string): ModuleColumn => ({ header });

export const CATALOG: Readonly<Record<string, ModulePage>> = {
  structure: {
    section: "§10.4",
    noun: "branch",
    description: // i18n-ignore: fallback, see catalogDescription
      "The structural tree inside the academy: organizations (sub-brands), branches (venues with address, capacity and facilities) and the teams placed in them. Membership positions (head coach, assistant, athlete, captain) are distinct from access roles.",
    records: ["organizations", "branches", "teams", "team_members"],
    columns: [
      col("Name"),
      col("Organization"),
      col("Region"),
      col("City"),
      col("Sports"),
      end("Capacity"),
    ],
  },
  regions: {
    section: "§10.3",
    noun: "region",
    description: // i18n-ignore: fallback, see catalogDescription
      "The commercial dimension: each region carries its currency, tax rate, locale and timezone, so a multi-country academy bills UAE branches in AED with 5% VAT and KSA branches in SAR.",
    records: ["regions", "region_countries"],
    columns: [
      col("Region"),
      col("Currency"),
      end("Tax"),
      col("Locale"),
      col("Timezone"),
      col("Countries"),
    ],
  },
  seasons: {
    section: "§11.3",
    noun: "season",
    description: // i18n-ignore: fallback, see catalogDescription
      "Turns a season into a real boundary: registration windows, age cut-off dates and year-over-year rollover (clone U10 teams into U11). Teams, competitions and enrollments reference a season.",
    records: ["seasons", "registration_windows", "age_cutoff_rules"],
    states: [{ record: "Season", flow: ["UPCOMING", "ACTIVE", "CLOSED", "ARCHIVED"] }],
    columns: [
      col("Season"),
      col("Organization"),
      col("Starts"),
      col("Ends"),
      col("Age cut-off"),
      col("Status"),
    ],
  },
  sports: {
    section: "§11.1",
    noun: "sport",
    description: // i18n-ignore: fallback, see catalogDescription
      "The code-based sport registry with a thin academy overlay: which sports the academy runs, display names and terminology overrides (“Match” vs “Meet”), and the active attribute subset per sport.",
    records: ["tenant_sports (overlay)", "attribute sets"],
    columns: [
      col("Sport"),
      col("Programme"),
      col("Event term"),
      col("Training term"),
      col("Enabled"),
    ],
  },
  facilities: {
    section: "§13.6",
    noun: "resource",
    wave: "Wave 1 (feature-flagged)",
    description: // i18n-ignore: fallback, see catalogDescription
      "Bookable resources per branch — pitches, courts, pools, lanes, rooms, equipment — with capacity, opening hours and blackout windows. Prevents double-booking across every activity that consumes a venue.",
    records: ["facilities / resources", "resource_blackouts"],
    columns: [
      col("Resource"),
      col("Branch"),
      col("Type"),
      end("Capacity"),
      col("Opening hours"),
      col("Status"),
    ],
  },
  "global-ids": {
    section: "§10.17",
    noun: "link request",
    description: // i18n-ignore: fallback, see catalogDescription
      "The Academorix ID: one central identity for an athlete, guardian or coach who belongs to several academies. The academy raises a link request (ID + date of birth lookup), the guardian consents and picks the shareable subset; either side can revoke.",
    records: ["person_identities (central)", "tenant_link_requests", "person_guardian_links"],
    states: [
      {
        record: "Link request",
        flow: ["REQUESTED", "APPROVED", "REVOKED"],
        branches: ["DECLINED"],
      },
    ],
    columns: [
      col("Person"),
      col("Academorix ID"),
      col("Requested"),
      col("Shared fields"),
      col("Status"),
    ],
  },
  rosters: {
    section: "§11.3",
    noun: "roster entry",
    description: // i18n-ignore: fallback, see catalogDescription
      "Every team's squad in one place: players, captains and trialists, shirt numbers, capacity against the team's cap, and who joined or left this season. Today each team's roster lives in its Teams drawer; this cross-team view (bulk moves, capacity alerts) is still to come.",
    records: ["team_members", "squad_roles", "capacity_rules"],
    states: [
      { record: "team_member", flow: ["trialist", "player"], branches: ["captain", "left"] },
    ],
    columns: [
      col("Athlete"),
      col("Team"),
      col("Role"),
      end("Number"),
      col("Joined"),
      col("Status"),
    ],
  },
  trials: {
    section: "§11.5",
    noun: "trial",
    description: // i18n-ignore: fallback, see catalogDescription
      "Trial sessions for prospective players: invite (from Pathways & scouting or a lead), attend, coach verdict, then an offer or a polite no. Invites already go out from Pathways; the trial board with verdicts and offers is still to come.",
    records: ["trials", "trial_invites", "trial_verdicts"],
    states: [
      {
        record: "trial",
        flow: ["invited", "confirmed", "attended", "assessed"],
        branches: ["no_show", "declined"],
      },
    ],
    columns: [
      col("Trialist"),
      col("Team"),
      col("Date"),
      col("Coach"),
      col("Verdict"),
      col("Status"),
    ],
  },
  "private-sessions": {
    section: "§12.6",
    noun: "private session",
    description: // i18n-ignore: fallback, see catalogDescription
      "1-on-1 and small-group coaching: session packs (credits), booking a coach's free slot, attendance debiting a credit, and pack expiry. Needs the booking API and pack products (Commerce) — not built yet.",
    records: ["session_packs", "pack_credits", "private_bookings"],
    states: [
      {
        record: "booking",
        flow: ["requested", "confirmed", "attended"],
        branches: ["cancelled", "no_show"],
      },
    ],
    columns: [
      col("Athlete"),
      col("Coach"),
      col("Date"),
      col("Pack"),
      end("Credits left"),
      col("Status"),
    ],
    wave: "Wave 2",
  },
  registrations: {
    section: "§12.4",
    noun: "registration",
    description: // i18n-ignore: fallback, see catalogDescription
      "The self-service acquisition funnel: public sign-up per season and programme, a trial session, an offer, then enrollment — which creates the athlete, the membership and the first invoice. Optional admin approval.",
    records: ["registrations", "trial_bookings"],
    states: [
      {
        record: "Registration",
        flow: ["LEAD", "TRIAL", "OFFERED", "ENROLLED"],
        branches: ["WAITLISTED", "DECLINED", "EXPIRED"],
      },
    ],
    columns: [
      col("Applicant"),
      col("Programme / team"),
      col("Season"),
      col("Submitted"),
      col("Source"),
      col("Status"),
    ],
  },
  waitlist: {
    section: "§12.4",
    noun: "waitlist entry",
    description: // i18n-ignore: fallback, see catalogDescription
      "When a squad is full, applicants queue with a position. A freed slot auto-offers to the next in line with a time-boxed expiry; an expired offer moves on to the following entry.",
    records: ["waitlist_entries"],
    states: [
      {
        record: "Entry",
        flow: ["WAITLISTED", "OFFERED", "ENROLLED"],
        branches: ["EXPIRED", "DECLINED"],
      },
    ],
    columns: [end("Position"), col("Applicant"), col("Team"), col("Joined"), col("Status")],
  },
  offers: {
    section: "§12.4",
    noun: "offer",
    description: // i18n-ignore: fallback, see catalogDescription
      "Time-boxed places offered to trialists and waitlisted applicants (e.g. 48 hours). Accepting converts the offer into an athlete, an enrollment and an invoice.",
    records: ["offers"],
    states: [{ record: "Offer", flow: ["OFFERED", "ACCEPTED"], branches: ["DECLINED", "EXPIRED"] }],
    columns: [col("Applicant"), col("Team"), col("Offered"), col("Expires"), col("Status")],
  },
  leads: {
    section: "§16.8",
    noun: "lead",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "The pre-enrollment pipeline: capture enquiries from web forms, referrals and walk-ins, assign an owner, schedule follow-ups, and track conversion by source before handing off to Enrollment.",
    records: ["leads", "lead_activities", "tasks"],
    states: [{ record: "Lead", flow: ["NEW", "CONTACTED", "TRIAL", "WON"], branches: ["LOST"] }],
    columns: [
      col("Lead"),
      col("Source"),
      col("Interest"),
      col("Owner"),
      col("Next follow-up"),
      col("Stage"),
    ],
  },
  bookings: {
    section: "§13.6",
    noun: "booking",
    wave: "Wave 1 (feature-flagged)",
    description: // i18n-ignore: fallback, see catalogDescription
      "Resource bookings for training, matches, private sessions and trials, with conflict detection — two coaches can’t book Court 1 at 5pm — recurring bookings and utilisation by branch.",
    records: ["resource_bookings"],
    states: [{ record: "Booking", flow: ["REQUESTED", "CONFIRMED", "CANCELLED"] }],
    columns: [
      col("Resource"),
      col("Activity"),
      col("Starts"),
      col("Ends"),
      col("Booked by"),
      col("Status"),
    ],
  },
  registers: {
    section: "§13.5",
    noun: "register",
    description: // i18n-ignore: fallback, see catalogDescription
      "Attendance captured on the field (often offline), then reviewed: coaches submit, a head coach confirms or rejects back to the coach. Tracks submitted-by vs confirmed-by for delegated registers.",
    records: ["attendance", "attendance_submissions"],
    states: [
      {
        record: "Submission",
        flow: ["DRAFT", "SUBMITTED", "CONFIRMED"],
        branches: ["REJECTED → DRAFT"],
      },
    ],
    columns: [
      col("Session"),
      col("Team"),
      col("Date"),
      end("Present"),
      end("Absent"),
      col("Submitted by"),
      col("Status"),
    ],
  },
  "check-in": {
    section: "§13.7",
    noun: "credential",
    wave: "Wave 2",
    description: // i18n-ignore: fallback, see catalogDescription
      "NFC wristbands, RFID cards and QR passes that identify a member at a gate. A tap resolves the credential to an athlete and marks attendance; lost bands are revoked and replaced without losing history.",
    records: ["credentials", "gates", "checkin_logs"],
    states: [
      {
        record: "Credential",
        flow: ["ISSUED", "ACTIVE", "REPLACED"],
        branches: ["LOST", "REVOKED"],
      },
    ],
    columns: [
      col("Holder"),
      col("UID"),
      col("Type"),
      col("Issued"),
      col("Last seen"),
      col("Status"),
    ],
  },
  "attendance-analytics": {
    section: "§13.5",
    noun: "report",
    description: // i18n-ignore: fallback, see catalogDescription
      "Attendance over time: rate per team and athlete, present / late / absent / excused breakdown, monthly trend, streaks, no-shows and consecutive-absence alerts.",
    records: ["attendance (read model)"],
    columns: [col("Team"), end("Athletes"), end("Attendance")],
  },
  progress: {
    section: "§14.1",
    noun: "assessment",
    wave: "Wave 2",
    description: // i18n-ignore: fallback, see catalogDescription
      "How players develop: sport-driven card types (rating card, attribute card, radar, time trials, apparatus scores), overall and rank (Bronze → Diamond), and coach notes shared with families. Snapshots keep each card on the attribute-set version it was assessed with.",
    records: ["assessment_records", "coach_notes", "skill snapshots"],
    columns: [
      col("Athlete"),
      col("Sport"),
      col("Card"),
      end("Overall"),
      col("Rank"),
      col("Assessed"),
    ],
  },
  assessments: {
    section: "§14.1",
    noun: "assessment",
    wave: "Wave 2",
    description: // i18n-ignore: fallback, see catalogDescription
      "Skill assessments per enrollment, with optional self / peer assessment reconciled by the coach, period-over-period deltas, and coach notes flagged coach-only or shared with the family.",
    records: ["assessment_records", "coach_notes"],
    columns: [
      col("Athlete"),
      col("Team"),
      col("Assessor"),
      col("Date"),
      end("Change"),
      col("Visibility"),
    ],
  },
  performance: {
    section: "§14.2",
    noun: "test result",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "Objective physical benchmarks — sprint, VO2, vertical, agility — run as test batteries per sport and compared with age-band percentiles, with a progression chart per metric.",
    records: ["test_batteries", "performance_tests", "test_results", "benchmarks"],
    columns: [col("Athlete"), col("Test"), end("Result"), end("Percentile"), col("Tested")],
  },
  pathways: {
    section: "§14.4",
    noun: "pathway",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "Talent pathways with stages and promotion criteria read from progress and performance, scouting reports on trialists, talent flags, and individual development goals reviewed each term.",
    records: [
      "development_pathways",
      "pathway_stages",
      "scouting_reports",
      "talent_flags",
      "goals",
    ],
    columns: [col("Athlete"), col("Pathway"), col("Stage"), col("Goals"), col("Next review")],
  },
  drills: {
    section: "§14.5",
    noun: "drill",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "A library of coaching drills (objective, sport, age band, duration, equipment, diagram) assembled into session plans and multi-week curriculums that attach to training sessions.",
    records: ["drills", "drill_categories", "session_plans", "curriculums", "curriculum_weeks"],
    columns: [
      col("Drill"),
      col("Sport"),
      col("Age band"),
      end("Minutes"),
      col("Difficulty"),
      col("Updated"),
    ],
  },
  awards: {
    section: "§14.7",
    noun: "award",
    wave: "Wave 4",
    description: // i18n-ignore: fallback, see catalogDescription
      "Awards, badges and printable certificates — player of the match, most improved, attendance streaks, belt grades — granted by hand or automatically from match results, benchmarks and streaks.",
    records: ["award_types", "awards", "certificates"],
    columns: [col("Athlete"), col("Award"), col("Granted"), col("Granted by"), col("Certificate")],
  },
  medical: {
    section: "§14.3",
    noun: "clearance",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "Health records, allergies, medications and return-to-play clearances with expiry. An eligibility gate blocks squad selection when a clearance has expired. Readable only by the medical role and admins; encrypted at rest.",
    records: ["medical_records", "medical_clearances", "allergies", "medications"],
    columns: [
      col("Athlete"),
      col("Clearance"),
      col("Issued"),
      col("Expires"),
      col("Issued by"),
      col("Status"),
    ],
  },
  injuries: {
    section: "§14.3",
    noun: "injury",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "Injury reports and treatments through to return to play. An active injury excludes the athlete from selection until cleared; setbacks move recovery back to treatment.",
    records: ["injuries", "treatments"],
    states: [
      {
        record: "Injury",
        flow: ["REPORTED", "UNDER_TREATMENT", "RECOVERING", "CLEARED"],
        branches: ["RECOVERING → UNDER_TREATMENT"],
      },
    ],
    columns: [
      col("Athlete"),
      col("Injury"),
      col("Reported"),
      col("Expected return"),
      col("Status"),
    ],
  },
  incidents: {
    section: "§14.6",
    noun: "incident",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "Confidential safeguarding incident reporting with triage, investigation and resolution. Restricted to the safeguarding lead and admins, encrypted, and exempt from broad audit exposure.",
    records: ["safeguarding_incidents"],
    states: [{ record: "Incident", flow: ["REPORTED", "UNDER_REVIEW", "RESOLVED"] }],
    columns: [
      col("Reference"),
      col("Severity"),
      col("Reported"),
      col("Assigned to"),
      col("Status"),
    ],
  },
  "background-checks": {
    section: "§14.6",
    noun: "check",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "Background / DBS checks per staff member with verification status and expiry. Un-vetted staff can’t be assigned to a team; an alert fires 30 days before a check expires.",
    records: ["background_checks", "policy_acknowledgements"],
    states: [{ record: "Check", flow: ["PENDING", "VERIFIED", "EXPIRED"] }],
    columns: [col("Staff member"), col("Check"), col("Verified"), col("Expires"), col("Status")],
  },
  consents: {
    section: "§12.1 · §14.6",
    noun: "consent",
    description: // i18n-ignore: fallback, see catalogDescription
      "The consent register: photo, medical and transport consents per athlete and guardian, audited over time so the academy can show who agreed to what, and when.",
    records: ["consents (audited)", "athlete_guardians"],
    columns: [
      col("Athlete"),
      col("Guardian"),
      col("Photo"),
      col("Medical"),
      col("Transport"),
      col("Updated"),
    ],
  },
  competitions: {
    section: "§15.1",
    noun: "competition",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "Leagues and knockout tournaments: register teams, generate round-robin fixtures or a seeded bracket, record results from matches, recompute standings and advance brackets automatically.",
    records: ["competitions", "competition_teams", "bracket_nodes"],
    states: [
      { record: "Competition", flow: ["DRAFT", "REGISTRATION", "IN_PROGRESS", "COMPLETED"] },
    ],
    columns: [col("Competition"), col("Format"), col("Season"), end("Teams"), col("Status")],
  },
  fixtures: {
    section: "§15.1",
    noun: "fixture",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "Competition fixtures, realised as matches so they share the match lifecycle (scheduled, lineup set, in progress, completed, postponed).",
    records: ["competition_fixtures"],
    columns: [
      col("Competition"),
      col("Round"),
      col("Home"),
      col("Away"),
      col("Kick-off"),
      col("Result"),
    ],
  },
  standings: {
    section: "§15.1",
    noun: "standing",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "League tables recomputed from results with the sport’s scoring strategy — points per win/draw/loss, goal difference, goals for, head-to-head tiebreakers — or aggregated times for individual sports.",
    records: ["standing_rows"],
    columns: [end("Pos"), col("Team"), end("P"), end("W"), end("D"), end("L"), end("Pts")],
  },
  refunds: {
    section: "§16.3",
    noun: "refund",
    description: // i18n-ignore: fallback, see catalogDescription
      "Full and partial refunds, and credit memos that offset a future invoice instead of returning cash — each an immutable ledger entry with an idempotency key. Refund requests are approval-gated.",
    records: ["refunds", "credit_memos", "transactions (ledger)"],
    states: [{ record: "Payment", flow: ["SUCCEEDED", "PARTIALLY_REFUNDED", "REFUNDED"] }],
    columns: [
      col("Reference"),
      col("Invoice"),
      col("Payer"),
      end("Amount"),
      col("Type"),
      col("Issued"),
      col("Status"),
    ],
  },
  memberships: {
    section: "§16.5",
    noun: "membership",
    description: // i18n-ignore: fallback, see catalogDescription
      "One membership per child, one payer: plan, cycle and status per athlete, with pause / resume, cancel at period end, proration and sibling discounts evaluated at invoice time.",
    records: ["memberships", "sibling_discount_rules"],
    states: [
      { record: "Membership", flow: ["TRIALING", "ACTIVE", "PAST_DUE", "PAUSED", "CANCELLED"] },
    ],
    columns: [col("Athlete"), col("Plan"), col("Payer"), col("Next bill"), col("Status")],
  },
  plans: {
    section: "§16.5",
    noun: "plan",
    description: // i18n-ignore: fallback, see catalogDescription
      "Monthly, termly and annual membership plans per programme or team, priced in the region’s currency, with trial days and the sibling / family discount rules applied when invoices are generated.",
    records: ["membership_plans", "sibling_discount_rules"],
    columns: [
      col("Plan"),
      col("Cadence"),
      end("Price"),
      col("Team / programme"),
      end("Trial days"),
      end("Members"),
    ],
  },
  expenses: {
    section: "§10.19",
    noun: "expense",
    wave: "Wave 2",
    description: // i18n-ignore: fallback, see catalogDescription
      "The money-out side, deliberately simple in v1: categorised expenses with the receipt or invoice attached for audit, one-time or recurring (monthly rent generates itself), approvals and totals per branch.",
    records: ["expenses", "expense_categories", "budgets", "cost_centers"],
    states: [{ record: "Expense", flow: ["DRAFT", "APPROVED", "PAID"] }],
    columns: [
      col("Expense"),
      col("Category"),
      col("Branch"),
      end("Amount"),
      col("Recurring"),
      col("Date"),
      col("Status"),
    ],
  },
  payroll: {
    section: "§10.19 · §10.18",
    noun: "payroll run",
    wave: "Wave 2",
    description: // i18n-ignore: fallback, see catalogDescription
      "Payroll runs computed from staff pay rates (salaried, hourly or per session), delivered sessions and bonuses, approved and marked paid.",
    records: ["payroll_runs", "payroll_lines", "staff_pay_rates", "staff_bonuses"],
    states: [{ record: "Payroll run", flow: ["DRAFT", "APPROVED", "PAID"] }],
    columns: [col("Period"), end("Staff"), end("Sessions"), end("Total"), col("Status")],
  },
  reception: {
    section: "§10.20",
    noun: "visit",
    description: // i18n-ignore: fallback, see catalogDescription
      "The front-desk surface: walk-ins, quick registration and payment at the desk, issuing wristbands and cards, and a live check-in monitor for the gates.",
    records: ["reception_visits"],
    columns: [col("Visitor"), col("Purpose"), col("Arrived"), col("Handled by"), col("Status")],
  },
  visitors: {
    section: "§10.20",
    noun: "day pass",
    description: // i18n-ignore: fallback, see catalogDescription
      "Visitors and day passes: a guest checks in for a single session or day, pays at the desk, and is recorded against the branch.",
    records: ["day_passes", "reception_visits"],
    columns: [col("Visitor"), col("Pass"), col("Valid on"), end("Paid"), col("Status")],
  },
  approvals: {
    section: "§10.20",
    noun: "approval",
    description: // i18n-ignore: fallback, see catalogDescription
      "One queue for everything that needs a second pair of eyes — new registrations, enrollment offers, cross-academy links, match drafts, submitted attendance and refunds — routed to reception, admins or head coaches.",
    records: ["approval_tasks"],
    states: [{ record: "Approval", flow: ["REQUESTED", "GRANTED"], branches: ["REJECTED"] }],
    columns: [
      col("Request"),
      col("Type"),
      col("Requested by"),
      col("Requested"),
      col("Approver"),
      col("Status"),
    ],
  },
  messages: {
    section: "§16.1",
    noun: "conversation",
    description: // i18n-ignore: fallback, see catalogDescription
      "Direct and group conversations between coaches, admins and guardians, scoped to a branch or team so a coach only reaches their own families; read receipts, attachments and real-time delivery.",
    records: ["conversations", "conversation_participants", "messages"],
    columns: [
      col("Conversation"),
      col("Scope"),
      end("Participants"),
      col("Last message"),
      end("Unread"),
    ],
  },
  templates: {
    section: "§10.11",
    noun: "template",
    description: // i18n-ignore: fallback, see catalogDescription
      "Per-locale notification templates for push, email, SMS and WhatsApp — invitation, RSVP reminder, lineup published, payment due, clearance expiring — with variables, preview and delivery tracking.",
    records: ["notification_templates", "notification_preferences", "delivery_logs"],
    columns: [col("Template"), col("Channel"), col("Locale"), col("Trigger"), col("Updated")],
  },
  reports: {
    section: "§16.7",
    noun: "report",
    wave: "Wave 3",
    description: // i18n-ignore: fallback, see catalogDescription
      "Cross-module dashboards and exports: attendance, revenue, active athletes, retention and venue utilisation, rolled up in the academy’s reporting currency and scoped by role — scheduled or on demand as CSV, Excel or PDF.",
    records: ["report_definitions", "saved_reports"],
    columns: [col("Report"), col("Scope"), col("Schedule"), col("Last run"), col("Format")],
  },
  roles: {
    section: "§10.7 · §10.8",
    noun: "invitation",
    description: // i18n-ignore: fallback, see catalogDescription
      "Roles, permissions and scoped grants (organization, branch or team, with expiry), plus invitations for coaches, front-desk staff and guardians over email, SMS or link.",
    records: ["roles", "grants", "invitations", "api_keys"],
    columns: [col("Person"), col("Role"), col("Scope"), col("Granted"), col("Expires")],
  },
  integrations: {
    section: "§10.14",
    noun: "webhook",
    wave: "Wave 4",
    description: // i18n-ignore: fallback, see catalogDescription
      "Signed outbound webhooks on domain events with retries and a delivery log, and connectors for accounting (Xero, QuickBooks), calendars, video and WhatsApp Business.",
    records: ["webhook_endpoints", "webhook_deliveries", "integration_connections"],
    columns: [
      col("Endpoint / connector"),
      col("Events"),
      col("Last delivery"),
      end("Failures"),
      col("Status"),
    ],
  },
  privacy: {
    section: "§10.15",
    noun: "request",
    wave: "Wave 0",
    description: // i18n-ignore: fallback, see catalogDescription
      "Compliance in one place: subject data exports (especially for minors), right-to-erasure with export-before-delete and approval, retention policies with scheduled redaction, and the audit timeline.",
    records: ["erasure_requests", "retention_policies", "audits (read)"],
    states: [
      { record: "Erasure request", flow: ["REQUESTED", "APPROVED", "EXPORTED", "REDACTED"] },
    ],
    columns: [col("Subject"), col("Request"), col("Requested"), col("Requested by"), col("Status")],
  },
  subscription: {
    section: "§10.8",
    noun: "plan change",
    description: // i18n-ignore: fallback, see catalogDescription
      "The academy’s own subscription to Academorix: plan, entitlement quotas (organizations, branches, teams, athletes, storage) and feature flags — separate from the academy billing its families.",
    records: ["platform subscription", "entitlements", "feature flags"],
    columns: [col("Entitlement"), end("Used"), end("Limit")],
  },
};

export const catalogFor = (id: string): ModulePage | undefined => CATALOG[id];

/** The catalog key for a module's description: `console.settings.catalog.<camelCaseId>`. */
export const catalogDescriptionKey = (id: string) =>
  `console.settings.catalog.${id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}`;

/**
 * A module page's description in the reader's language (English from `CATALOG` as the
 * fallback). Pure: pass the translator (`useI18n().t`) — this module stays hook-free.
 */
export const catalogDescription = (
  id: string,
  page: ModulePage,
  t: { dynamic: (key: string, fallback: string) => string },
) => t.dynamic(catalogDescriptionKey(id), page.description);
