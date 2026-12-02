import { definePermissions } from "@academorix/iam-core";

/*
 * Academorix's permission catalog — every module that exists today. Adding a feature adds
 * its keys here and to the role bundles in roles.ts; nothing else hard-codes a role list.
 *
 * Commerce keys keep the names `COMMERCE_PERMISSIONS` (domain) already used, so the console
 * and fixture checks swap one-for-one.
 */
export const ACADEMORIX_PERMISSIONS = definePermissions({
  // --- console + tenant --------------------------------------------------------------------
  "console.access": { group: "Console", label: "Open the academy console" },
  "console.workspace": {
    group: "Console",
    label: "Open every console area",
    description:
      "The whole academy workspace. Without it (coaches) the console shows only the areas the role's own permissions reach, limited to their teams.",
  },
  "structure.view": { group: "Academy structure", label: "View organizations, branches and teams" },
  "structure.edit": {
    group: "Academy structure",
    label: "Change branches, seasons, age rules and sport settings",
  },
  "settings.tenant.view": { group: "Settings", label: "See academy-wide settings" },
  "settings.tenant.edit": {
    group: "Settings",
    label: "Change academy profile, account and business entities",
  },
  "settings.billing.manage": { group: "Settings", label: "Manage the academy's plan and billing" },
  "settings.ownership.transfer": { group: "Settings", label: "Transfer academy ownership" },
  // ACA-2676: the academy's own SMS provider credentials (Unifonic / Twilio, write-only) are split
  // from `settings.tenant.edit` and from `notifications.settings.edit`. In the Settings group, so a
  // custom role reaches it exactly as it reached the credentials before (Settings: Full); guests of
  // an organization that requires single sign-on never hold it (iam org-guest-grant-rule.ts).
  "notifications.providers.manage": {
    group: "Settings",
    label: "Set the academy's SMS provider credentials",
    description:
      "Write-only: the credentials are sealed on save and never shown again. Owners and admins by default.",
  },
  "iam.grants.view": { group: "Users & access", label: "See staff and their access" },
  "iam.grants.manage": { group: "Users & access", label: "Give, change and revoke access" },
  "audit.view": { group: "Users & access", label: "Read the audit log" },
  "workflows.view": {
    group: "Users & access",
    label: "See background processes",
    description:
      "The workflow runs view (BL 14.15): stuck or recent runs, their steps and error codes. Never a run's data.",
  },
  "workflows.manage": {
    group: "Users & access",
    label: "Cancel a stuck background process",
    description: "Cancelling a run undoes its finished steps first; the cancel is audited.",
  },
  "audit.reveal_pii": {
    group: "Users & access",
    label: "Reveal personal data in the audit log",
    description:
      "Unmask personal values in an audit diff. Needs a reason; every reveal is itself audited.",
    restricted: true,
  },
  "audit.reveal_special": {
    group: "Users & access",
    label: "Reveal special-category data in the audit log",
    description: "Unmask medical and safeguarding values in an audit diff. DSL rota only.",
    restricted: true,
  },

  // --- athletes (M2) -----------------------------------------------------------------------
  "athletes.view": { group: "Athletes", label: "View athlete profiles" },
  "athletes.create": { group: "Athletes", label: "Register athletes" },
  "athletes.edit": { group: "Athletes", label: "Edit athlete details" },
  "athletes.import": { group: "Athletes", label: "Import athletes" },
  "athletes.enroll": { group: "Athletes", label: "Enroll athletes on teams" },
  "athletes.status": { group: "Athletes", label: "Suspend, reactivate and archive athletes" },
  "athletes.override_age": { group: "Athletes", label: "Enroll outside the age group" },
  "guardians.manage": { group: "Athletes", label: "Add and edit guardians" },
  "households.view": {
    group: "Athletes",
    label: "View families",
    description: "Household details on the Families page: addresses and family links.",
  },
  "documents.manage": { group: "Athletes", label: "Add, edit and verify documents" },
  "documents.upload": { group: "Athletes", label: "Upload a child's documents" },
  // documents & e-signature (agent-care) — verify / reject stay on documents.manage
  "documents.templates.manage": {
    group: "Athletes",
    label: "Edit waiver and consent-form templates",
  },
  "documents.signatures.send": { group: "Athletes", label: "Send forms for e-signature" },
  "documents.sign": { group: "Athletes", label: "Sign waivers and consent forms" },
  "transfers.request": { group: "Athletes", label: "Request transfers" },
  "transfers.approve": { group: "Athletes", label: "Approve and complete transfers" },

  // --- enrollment & CRM (M4) ---------------------------------------------------------------
  "leads.manage": {
    group: "Enrollment",
    label: "Work leads: add, move, log activity, book trials",
  },
  "leads.message": {
    group: "Enrollment",
    label: "Message leads",
    description: "Marketing messages still go only to leads who gave marketing consent.",
  },
  "registrations.review": {
    group: "Enrollment",
    label: "Review registrations",
    description:
      "Accept into a team (creates the athlete, membership and first invoice), waitlist or decline.",
  },
  "waitlist.manage": { group: "Enrollment", label: "Manage waitlists and send offers" },
  "registrations.submit": { group: "Enrollment", label: "Request a place for a child" },
  "offers.respond": { group: "Enrollment", label: "Accept or decline a place offer" },

  // --- teams + scheduling (M3, M5) -----------------------------------------------------------
  "teams.view": { group: "Teams & scheduling", label: "View teams and rosters" },
  "teams.create": { group: "Teams & scheduling", label: "Create teams" },
  "events.manage": {
    group: "Teams & scheduling",
    label: "Create, move and cancel sessions",
  },
  "events.cancel": { group: "Teams & scheduling", label: "Cancel a session with a reason" },
  "attendance.view": { group: "Teams & scheduling", label: "View attendance" },
  "attendance.take": { group: "Teams & scheduling", label: "Take attendance" },
  "attendance.correct": {
    group: "Teams & scheduling",
    label: "Correct a submitted register",
    description: "Needs a reason; gives back and re-takes the sessions it used.",
  },
  "rsvp.chase": { group: "Teams & scheduling", label: "Chase missing RSVPs" },
  "rsvp.respond": { group: "Teams & scheduling", label: "Answer RSVPs" },

  // --- communication (M10) -----------------------------------------------------------------
  "announcements.send": { group: "Communication", label: "Send announcements" },
  "notifications.settings.edit": {
    group: "Communication",
    label: "Change academy notification defaults",
  },
  "notifications.deliveries.retry": { group: "Communication", label: "Retry failed deliveries" },
  // marketing (spec 048) — promotional messages, kept apart from operational communication
  "marketing.view": { group: "Marketing", label: "See campaigns, audiences and results" },
  "marketing.manage": {
    group: "Marketing",
    label: "Create and send campaigns, audiences and templates",
    description: "Promotional messages reach only guardians and adult athletes who opted in.",
  },
  "marketing.approve": {
    group: "Marketing",
    label: "Approve large campaigns",
    description: "A campaign over the approval threshold needs a second member's approval.",
  },
  // messaging (agent-care)
  "messages.send": {
    group: "Communication",
    label: "Message families and adult athletes",
    description: "A guardian is copied automatically on every thread with an athlete under 18.",
  },
  "messages.broadcast": { group: "Communication", label: "Message a whole team or group" },
  "messages.reply": { group: "Communication", label: "Message the academy's staff" },
  "messages.oversee": {
    group: "Safeguarding",
    label: "Read any message thread (safeguarding oversight)",
    description: "DSL rota only. Never implied by owner or admin; every read is logged.",
    restricted: true,
  },
  // community (spec 055): the academy's members-only feed, stories and live sessions
  "community.view": { group: "Community", label: "See the academy community" },
  "community.participate": {
    group: "Community",
    label: "React and comment in the community",
    description:
      "Guardians and athletes also post when the academy switches that on; posts and comments by under-18s wait for a moderator unless the academy turns that off.",
  },
  "community.post": {
    group: "Community",
    label: "Post and share stories to a team, branch or the academy",
    description: "A child appears in a photo or video only with photo consent on file.",
  },
  "community.live": { group: "Community", label: "Start and end a live stream" },
  "community.moderate": {
    group: "Community",
    label: "Review reported and waiting posts and comments",
  },
  "community.oversee": {
    group: "Safeguarding",
    label: "Read any community post or comment (safeguarding oversight)",
    description: "DSL rota only. Never implied by owner or admin; every read is logged.",
    restricted: true,
  },
  "community.publish_external": {
    group: "Community",
    label: "Share a community post to the academy's public social channels",
    description:
      "Owners and admins only, and only while the academy has it switched on. Never reached through a wildcard, an API key or support access. A child leaves the academy only with photo and marketing consent.",
    restricted: true,
  },

  // Showcase (spec 059, services/comms/showcase): pieces made from the media library. Making a
  // draft and queueing a render is `showcase.edit` (owners and admins through "*", a marketing role
  // if the academy makes one); publishing a child's likeness is restricted `showcase.publish`.
  "showcase.edit": {
    group: "Community",
    label: "Make Showcase pieces and render them",
    description:
      "Uses only photos the media library holds with consent; everyone shown is checked when a picture is added and when a render is queued. Never takes a photo down.",
  },
  "showcase.publish": {
    group: "Community",
    label: "Publish Showcase pieces to the academy community",
    description:
      "Owners and admins only. Never reached through a wildcard, an API key or support access. Everyone shown is checked again when the piece goes out and on every view.",
    restricted: true,
  },

  // media library (ACA-893): consented photos the academy already holds (community, goals,
  // staff photos); owners and admins only, through "*".
  "media.manage": {
    group: "Community",
    label: "Browse the media library and take photos down",
    description:
      "Lists only photos the academy holds with consent. A take-down hides the photo everywhere at once, is recorded in the audit log and deletes it after the retention period.",
  },

  // --- guardian safety -----------------------------------------------------------------------
  "safety.manage": {
    group: "Safety",
    label: "Manage safety settings, credentials, clearances and emergency broadcasts",
  },
  "medical.card.read": {
    group: "Safety",
    label: "Read a child's medical card",
    description: "Special-category data: every read is access-logged.",
    restricted: true,
  },
  // medical (M11, agent-care): the profile keys are restricted — owner / admin never hold them
  "medical.status.read": {
    group: "Medical",
    label: "See medical status words (available / injured / cleared, clearance in date)",
  },
  "medical.profile.read": {
    group: "Medical",
    label: "Read full medical profiles",
    description: "Special-category data: medical staff only; every read is audited.",
    restricted: true,
  },
  "medical.profile.edit": {
    group: "Medical",
    label: "Edit medical profiles and clinical notes",
    restricted: true,
  },
  "medical.clearance.manage": {
    group: "Medical",
    label: "Record clearances and injuries",
    description: "Pre-participation feeds eligibility; return-to-play closes an injury.",
    restricted: true,
  },
  "pickup.manage": { group: "Safety", label: "Manage pickup people and codes" },
  "pickup.release": { group: "Safety", label: "Release a child at pickup" },
  "safeguarding.concern.raise": { group: "Safeguarding", label: "Raise a safeguarding concern" },
  "safeguarding.cases.read": {
    group: "Safeguarding",
    label: "Read safeguarding cases",
    description: "DSL rota only. Never implied by owner or admin.",
    restricted: true,
  },
  "safeguarding.cases.manage": {
    group: "Safeguarding",
    label: "Triage, assign and close safeguarding cases",
    restricted: true,
  },

  // --- commerce (M6, M7) — keys match COMMERCE_PERMISSIONS -----------------------------------
  "orders.manage": { group: "Commerce", label: "Manage orders" },
  "refunds.request": { group: "Commerce", label: "Request refunds" },
  "invoices.refund": { group: "Commerce", label: "Approve refunds" },
  "invoices.pay": { group: "Commerce", label: "Pay invoices" },
  "wallet.adjust": { group: "Commerce", label: "Adjust wallets" },
  "payments.record_desk": {
    group: "Commerce",
    label: "Take payment at reception (cash / card terminal)",
  },
  "returns.manage": { group: "Commerce", label: "Manage returns" },
  "disputes.manage": { group: "Commerce", label: "Manage disputes" },
  "cases.manage": { group: "Commerce", label: "Manage cases" },
  "discounts.manage": { group: "Commerce", label: "Manage discounts" },
  "payment_plans.manage": { group: "Commerce", label: "Manage payment plans" },
  "tax.manage": { group: "Commerce", label: "Change tax settings" },
  "finance.manage": { group: "Commerce", label: "Invoices, payments and finance reports" },
  "pricing.manage": {
    group: "Commerce",
    label: "Manage prices, packs, pay-as-you-go rates and booking policies",
  },
  "entitlements.view": { group: "Commerce", label: "View session entitlements and exceptions" },
  "entitlements.adjust": { group: "Commerce", label: "Grant or remove athletes' sessions" },
  "entitlements.exception": {
    group: "Commerce",
    label: "Fund a session when none are left",
    description: "Needs a reason; audited.",
  },
  "extras.decide": { group: "Commerce", label: "Approve, waive or invoice extra sessions" },

  // --- finance ops: expenses + payroll — keys match FINANCE_OPS_PERMISSIONS ----------------
  "expenses.view": { group: "Finance", label: "View expenses" },
  "expenses.submit": { group: "Finance", label: "Submit expenses and reimbursement claims" },
  "expenses.approve": { group: "Finance", label: "Approve expenses up to the threshold" },
  "expenses.approve_large": { group: "Finance", label: "Approve expenses over the threshold" },
  "expenses.pay": { group: "Finance", label: "Mark expenses paid / reimbursed" },
  "expenses.manage": {
    group: "Finance",
    label: "Manage categories, vendors and recurring expenses",
  },
  "payroll.view": {
    group: "Finance",
    label: "View payroll",
    description: "Bank details stay masked.",
  },
  "payroll.prepare": { group: "Finance", label: "Prepare pay runs and adjustments" },
  "payroll.approve": { group: "Finance", label: "Approve pay runs" },
  "payroll.export": {
    group: "Finance",
    label: "Export bank / WPS files and mark payroll paid",
    description: "The export carries full bank details; every export is audited.",
  },
  "payroll.manage": { group: "Finance", label: "Manage pay profiles and bank details" },

  // --- coach studio, player cards, wearables -----------------------------------------------
  "studio.use": { group: "Coaching", label: "Use Coach Studio" },
  "studio.team.edit": { group: "Coaching", label: "Edit a team's boards, plans and lineups" },
  "studio.academy.edit": { group: "Coaching", label: "Edit the academy drill library" },
  "playercard.assess": { group: "Coaching", label: "Assess athletes (player card)" },
  // Media day (services/showcase/mediaday): AI studio portraits of athletes. Owners / admins
  // through "*"; not restricted. Guardian and athlete permissions come with the review flow.
  "mediaday.manage": {
    group: "Media",
    label: "Request, list and cancel AI studio portraits of athletes",
    description:
      "Needs the athlete's photo consent and, once built, the separate AI portrait consent; the portrait stays hidden until the athlete's guardian approves it.",
  },
  // Media day sets (ACA-867, CTO 2 Dec): the academy look, team sets and the download. Behind the
  // `mediaday` module flag (off). The look holds no personal data (kit objects, presets, an age).
  "mediaday.look": {
    group: "Media",
    label: "Set the academy's Media day look",
    description:
      "Studio look, pose, minimum age and the kit photos (shirt, crest, tracksuit). Kit photos show objects, never a person.",
  },
  "mediaday.run": {
    group: "Media",
    label: "Run Media day sets for their teams",
    description:
      "Start, stop and send a team's portrait set. A portrait is made only with the athlete's photo and AI portrait consent, checked when each job starts.",
  },
  "mediaday.download": {
    group: "Media",
    label: "Download Media day portraits families chose to use",
    description: "Short-lived links only; every download is audited.",
  },
  "wearables.view": { group: "Wearables", label: "View wearable session data" },
  "wearables.connect": { group: "Wearables", label: "Connect a wearable" },
  "wearables.epts.fetch": { group: "Wearables", label: "Fetch EPTS sessions" },
  "wearables.suggestions.approve": {
    group: "Wearables",
    label: "Approve player-card suggestions from measured data",
  },

  // --- development: performance tests, pathways, scouting, awards ------------------------------
  "development.tests.record": { group: "Development", label: "Record performance-test results" },
  "development.pb.approve": {
    group: "Development",
    label: "Approve personal bests into the player card",
  },
  "development.pathways.manage": {
    group: "Development",
    label: "Edit pathways and promote athletes between stages",
  },
  "scouting.read": { group: "Development", label: "Read shared scouting notes and watch lists" },
  "scouting.write": {
    group: "Development",
    label: "Write scouting notes, manage watch lists and prospects",
  },
  "scouting.panel": {
    group: "Development",
    label: "Sit on the pathway panel (panel-only scouting notes)",
  },
  "awards.issue": { group: "Development", label: "Issue awards and certificates" },
  "awards.manage": { group: "Development", label: "Edit award and certificate templates" },
  "goals.view": { group: "Development", label: "See athletes' goals, check-ins and cheers" },
  "goals.propose": {
    group: "Development",
    label: "Propose a goal (athletes; guardians of under-12s)",
  },
  "goals.manage": {
    group: "Development",
    label: "Set, approve, decline, extend and drop goals; confirm milestones",
  },
  "goals.settings": { group: "Development", label: "Change the active-goal limit" },

  // --- competition -------------------------------------------------------------------------------
  "competitions.manage": {
    group: "Competition",
    label: "Create competitions, entries and fixtures",
  },
  "competitions.results.enter": {
    group: "Competition",
    label: "Enter fixture results and scorers",
  },
  // Match Day (plan ai-full-scope §16): a scorer records the live event log without managing results.
  "competitions.match.score": {
    group: "Competition",
    label: "Record live match events (goals, substitutions, cards, injury flags)",
  },

  // --- front desk (M9) ---------------------------------------------------------------------
  "reception.use": {
    group: "Front desk",
    label: "Run the front desk: today's arrivals, walk-in lookup and quick actions",
  },
  "reception.checkin": {
    group: "Front desk",
    label: "Check athletes in at the desk or gate and verify pickups",
    description:
      "Records Arrived / Checked in on the safety timeline; never starts or ends a session.",
  },
  "visitors.manage": { group: "Front desk", label: "Log visitors and sell day passes" },
  // Inspection handshake (services/oversight/handshake, ACA-859): the person on duty confirms an
  // authority's inspector at the gate by typing the code on the inspector's phone.
  "inspections.confirm": {
    group: "Front desk",
    label: "Confirm a licensing authority's inspector at the gate",
  },
  "approvals.view": {
    group: "Front desk",
    label: "See the approvals inbox",
    description: "Deciding still needs the owning module's permission (refunds, transfers, …).",
  },
  // Raising a request for someone else to decide (playing up, a discount, leave, a coach clash).
  // Every staff role that could raise one before the key existed holds it (CTO ruling 28 Nov
  // 2026); coaches on their own teams only.
  "approvals.request": {
    group: "Front desk",
    label: "Raise an approval request",
    description:
      "Ask for a playing-up move, a discount, leave or a coach-clash change; someone with the owning module's permission decides it.",
  },
  "leave.approve": { group: "Staff", label: "Approve staff leave requests" },
  // Staff official photos (owner decision 2026-11-14): owners / admins through "*"; not
  // restricted, so an academy may add it to a custom role. Adding one's own photo needs no
  // permission (any staff role, tenancy/staff-photos.ts).
  "staff.photos.review": { group: "Staff", label: "Approve or reject staff official photos" },
  // Workforce (services/workforce/workforce): the duty rota, swaps, availability, leave and
  // Reset a staff member's second step (ACA-2767, services/id/identity/src/modules/identity/actions/staff-factor-reset.ts):
  // owners and admins of the whole academy, through "*". Role-only (role-only.ts): never in a custom
  // role, a direct permission grant or an API key.
  "staff.security.reset": {
    group: "Staff",
    label: "Reset a staff member's second step",
    description:
      "Removes their passkeys, authenticator app and backup codes and signs them out everywhere. Needs your own fresh second step and a reason; recorded in the audit log.",
  },
  // Propose a staff member's new sign-in address (ACA-2771,
  // services/id/identity/src/modules/identity/actions/email-change-proposal.ts): owners and admins of the whole academy,
  // through "*". Role-only (role-only.ts): never in a custom role, a direct permission grant or an
  // API key. The address changes only when the staff member confirms it from the new mailbox.
  "staff.email.propose": {
    group: "Staff",
    label: "Propose a staff member's new sign-in email",
    description:
      "Sends a code to the new address; nothing changes until the staff member confirms it themselves. Needs your own fresh second step; recorded in the audit log.",
  },
  // clocking. Owners / admins through "*"; not restricted, so a custom role may hold any of them.
  "workforce.view": {
    group: "Staff",
    label: "See the duty rota, swaps, leave and clock events of every staff member",
  },
  "workforce.manage": {
    group: "Staff",
    label:
      "Run the duty rota: assign shifts, decide swaps and leave, set entitlements, enter clock events",
  },
  "workforce.self": {
    group: "Staff",
    label: "See and manage your own duty shifts, availability, leave, swaps and clock events",
    description:
      "Acts only on the signed-in person's own records; the staff member is never taken from the request.",
  },
  "workforce.status.view": {
    group: "Staff",
    label: "See who is reachable: a staff member's status word, never a place",
    description:
      "The status word only (on the pitch, in a session, off today, at a tournament). A family sees the staff of their own children's teams; staff and the front desk see every staff member. Never a location, a shift or a reason.",
  },

  // --- facilities + bookings (M11) ----------------------------------------------------------
  "facilities.view": { group: "Facilities", label: "View facilities, bookings and utilisation" },
  "facilities.manage": {
    group: "Facilities",
    label: "Set up facilities: hours, pricing, sub-divisions, blackouts and maintenance",
  },
  "facilities.book": { group: "Facilities", label: "Hold and hire out facilities" },
  "facilities.book_public": { group: "Facilities", label: "Book a lane or court in the app" },
  // Venue cameras (ACA-2830 / ACA-2832): owners / admins through "*"; a branch manager sees camera health only.
  "cameras.view": {
    group: "Facilities",
    label: "See the venue's cameras and recorders, their state and the sessions they record",
  },
  "cameras.manage": {
    group: "Facilities",
    label:
      "Pair a venue recorder or a phone, add a camera that sends its own stream and see its key once, rename or remove a camera, unpair a recorder and switch recording on for a session",
    description:
      "A pairing code works for 10 minutes and once, for one venue. A stream key is shown once; a new key stops the old one at once. Recording still needs the automatic consent gate: it arms only when every checked-in athlete has a filming consent.",
  },
  // The coach live view (ACA-2833, ADR 0081; DPIA section 9: coaches only, never families, never public).
  // Restricted: "*" never reaches it, so an owner or admin watches only with a coach grant on that team.
  "cameras.live.view": {
    group: "Facilities",
    label: "Watch a venue camera live, about a second behind, during their own team's session",
    description:
      "Only while the session is armed: recording switched on and every checked-in athlete with a filming consent. Coaches of the team only; never families or the public, and never sent as a link.",
    restricted: true,
  },

  // --- Planner by Academorix: plans for a new venue or a change (services/planner/planner) ----
  // Owners / admins through "*"; a branch manager is given `planning.view` only (reads plans).
  "planning.plan": {
    group: "Planner",
    label: "Plan a new venue or a change: plot, options, assumptions and evidence",
  },
  "planning.view": { group: "Planner", label: "Read venue plans and their options" },

  // --- Academorix ID links (cross-academy) -----------------------------------------------------
  "person_links.view": { group: "Academorix ID", label: "See Academorix ID link requests" },
  "person_links.request": {
    group: "Academorix ID",
    label: "Look up an Academorix ID and request a link",
    description: "Lookups are rate limited and every one is logged.",
  },
  "person_links.decide": {
    group: "Academorix ID",
    label: "Approve, decline or revoke sharing a child's Academorix ID",
  },

  // --- reports & analytics (M5 analytics, M11 reporting) ---------------------------------------
  "reports.view": {
    group: "Reports",
    label: "See reports and attendance analytics",
    description: "Attendance, retention, coach utilisation, occupancy and the enrollment funnel.",
  },
  "reports.finance": {
    group: "Reports",
    label: "See finance reports (revenue, collections, arrears)",
  },
  "reports.export": {
    group: "Reports",
    label: "Export reports as CSV and schedule email reports",
    description: "Every export is recorded in the audit log.",
  },

  // --- website -----------------------------------------------------------------------------
  "site.content.edit": { group: "Website", label: "Edit the academy website" },

  // --- Oversight (services/oversight): an authority's officials, never an academy ------------
  // Authority-only (ACA-878, CTO rulings 29 Nov): held only through an authority role's bundle
  // (oversight.ts, AUTHORITY_ROLE_PERMISSIONS); never in an academy role, a custom role, an API key
  // or an academy grant (platform/iam refuses them). Restricted, so "*" never reaches them. Two keys,
  // one per write, so each stays with the one role that held it before ACA-878.
  "oversight.answers.permit": {
    group: "Oversight",
    label: "Record video and voice-note answers on a visit",
    description:
      "Asks for a recording permit after the notice was shown and the people present told. Every use is audited with ids only.",
    restricted: true,
  },
  "oversight.answers.settings": {
    group: "Oversight",
    label: "Turn video and voice-note answers on or off",
    description:
      "Changes the authority's recording setting and how long recordings are kept. Every change is audited with ids only.",
    restricted: true,
  },
});

export type AcademorixPermission = (typeof ACADEMORIX_PERMISSIONS.keys)[number];
