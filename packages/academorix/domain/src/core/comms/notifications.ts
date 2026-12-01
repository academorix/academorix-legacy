/**
 * @file notifications.ts
 * @description Purpose: The notification centre's domain rules: categories, payloads per kind, intents, delivery decisions, deep links and needs-you rules.
 * Boundary: pure; services emit intents and the notifications service delivers them.
 * Runtime: any (services, apps, tests).
 * Governing contract: notification centre spec; AGENTS.md PII table.
 */
import type { AiHint, AiHintRequest } from "../ai/ai-hints";
import type { Iso } from "../ids";
import { kindChannels, quietHoursGoverned, textRule } from "./notification-policy";

/**
 * Notification center — the domain rules.
 *
 * Other modules (scheduling, safety, commerce, messaging …) never send anything
 * themselves: they emit a `NotificationIntent`. The notification service turns an
 * intent into an inbox `Notification` plus one delivery per channel that
 * `shouldDeliver()` allows, honouring the recipient's preferences, quiet hours and
 * digest choice. Mandatory intents (safeguarding, account security, failed payment)
 * cannot be muted.
 *
 * The `NotificationIntent` shape is a contract other agents import — change it only
 * additively.
 */

// ───────────────────────────── categories & channels ─────────────────────────────

export const NOTIFICATION_CATEGORIES = [
  "schedule",
  "rsvp",
  "attendance",
  "progress",
  "payments",
  "announcements",
  "documents",
  "messages",
  "community",
  "staff",
  "safeguarding",
  "account",
  "marketing",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

/**
 * A category that belongs to one module. Where that module is off for the academy the category is
 * not offered anywhere it is listed: preferences, inbox filters, the academy's defaults, the
 * template matrix, the delivery-log filter (review 2026-11-12, F5). Nothing is sent in it then.
 */
export const NOTIFICATION_CATEGORY_MODULES = {
  community: "community",
} as const satisfies Partial<Record<NotificationCategory, string>>;
export type NotificationCategoryModule =
  (typeof NOTIFICATION_CATEGORY_MODULES)[keyof typeof NOTIFICATION_CATEGORY_MODULES];

/** Whether a category is listed, given which modules are on (`moduleOn` in each app). */
export function notificationCategoryOffered(
  category: string,
  moduleOn: (module: NotificationCategoryModule) => boolean,
): boolean {
  const module = (NOTIFICATION_CATEGORY_MODULES as Record<string, NotificationCategoryModule>)[
    category
  ];
  return module === undefined || moduleOn(module);
}

export const NOTIFICATION_CHANNELS = ["in_app", "push", "email", "sms", "whatsapp"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export interface CategoryInfo {
  label: string;
  description: string;
  /** Every intent in the category is mandatory (see `isMandatory` for per-kind rules). */
  mandatory: boolean;
  /** Why it can't be muted — shown next to the locked row. */
  mandatoryReason?: string;
}

export const CATEGORY_INFO: Record<NotificationCategory, CategoryInfo> = {
  schedule: {
    label: "Schedule & changes",
    description: "New, moved or cancelled sessions and matches",
    mandatory: false,
  },
  rsvp: {
    label: "RSVP reminders",
    description: "Reminders to answer before a session",
    mandatory: false,
  },
  attendance: {
    label: "Attendance",
    description: "Check-in, absence and late notices",
    mandatory: false,
  },
  progress: {
    label: "Progress & assessments",
    description: "New assessments, goals and reports",
    mandatory: false,
  },
  payments: {
    label: "Payments & billing",
    description: "Invoices, receipts and payment reminders",
    mandatory: false,
    mandatoryReason:
      "Failed payments and suspensions are always sent so a membership isn't paused without warning.",
  },
  announcements: {
    label: "Announcements",
    description: "News from the academy and your coaches",
    mandatory: false,
  },
  documents: {
    label: "Documents & forms",
    description: "Expiring documents, returned uploads and forms to sign",
    mandatory: false,
  },
  messages: { label: "Messages", description: "Direct messages from staff", mandatory: false },
  community: {
    label: "Community",
    description: "Posts, stories, comments and live streams from groups you follow",
    mandatory: false,
  },
  staff: {
    label: "Staff tasks",
    description: "Approvals, expenses, registrations and clearances waiting for you",
    mandatory: false,
    mandatoryReason: "Incident reports to staff follow the safeguarding rules and are always sent.",
  },
  safeguarding: {
    label: "Safeguarding",
    description: "Pickup notices, incidents and welfare updates",
    mandatory: true,
    mandatoryReason:
      "Safeguarding notices keep children safe and are always delivered, even in quiet hours.",
  },
  account: {
    label: "Account & security",
    description: "Sign-ins, password and access changes",
    mandatory: true,
    mandatoryReason: "Security alerts protect your account and are always delivered.",
  },
  marketing: {
    label: "Marketing",
    description: "Camps, offers and academy news you opted into",
    mandatory: false,
  },
};

export interface ChannelInfo {
  label: string;
  /**
   * The default when no per-academy availability is known. SMS and WhatsApp are `false` here:
   * their real availability is derived per academy (SMS: the academy's provider is verified;
   * WhatsApp: Academorix's number is configured) and passed as `DeliveryContext.channelAvailable`
   * — notifications' `channelAvailability()` feeds every reader (shouldDeliver, preference views).
   */
  available: boolean;
}

export const CHANNEL_INFO: Record<NotificationChannel, ChannelInfo> = {
  in_app: { label: "In-app", available: true },
  push: { label: "Push", available: true },
  email: { label: "Email", available: true },
  sms: { label: "SMS", available: false },
  whatsapp: { label: "WhatsApp", available: false },
};

// ───────────────────────────── intents (typed per category) ─────────────────────────────

/** Per-category kinds and their payloads. Add kinds additively. */
export interface NotificationPayloads {
  schedule: {
    session_created: {
      eventId: string;
      startsAt: Iso;
      endsAt?: Iso;
      venue?: string;
      title: string;
    };
    session_changed: {
      eventId: string;
      startsAt: Iso;
      endsAt?: Iso;
      previousStartsAt?: Iso;
      venue?: string;
      title: string;
      /** `coach`: sent to the session's coaches (no RSVP buttons); absent = a family. */
      audience?: "coach";
    };
    session_cancelled: {
      eventId: string;
      startsAt: Iso;
      endsAt?: Iso;
      venue?: string;
      title: string;
      reason?: string;
      /** `coach`: sent to the session's coaches; absent = a family. */
      audience?: "coach";
    };
    /** Competition: a fixture of the recipient's team was played (score from our side). */
    fixture_result: {
      fixtureId: string;
      teamName: string;
      opponent?: string;
      ours: number;
      theirs: number;
      outcome: string;
    };
    /** Coach: one of their sessions starts soon (their `coach.session.reminderMinutes`). */
    coach_session_reminder: { eventId: string; startsAt: Iso; title: string; venue?: string };
    /** Family: a seat freed on a full session they waited for; book it before `offerExpiresAt`. */
    session_waitlist_offer: {
      eventId: string;
      startsAt: Iso;
      title: string;
      offerExpiresAt: Iso;
    };
    /** Spec 058 E.29: the academy cancelled a booked session; units back (+ a make-up lot). */
    booking_changed: {
      bookingId: string;
      sessionId: string;
      change: "academy_cancelled";
      makeUp: boolean;
      units: number;
    };
    /** Competition: a fixture of the recipient's team moved. */
    fixture_moved: {
      fixtureId: string;
      teamName: string;
      startsAt: Iso;
      endsAt?: Iso;
      venue?: string;
      opponent?: string;
    };
    /**
     * A private session moved along: requested, proposed, accepted, cancelled or marked no-show.
     * `audience` says whose copy it is (the guardian's or the coach's). No child name, no price.
     */
    private_session_update: {
      bookingId: string;
      change: "requested" | "proposed" | "accepted" | "cancelled" | "no_show";
      startsAt: Iso;
      audience: "guardian" | "coach";
    };
    /**
     * A seat on a bookable session was taken for the athlete — ONE notice per booking. With the
     * academy's `booking.funding` off it is scheduling's seat notice (the seat fields only); a
     * funded booking's notice comes from commerce instead (spec 058 E.29) and adds what pays for
     * it and the cancellation deadline.
     */
    booking_confirmed: {
      bookingId: string;
      eventId: string;
      startsAt: Iso;
      title: string;
      source?: "allowance" | "credits" | "payg";
      units?: number;
      amountMinor?: number;
      currency?: string;
      cancelDeadline?: Iso;
    };
    /**
     * A seat on a bookable session was given back — ONE notice per cancel. A funded booking's
     * notice (commerce, spec 058 E.29) adds whether its session units came back or were used.
     */
    booking_cancelled: {
      bookingId: string;
      eventId: string;
      startsAt: Iso;
      title: string;
      outcome?: "released" | "forfeited";
      units?: number;
    };
    /**
     * Academorix AI (scheduled workflow, opt-in, flag off by default): the coach's morning brief.
     * The inbox row holds the checked draft; the push says only that it is ready.
     */
    ai_brief_ready: { draftId: string; periodKey: string };
    /** Academorix AI (scheduled workflow, opt-in): a guardian's weekly summary is ready. */
    ai_weekly_ready: { draftId: string; periodKey: string };
    /**
     * Academorix AI (operator-triggered term reports, flag off by default): a coach's term report
     * drafts are ready to review. For the coach only; the push names no child.
     */
    ai_term_drafts_ready: { termKey: string; count: number };
    // --- Match Day (plan ai-full-scope §16): live alerts, in-app + push only ---
    /**
     * A goal in a live match, to the team's families who turned on live match alerts. No child name,
     * no athlete id, no opponent; its push reads "Goal! <team> <score>" (ACA-368).
     */
    match_goal: {
      fixtureId: string;
      teamName: string;
      side: "ours" | "theirs";
      ours: number;
      theirs: number;
      minute: number;
    };
    /**
     * Our goal, to the scorer's own guardians and the scorer themself only: the one match alert
     * that names a child (owner decision, 28 Nov). Everyone else gets `match_goal`.
     */
    match_goal_own_child: {
      fixtureId: string;
      athleteId: string;
      teamName: string;
      ours: number;
      theirs: number;
      minute: number;
    };
    /** The final whistle, to the team's families who turned on live match alerts. */
    match_full_time: { fixtureId: string; teamName: string; ours: number; theirs: number };
  };
  rsvp: {
    rsvp_reminder: { eventId: string; startsAt: Iso; title: string; respondBy?: Iso };
    /** Coach: who is coming to their session (their `coach.rsvpSummary.at` before it). */
    rsvp_summary: {
      eventId: string;
      startsAt: Iso;
      title: string;
      going: number;
      notGoing: number;
      noAnswer: number;
    };
  };
  attendance: {
    marked_absent: { eventId: string; title: string };
    marked_late: { eventId: string; title: string };
    checked_in: { eventId: string; title: string; at: Iso };
    /** Staff: a register you submitted was sent back for correction (2.61). */
    register_rejected: { eventId: string; title: string; reason: string };
    /** N unexcused absences in a row (2.61). Count + team only — no session or note. */
    absence_streak: { athleteId: string; teamId: string; teamName: string; count: number };
    /** Live session tracker stage (safety): arrived / running / ended. */
    session_update: { eventId: string; athleteId: string; stage: string; at: Iso };
  };
  progress: {
    /**
     * Match Day: a player was flagged as possibly hurt in a match. To medical staff covering the
     * team and the child's guardians only, never broadcast; no child name and no detail.
     */
    match_injury_flag: { fixtureId: string; athleteId: string; audience: "medical" | "guardian" };
    /** Match Day: the coach approved a match report; the push names no child. */
    match_report_ready: { fixtureId: string; reportId: string };
    /**
     * Auto stories: a full-time story (the team's families, no child named) or a milestone story
     * (the child's own guardians) went up in the community feed.
     */
    story_posted: { draftId: string; fixtureId: string | null; athleteId: string | null };
    assessment_published: { assessmentId: string; athleteId: string };
    goal_updated: { goalId: string; athleteId: string };
    /** Development: a coach shared a note with the family. */
    note_shared: { noteId: string; athleteId: string };
    /**
     * Video (video.highlights): a coach approved the athlete's highlight reel. No child's name and
     * nothing from the reel: the family opens the match to watch it.
     */
    highlight_reel_ready: { reelId: string; fixtureId: string };
    report_ready: { reportId: string; athleteId: string };
    /** Development: an award / certificate was issued to the athlete. */
    award_issued: { awardId: string; athleteId: string; level: string };
    /** Wearables: the Footbar link stopped working — the guardian who connected it reconnects. */
    wearable_reconnect: { connectionId: string; athleteId: string; provider: string };
    /**
     * Return-to-play: a step was recorded or the athlete was cleared. A status word only: never a
     * diagnosis, a restriction or a note.
     */
    return_to_play_update: { athleteId: string; status: "step" | "cleared" };
    /** An injury or clearance status word changed (`injured` / `available`): the word only. */
    /** A status word only: injured, available, cleared or clearance_valid (never a diagnosis). */
    injury_status: {
      athleteId: string;
      status: "injured" | "available" | "cleared" | "clearance_valid";
    };
  };
  payments: {
    invoice_issued: { invoiceId: string; amountMinor: number; currency: string; dueOn: string };
    payment_due: {
      invoiceId: string;
      amountMinor: number;
      currency: string;
      dueOn: string;
      /** The autopay heads-up: the day the saved card is charged. */
      autopayOn?: string;
    };
    payment_failed: {
      invoiceId: string;
      amountMinor: number;
      currency: string;
      reason?: string;
      /** The invoice's ISO due date, for the email's Gmail Invoice markup (ACA-2874). */
      dueOn?: string;
    };
    payment_received: {
      invoiceId: string;
      paymentId: string;
      /** A part payment: what is still owed on the invoice after it (integer minor units). */
      balanceMinor?: number;
      amountMinor: number;
      currency: string;
      /** Invoice number for the receipt email. */
      number?: string;
      /** The invoice's ISO due date, for the email's Gmail Invoice markup (ACA-2874). */
      dueOn?: string;
    };
    refund_issued: { invoiceId: string; amountMinor: number; currency: string };
    // commerce (agent-commerce) — additive
    refund_requested: { refundId: string; orderId?: string; amountMinor: number; currency: string };
    refund_decided: {
      refundId: string;
      approved: boolean;
      amountMinor: number;
      currency: string;
      /** The credit note's number: the reference the family sees (never the internal id). */
      creditNoteNumber?: string;
    };
    /** The card refund couldn't be returned to the card; the academy follows up. No card details. */
    refund_failed: { refundId: string; orderId?: string; amountMinor: number; currency: string };
    wallet_credit_added: {
      grantId: string;
      amountMinor: number;
      currency: string;
      expiresOn?: string;
      /** Why the credit was given (staff-written), for the email. */
      reason?: string;
    };
    /** Spec 058 E.18: unused session units of a lot expire in `daysLeft` days (7 or 1). */
    session_units_expiring: {
      grantId: string;
      units: number;
      expiresOn: string;
      daysLeft: number;
    };
    /** Spec 058 E.29: a child's usable session units fell to the academy's low mark. */
    session_units_low: { available: number };
    /** Spec 058 E.29: a membership renewed and granted this cycle's sessions. */
    session_allowance_renewed: { grantId: string; units: number; cycleEnd?: string };
    /** Spec 058 E.29: an extra session waits for the payer's authorization (AC-02). */
    extra_session_approval: {
      extraId: string;
      sessionId: string;
      amountMinor?: number;
      currency?: string;
    };
    /** Spec 058 E.29: an authorized extra session was invoiced (the charge receipt). */
    extra_session_charged: {
      extraId: string;
      sessionId: string;
      invoiceId?: string;
      amountMinor: number;
      currency: string;
    };
    order_updated: { orderId: string; status: string };
    return_updated: { returnId: string; orderId: string; status: string };
    case_updated: { caseId: string; status: string };
    dispute_opened: { disputeId: string; amountMinor: number; currency: string; dueBy: Iso };
    /** Staff voided the invoice: nothing is owed on it any more. */
    invoice_voided: { invoiceId: string };
    /** Staff cancelled the payment plan: the remaining instalments are no longer collected. */
    plan_cancelled: { planId: string };
    /** Staff paused the membership (freeze or injury pause) for a window of days. */
    membership_paused: { membershipId: string; from: string; until: string };
    /**
     * A membership was suspended for an unpaid invoice (dunning) and the sessions it had
     * reserved were cancelled. Mandatory, to the payer. No child name: the app shows whose.
     */
    membership_suspended: {
      membershipId: string;
      invoiceId?: string;
      bookingsCancelled: number;
    };
  };
  announcements: {
    announcement: { announcementId: string };
    /** Enrollment (agent-be-money, from people.offer-changed): a place offer to accept by a deadline. */
    place_offer: { offerId: string; teamName: string; status: string; expiresAt: Iso };
    /** Enrollment (from people.registration-decided): a registration was accepted, waitlisted or declined. */
    registration_decided: { registrationId: string; decision: string; teamName?: string };
    /** A transfer to another team was requested or decided; the team name only. */
    transfer_update: {
      transferId: string;
      change: "requested" | "approved" | "declined";
      teamName?: string;
    };
    /**
     * NS11: a family invite by SMS / WhatsApp (people's invite email goes on its own). `link` is
     * the join page as a go.academorix.com short link that expires with the invite (it opens the
     * invite, so treat it as the credential); never a child's name.
     */
    family_invite: {
      inviteId: string;
      link: string;
      expiresAt: Iso;
      /** SMS follows a WhatsApp invite that couldn't be delivered (the academy has both on). */
      smsFallback?: boolean;
    };
  };
  /** Documents & forms (agent-care) — its own category so muting announcements never mutes these. */
  documents: {
    /** A child's document expires in N days (30 / 14 / 7 / 0). */
    document_expiring: {
      documentId: string;
      athleteId: string;
      expiresOn: string;
      threshold: number;
      /** For the email (sent to the child's guardians only). */
      athleteFirstName?: string;
      documentLabel?: string;
    };
    /**
     * A child's pre-participation medical clearance expires today (row 2.55). Ids and the date
     * only — never an outcome, restriction or diagnosis; the copy carries no child's name.
     */
    clearance_expiring: { athleteId: string; clearanceId: string; expiresOn: string };
    /** Staff returned a document — a new copy is needed. */
    document_rejected: {
      documentId: string;
      athleteId: string;
      athleteFirstName?: string;
      documentLabel?: string;
    };
    /**
     * Sites revamp (board QuotePermission): the academy asks a guardian whether it may quote their
     * own words on its website. The ask's id only: no quote, no name, never a child's name; the
     * guardian reads the words in the app and chooses how to be named, or says no.
     */
    quote_permission_asked: { askId: string };
    /** A waiver / consent form is waiting for the guardian's signature. */
    signature_requested: {
      requestId: string;
      athleteId: string;
      athleteFirstName?: string;
      documentLabel?: string;
      dueOn?: string;
    };
    /** A document was uploaded or signed; the status word only, no label, no file name. */
    /** A document was signed or uploaded: ids, the change and the type key only. */
    document_update: {
      documentId: string;
      athleteId: string;
      change: "signed" | "uploaded";
      documentType?: string;
    };
  };
  messages: {
    message: { threadId: string; fromName: string };
    mention: { threadId: string; fromName: string };
  };
  /**
   * Academy community (spec 055). Ids only: the copy is fixed per kind (`communityNotice`), so
   * no caption, comment text, child's name or media reaches a lock screen or the delivery log.
   */
  community: {
    post_published: { postId: string };
    story_published: { postId: string };
    live_started: { liveId: string };
    comment_on_post: { postId: string; commentId: string };
    reply_to_comment: { postId: string; commentId: string };
    post_held: { postId: string };
    post_approved: { postId: string };
    post_removed: { postId: string };
    consent_withdrawn: { postId: string };
    moderation_needed: { targetType: string; targetId: string };
    safety_review: { targetType: string; targetId: string };
    readiness_missing: { missing: string };
    external_consent_withdrawn: { postId: string };
    external_take_down: { postId: string };
  };
  /**
   * Staff push (spec 054 B5): something needs a staff member's decision. Payloads carry ids only
   * and the copy is kind-only (`staffIntent`), so a locked screen never shows a child's name.
   */
  staff: {
    approval_requested: { approvalId: string; kind: string };
    expense_submitted: { expenseId: string };
    registration_submitted: { registrationId: string };
    clearance_due: { athleteId: string; clearanceId: string };
    /** Follows the safeguarding rules: mandatory and urgent. */
    incident_reported_staff: { incidentId: string };
    /** The requester hears the outcome of their request (approved or declined). */
    approval_decided: { approvalId: string; outcome: "approved" | "declined" };
    expense_decided: { expenseId: string; outcome: "approved" | "rejected" };
    expense_paid: { expenseId: string };
    /**
     * Player-card suggestions wait for a coach: one per team per batch. `athleteId` is empty when
     * the batch covers several athletes; `count` is how many suggestions the batch raised.
     */
    card_suggestion_proposed: { suggestionId: string; athleteId: string; count?: number };
    /** Showcase (spec 059): a render finished, failed, or a piece was taken down. Ids only. */
    showcase_render_ready: { pieceId: string };
    showcase_render_failed: { pieceId: string };
    showcase_taken_down: { pieceId: string };
    /**
     * A message was reported: the person who oversees messages opens it (no text here).
     * `reportId` is the reported message's id; `reports` how many reports it has.
     */
    message_reported: { reportId: string; threadId?: string; reports?: number };
    /**
     * Sites revamp (board CoachConsent, "Ask more staff"): the academy asks a staff member to say
     * whether their profile may be shown on its website. Ids only; the member answers in the app
     * (My profile, Website profile), and only they can say yes.
     */
    website_profile_asked: { askId: string };
    /**
     * Sites revamp (board QuotePermission): a guardian answered the academy's request to quote
     * them, or took their yes back. To the member who asked; ids and the answer word only.
     */
    website_quote_answered: { askId: string; answer: "yes" | "no" | "withdrawn" };
    /**
     * Video analysis settled for the coach who started it: ready for review, or could not finish.
     * Ids only; the copy names no child, team, opponent or error.
     */
    video_analysis_ready: { matchId: string; fixtureId: string };
    video_analysis_failed: { matchId: string; fixtureId: string };
    /**
     * Staff official photos (ACA-1470): a photo waits for review (to every `staff.photos.review`
     * holder but the person who added it), or the person's own photo was approved or not. Ids
     * only: never the image, a file id, a link or another person's name; the reason for a "not
     * approved" is read on the person's own profile, never in the notice.
     */
    staff_photo_waiting: { staffId: string };
    staff_photo_approved: { staffId: string };
    staff_photo_rejected: { staffId: string };
    /**
     * ACA-2768: a member of the academy asked to recover their sign-in because they lost every
     * second factor; their second step is removed after the waiting period unless they stop it. To
     * the academy's owners. The member's id only: never a name, an address, a time or a reason.
     */
    member_recovery_requested: { memberId: string };
  };
  safeguarding: {
    pickup_notice: {
      athleteId: string;
      eventId?: string;
      pickupBy: string;
      at: Iso;
      /** For the guardians' email; the local time as shown in the body. */
      athleteFirstName?: string;
      localTime?: string;
    };
    incident_reported: { incidentId: string; athleteId: string };
    concern_update: { concernId: string; athleteId: string };
    welfare_check: { athleteId: string };
    /** Safety: an unknown person tried to collect a child — lead + guardians. */
    pickup_blocked: { athleteId: string; eventId?: string; pickupEventId: string; at: Iso };
    /**
     * Spec 057 V.45: children still waiting for pickup a while after their session ended — the
     * coach who ended it and the pickup lead. A count only, never a child's name.
     */
    late_pickup: { eventId: string; waiting: number; endedAt: Iso; minutes: number };
    /** Safety: a weather/lightning/facility alert that must be acknowledged. */
    emergency_alert: { broadcastId: string; requiresAck: true };
    /** Safety: a new concern routed to the Designated Safeguarding Lead (no detail in the push). */
    concern_raised: { caseId: string; severity: string };
  };
  account: {
    new_sign_in: { device: string; at: Iso };
    password_changed: { at: Iso };
    access_changed: { summary: string };
    /**
     * ACA-2768: a member's self-serve recovery, to the member alone (their devices and verified
     * number). `requested`: someone proved the mailbox and asked to remove the second step;
     * `completed`: it was removed. `link` is the email's own "This wasn't me" page with the request's
     * token in its fragment (a credential for that one request: the inbox, the push and the text
     * carry it, never a log); `expiresAt` bounds the text's secure short link.
     */
    member_recovery_requested: { link: string; expiresAt: Iso };
    member_recovery_completed: { link: string; expiresAt: Iso };
    /**
     * The academy's trial (`trialDays` long, 15 by default) reached a notice offset (Legal v2.2
     * T11: 7 and 1 days before its end, the end, and 30, 60, 83, 89 days after; to
     * `settings.billing.manage` holders). `stage` says which (`trialNoticeStage`); `exportUntil`
     * and `deletesOn` are null while the end-of-service lifecycle is not in force.
     */
    trial_reminder: {
      day: number;
      daysLeft: number;
      trialEndsAt: Iso;
      trialDays: number;
      stage?: "ending" | "ended" | "archived" | "deleting";
      exportUntil?: Iso | null;
      deletesOn?: Iso | null;
    };
    /**
     * The Academorix subscription stayed unpaid: the academy turned read-only for staff, or was
     * suspended (row 2.71, D-10; to `settings.billing.manage` holders). Paying restores it.
     */
    subscription_unpaid: { stage: "read_only" | "suspended"; unpaidSince: Iso };
    /** A BYO messaging provider refused the academy's credentials; the channel is paused (048 7.7). */
    provider_paused: { channel: string; provider: string };
    /**
     * An upload failed the virus scan (or couldn't be scanned) and was quarantined (S.62).
     * `reason: "no_scanner"`: it waited where no scanner is configured and was refused (ACA-2222).
     */
    file_quarantined: {
      fileId: string;
      purpose: string;
      verdict: "infected" | "unscannable";
      reason?: "no_scanner";
    };
    /** An Academorix operator replied to the member's support request (row 2.50); no body. */
    support_ticket_replied: { ticketId: string };
    /** The 15-day trial ended without a plan: the academy is read-only until one is chosen. */
    trial_ended: { endedAt: Iso };
    /** The first Academorix subscription payment failed (the card is retried). */
    subscription_payment_failed: { failedAt: Iso };
    /** An Academorix operator changed the academy's account (trial, plan, credit, go-live). */
    operator_action: {
      action:
        | "trial_extended"
        | "plan_changed"
        | "credit_applied"
        | "went_live"
        // ACA-2165: a person at Academorix decided a requirement (approved / asked for changes).
        | "requirement_approved"
        | "requirement_changes"
        // ACA-2135: a founding academy's free months end; `trialEndsAt` is the first charge.
        | "founding_first_charge";
      /** The requirement key (`trade_licence` …) for the two requirement actions; never the reviewer's reason. */
      requirement?: string;
      plan?: string;
      trialEndsAt?: Iso;
      amountMinor?: number;
      currency?: string;
    };
    /** The academy's closure started (30 days' grace) or was cancelled. */
    closure_update: { change: "started" | "cancelled"; eraseAfter?: Iso };
    /** A role was given, changed or taken away. The role key only. */
    role_changed: { change: "granted" | "changed" | "revoked"; role: string };
    /** A staff invite was accepted (to the person who invited). */
    invite_accepted: { role: string };
    /** A staff invite expires soon and hasn't been accepted (to the person who invited). */
    invite_expiring: { role: string; expiresAt: Iso };
    /** Someone was added to or removed from the organization. */
    organization_member_changed: { change: "added" | "removed"; role?: string };
    /**
     * ACA-2774: an offer to hand over an academy or an organization: offered (to the person offered
     * it), declined (to the owner who offered it), cancelled (to the person it was offered to). Words
     * only, never a name. The handover itself is told by a security mail to both (identity).
     */
    ownership_transfer: {
      stage: "offered" | "declined" | "cancelled";
      of: "academy" | "organization";
    };
    /**
     * An owner signed in with the break-glass passkey while the organization requires its single
     * sign-on: to its other owners and admins. The way only, never who or where.
     */
    organization_break_glass: { via: "passkey" };
    /**
     * A verified single sign-on domain lapsed (its TXT record failed the daily checks), but
     * dropping it would lock out owners or admins of an organization that requires single sign-on,
     * so it stays verified with a warning (auth realm r3): to the organization's owners and admins.
     * The domain and a count only, never who.
     */
    organization_domain_lapsed: { domain: string; people: number };
    /**
     * Academorix asked the academy for a document (ACA-2444, the requirement register): to owners
     * and admins. The requirement id and its kind only: never a value, a document or the reviewer's
     * reason.
     */
    requirement_requested: { requirementId: string; kind: string };
    /**
     * Academorix AI (ADR 0038, `ai.credits.tokenPriced`): the academy used 80% of this month's AI
     * credits. To owners / admins who can edit academy settings or billing; in-app and email,
     * never push; numbers only (never a member, a question or a child). Once per month.
     */
    ai_credits_low: { month: string; used: number; limit: number; resetsAt: Iso };
    /**
     * Academorix AI (ACA-2723, flag `ai.approvals.outside`): an outside assistant asked to make a
     * change and the person has to approve it in Academorix. Says only that something waits: never
     * the change, the amount or a child's name. Opens the approval card.
     */
    ai_approval_waiting: { approvalId: string; expiresAt: Iso };
    /** Academorix AI: the academy used all of this month's AI credits; AI pauses (as above). */
    ai_credits_used_up: { month: string; used: number; limit: number; resetsAt: Iso };
    /**
     * Video Analytics (owner decision 2026-11-12, `ai.video.allowance`): the academy used 80% of
     * this month's videos. Same people, channels and rules as the credit alerts; numbers only.
     */
    ai_video_low: { month: string; used: number; limit: number; resetsAt: Iso };
    /** Video Analytics: every video this month is used; new videos wait for the reset or a pack. */
    ai_video_used_up: { month: string; used: number; limit: number; resetsAt: Iso };
    /**
     * Safeguarding: a concern was raised (or cases are still open) and the academy has no
     * safeguarding lead, so nobody can read it. Owners and admins, a count only: never a child's
     * name, the case or its text (they still cannot read the case).
     */
    no_safeguarding_lead: { cases: number; day: string };
    /**
     * ACA-2901 f4 (identity `email-unlock.ts`, behind `identity.emailStepUpForEnrolled`): the
     * member's console was unlocked, or a "Confirm it's you" passed, with the code mailed to
     * their own address while the account has a passkey or an authenticator app. To the member
     * only, in-app (the email goes from identity with the same link). `link` is the console's
     * "This wasn't me" page with its signed, single-use token; nothing about a child, an academy
     * or a device.
     */
    email_unlock: { at: Iso; surface: "idle_lock" | "step_up"; link: string };
    /**
     * Naming the safeguarding lead (ACA-2881): an owner or admin asked a staff member to be the
     * academy's safeguarding lead, and the offer was then accepted, declined or cancelled. To the
     * academy-wide owners and admins (never a branch admin, ACA-2885), and the offer (and its
     * cancellation) to the person asked. ACA-2885 adds: `expired` (the hourly sweep closed it; to
     * the person who asked), `confirm_needed` (a `dsl` grant waits for another owner's confirmation,
     * the 90-day rule; to the owners who may confirm) and `confirmed` (to the person who was
     * refused, who tries again). ACA-2886 adds the deputy (`position`) and `replaced` (to the
     * person whose lead or deputy position someone else accepted). Ids and a status word only:
     * never a case, a child or anything a safeguarding lead reads.
     */
    safeguarding_lead_nomination: {
      change:
        | "offered"
        | "accepted"
        | "declined"
        | "cancelled"
        | "expired"
        | "confirm_needed"
        | "confirmed"
        | "replaced";
      /** The request (`dsn_…`); absent on a confirmation notice. */
      nominationId?: string;
      /** The seat the request is for (ACA-2886): lead or deputy; absent before ACA-2886. */
      position?: "lead" | "deputy";
      /** The 90-day confirmation (`dgc_…`); on `confirm_needed` and `confirmed` only. */
      confirmationId?: string;
      /** True on the notice to the person asked: it opens their accept / decline page. */
      forNominee: boolean;
    };
  };
  marketing: {
    /** One campaign send (spec 048): `sendId` ties delivery results back to marketing. */
    promotion: { campaignId: string; sendId?: string; url?: string; unsubscribeUrl?: string };
  };
}

export type NotificationKind<C extends NotificationCategory = NotificationCategory> = {
  [K in C]: keyof NotificationPayloads[K] & string;
}[C];

interface IntentFields {
  /** Idempotency: the same key twice produces one notification. */
  dedupeKey: string;
  /** Recipient user id (`usr_…`). Tenant comes from the emitting request, never the intent. */
  recipientUserId: string;
  /** The child this is about — drives guardians' per-child settings. */
  athleteId?: string | null;
  title: string;
  body: string;
  createdAt: Iso;
  /** Restrict to these channels (still subject to preferences). Omit for "all allowed". */
  channels?: NotificationChannel[];
  /**
   * Ask for a "Let AI draft this" hint (plan ai-full-scope §5, `ai.hints`). The notification
   * service attaches it to the inbox item only when the assistant allows it for the recipient
   * (`assistant.aiHintAllowed`); it is never copied into push, email, SMS or WhatsApp.
   */
  ai?: AiHintRequest | null;
}

/** A request to notify one person, emitted by any module. Discriminated on `category` + `kind`. */
export type NotificationIntent = {
  [C in NotificationCategory]: {
    [K in keyof NotificationPayloads[C] & string]: IntentFields & {
      category: C;
      kind: K;
      data: NotificationPayloads[C][K];
    };
  }[keyof NotificationPayloads[C] & string];
}[NotificationCategory];

/** Narrow helper so emitters get payload checking: `notificationIntent("safeguarding", "pickup_notice", {...})`. */
export function notificationIntent<
  C extends NotificationCategory,
  K extends keyof NotificationPayloads[C] & string,
>(
  category: C,
  kind: K,
  fields: IntentFields & { data: NotificationPayloads[C][K] },
): Extract<NotificationIntent, { category: C; kind: K }> {
  return { ...fields, category, kind } as unknown as Extract<
    NotificationIntent,
    { category: C; kind: K }
  >;
}

// ───────────────────────────── mandatory rules ─────────────────────────────

/** Safeguarding, account security, failed payment and a payment suspension can never be muted. */
export function isMandatory(intent: Pick<NotificationIntent, "category" | "kind">): boolean {
  if (CATEGORY_INFO[intent.category].mandatory) return true;
  return (
    (intent.category === "payments" &&
      (intent.kind === "payment_failed" || intent.kind === "membership_suspended")) ||
    isIncidentNotice(intent)
  );
}

/**
 * Mandatory *and* time-critical: sent even on a channel the member muted, never digested. (Quiet
 * hours never hold back a mandatory kind, except the governed account / billing kinds when the
 * academy turned that off; see `shouldDeliver`.)
 */
export function isUrgent(intent: Pick<NotificationIntent, "category" | "kind">): boolean {
  return isChildSafetyNotice(intent) || intent.category === "account";
}

/**
 * The child-safety notices: every safeguarding kind (emergency roll-call, pickup, welfare,
 * incidents, concerns to the DSL rota) and the incident reports that follow the safeguarding rules.
 * The urgent set without account security. Owner rule: these are never metered and never blocked
 * by a plan allowance (the managed SMS / WhatsApp quota in notifications).
 */
export function isChildSafetyNotice(
  intent: Pick<NotificationIntent, "category" | "kind">,
): boolean {
  return intent.category === "safeguarding" || isIncidentNotice(intent);
}

/** The family's attendance and check-in notices (registers, check-in, the live session tracker). */
const ATTENDANCE_SAFETY_KINDS: readonly string[] = [
  "session_update", // live session tracker: arrived / running / ended
  "checked_in",
  "marked_absent",
  "marked_late",
];

/**
 * Account security notices (owner, 15 Nov: "security alerts are never blocked by the text-message
 * allowance"): a new sign-in, a password change, a change to who can access the account. Identity's
 * security emails go through `sendTransactionalEmail` and never touch the allowance.
 */
const ACCOUNT_SECURITY_KINDS: readonly string[] = [
  "new_sign_in",
  "password_changed",
  "access_changed",
  // ACA-2768: a member's self-serve recovery, told to their own devices and number.
  "member_recovery_requested",
  "member_recovery_completed",
];

/**
 * Never metered and never blocked by a plan allowance (the managed SMS / WhatsApp quota). Owner:
 * "registers, check-in, pickup, safeguarding, medical, incidents, emergency alerts and their
 * messages": the child-safety notices plus the family's attendance / check-in notices; and,
 * owner 15 Nov, the account security notices (`ACCOUNT_SECURITY_KINDS`). Billing
 * only: it changes nothing about quiet hours, digests, mutes or opt-in (`isUrgent` is built on
 * `isChildSafetyNotice`, not on this), so an attendance text still needs the member's opt-in.
 * The medical / injury / clearance status kinds never go by text (`TEXT_POLICY`), so no
 * allowance applies to them.
 */
export function isBillingExemptNotice(
  intent: Pick<NotificationIntent, "category" | "kind">,
): boolean {
  return (
    isChildSafetyNotice(intent) ||
    (intent.category === "attendance" && ATTENDANCE_SAFETY_KINDS.includes(intent.kind)) ||
    (intent.category === "account" && ACCOUNT_SECURITY_KINDS.includes(intent.kind))
  );
}

const isIncidentNotice = (intent: Pick<NotificationIntent, "category" | "kind">) =>
  (intent.category === "staff" && intent.kind === "incident_reported_staff") ||
  // A child-safety report in the community reaches the safeguarding lead like an incident does.
  (intent.category === "community" && intent.kind === "safety_review");

export type StaffNotificationKind = keyof NotificationPayloads["staff"] & string;

/**
 * Kind-only copy for staff pushes (spec 054 Requirement 10.3): no child's name, no medical detail,
 * no amount — it says what kind of thing needs attention; the record opens on tap.
 *
 * This is the English text stored on the inbox row (the producer's default). What a recipient
 * reads is in their language: notifications renders push and email from `STAFF_TEMPLATE_COPY`
 * (services/platform/notifications/src/modules/notifications/functions/templates.function.ts, en / ar / ru), and the apps show the row from
 * the `notifications.staff.<kind>.title|body` catalogue keys.
 */
export const STAFF_PUSH_COPY: Record<StaffNotificationKind, { title: string; body: string }> = {
  approval_requested: { title: "Approval needed", body: "A request is waiting for your decision." },
  expense_submitted: { title: "Expense to review", body: "An expense claim is waiting for you." },
  registration_submitted: {
    title: "New registration",
    body: "A registration is waiting for review.",
  },
  clearance_due: { title: "Clearance due", body: "An athlete's clearance needs recording." },
  incident_reported_staff: { title: "Incident reported", body: "Open the app to read the report." },
  approval_decided: { title: "Request decided", body: "Open the app to see the decision." },
  expense_decided: { title: "Expense decided", body: "Open the app to see the decision." },
  expense_paid: { title: "Expense paid", body: "Your expense claim was paid." },
  card_suggestion_proposed: {
    title: "Card suggestion",
    body: "A player card has a suggestion to review.",
  },
  showcase_render_ready: { title: "Your render is ready", body: "Open Showcase to see it." },
  showcase_render_failed: { title: "A render failed", body: "Open Showcase to try again." },
  showcase_taken_down: {
    title: "A Showcase piece was taken down",
    body: "A Showcase piece was taken down because a consent changed.",
  },
  message_reported: { title: "Message reported", body: "A message was reported for review." },
  website_profile_asked: {
    title: "Website profile",
    body: "The academy asks whether your profile can be shown on its website.",
  },
  website_quote_answered: {
    title: "Website quote",
    body: "A guardian answered your request to quote them on the website.",
  },
  video_analysis_ready: {
    title: "Video analysis ready",
    body: "A match analysis is ready for your review.",
  },
  video_analysis_failed: {
    title: "Video analysis not finished",
    body: "The analysis could not finish. Open the match to try again.",
  },
  staff_photo_waiting: {
    title: "Staff photo to review",
    body: "A staff photo is waiting for your review.",
  },
  staff_photo_approved: {
    title: "Staff photo approved",
    body: "Your official staff photo was approved.",
  },
  staff_photo_rejected: {
    title: "Staff photo not approved",
    body: "Your official staff photo was not approved. Open your profile to see why and add another.",
  },
  member_recovery_requested: {
    title: "Account recovery requested",
    body: "A member of your academy asked to recover their sign-in. Their second step is removed after the waiting period.",
  },
};

/** One staff push per recipient (recipients resolved server-side from grants in the record's scope). */
export function staffIntents<K extends StaffNotificationKind>(input: {
  kind: K;
  /** The record id the dedupe key is built on (one push per record per recipient). */
  recordId: string;
  data: NotificationPayloads["staff"][K];
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const copy = STAFF_PUSH_COPY[input.kind];
  return input.recipientUserIds.map((recipientUserId) =>
    notificationIntent("staff", input.kind, {
      dedupeKey: `staff.${input.kind}:${input.recordId}:${recipientUserId}`,
      recipientUserId,
      title: copy.title,
      body: copy.body,
      createdAt: input.at,
      data: input.data,
    }),
  );
}

/** Channels a mandatory intent always reaches, whatever the matrix says. */
export const MANDATORY_CHANNELS: readonly NotificationChannel[] = ["in_app", "push", "email"];

/** Is a (category, channel) cell locked on in the preferences matrix? */
export function isLockedCell(
  category: NotificationCategory,
  channel: NotificationChannel,
): boolean {
  return CATEGORY_INFO[category].mandatory && MANDATORY_CHANNELS.includes(channel);
}

// ───────────────────────────── preferences ─────────────────────────────

export type ChannelMatrix = Record<NotificationCategory, Record<NotificationChannel, boolean>>;
export type DeliveryMode = "instant" | "digest";

export interface QuietHours {
  enabled: boolean;
  /** Local wall-clock `HH:MM` in `Preference.timezone`. `start > end` spans midnight. */
  start: string;
  end: string;
}

export interface ChildPreference {
  /** Mute everything (non-mandatory) about this child. */
  paused?: boolean;
  /** Partial matrix overriding the guardian's defaults for this child. */
  matrix?: Partial<Record<NotificationCategory, Partial<Record<NotificationChannel, boolean>>>>;
}

export interface Preference {
  userId: string;
  /** IANA zone, e.g. `Asia/Dubai`. */
  timezone: string;
  matrix: ChannelMatrix;
  quietHours: QuietHours;
  mode: Record<NotificationCategory, DeliveryMode>;
  /** Local `HH:MM` the daily digest goes out. */
  digestAt: string;
  /** Guardians only: keyed by athlete id. */
  children: Record<string, ChildPreference>;
}

/** The one quiet-hours default (spec 057 V.23): onboarding, the domain and the 049 key share it. */
export const DEFAULT_QUIET_HOURS: Readonly<QuietHours> = {
  enabled: true,
  start: "22:00",
  end: "07:00",
};

/** Category defaults (console "Settings → Notifications" edits the academy's copy). */
export function defaultMatrix(): ChannelMatrix {
  const on = (push: boolean, email: boolean): Record<NotificationChannel, boolean> => ({
    in_app: true,
    push,
    email,
    sms: false,
    whatsapp: false,
  });
  return {
    schedule: on(true, true),
    rsvp: on(true, false),
    attendance: on(true, false),
    progress: on(true, false),
    payments: on(true, true),
    announcements: on(true, true),
    documents: on(true, true),
    // Messages email only reaches a member with no registered push device (`messageEmailAllowed`);
    // staff tasks email by default so a registration or incident isn't missed off the app.
    messages: on(true, true),
    community: on(true, false),
    // SMS is the fallback for the urgent / safety kinds when push can't reach the person
    // (FOLLOWUP-G): on by default here, changeable; every other kind of these categories never
    // goes by SMS (`TEXT_POLICY`).
    staff: { ...on(true, true), sms: true },
    safeguarding: { ...on(true, true), sms: true },
    account: { ...on(true, true), sms: true },
    marketing: on(false, false),
  };
}

export function defaultPreference(userId: string, timezone = "Asia/Dubai"): Preference {
  const mode = Object.fromEntries(NOTIFICATION_CATEGORIES.map((c) => [c, "instant"])) as Record<
    NotificationCategory,
    DeliveryMode
  >;
  return {
    userId,
    timezone,
    matrix: defaultMatrix(),
    quietHours: { ...DEFAULT_QUIET_HOURS },
    mode,
    digestAt: "18:00",
    children: {},
  };
}

/** Effective on/off for one cell, after per-child overrides. Ignores mandatory locks. */
export function channelEnabled(
  prefs: Preference,
  category: NotificationCategory,
  channel: NotificationChannel,
  athleteId?: string | null,
): boolean {
  const child = athleteId ? prefs.children[athleteId] : undefined;
  if (child?.paused) return false;
  const override = child?.matrix?.[category]?.[channel];
  if (override !== undefined) return override;
  return prefs.matrix[category][channel];
}

// ───────────────────────────── time helpers (timezone-aware) ─────────────────────────────

export function parseClock(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) throw new Error(`Expected HH:MM, got "${hhmm}"`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) throw new Error(`Expected HH:MM, got "${hhmm}"`);
  return h * 60 + min;
}

/** Minutes since local midnight of `now` in `timeZone`. */
const clockFormats = new Map<string, Intl.DateTimeFormat>();
/** Formatters are costly to build; one per zone. */
function clockFormat(timeZone: string): Intl.DateTimeFormat {
  let f = clockFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    clockFormats.set(timeZone, f);
  }
  return f;
}

export function localMinutes(now: Date, timeZone: string): number {
  const parts = clockFormat(timeZone).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return (h % 24) * 60 + m;
}

/** Is `now` inside the window `[start, end)`? Handles windows that cross midnight. */
export function inQuietHours(quiet: QuietHours, timeZone: string, now: Date): boolean {
  if (!quiet.enabled) return false;
  const start = parseClock(quiet.start);
  const end = parseClock(quiet.end);
  if (start === end) return false;
  const t = localMinutes(now, timeZone);
  return start < end ? t >= start && t < end : t >= start || t < end;
}

/** The next instant the local clock in `timeZone` reads `hhmm` (strictly after `now`'s minute). */
export function nextLocalTime(hhmm: string, timeZone: string, now: Date): Date {
  const target = parseClock(hhmm);
  const t = localMinutes(now, timeZone);
  let delta = (target - t + 1440) % 1440;
  if (delta === 0) delta = 1440;
  const base = new Date(now.getTime());
  base.setUTCSeconds(0, 0);
  // Re-check once to absorb a DST shift inside the gap.
  const guess = new Date(base.getTime() + delta * 60_000);
  const drift = localMinutes(guess, timeZone) - target;
  return drift === 0
    ? guess
    : new Date(guess.getTime() - (((drift + 720 + 1440) % 1440) - 720) * 60_000);
}

// ───────────────────────────── shouldDeliver ─────────────────────────────

export type DeliveryAction = "send" | "defer" | "digest" | "skip";

export interface ChannelDecision {
  channel: NotificationChannel;
  action: DeliveryAction;
  /** When a `defer` / `digest` should go out. */
  sendAt?: Iso;
  reason:
    | "enabled"
    | "mandatory"
    | "muted"
    | "child_paused"
    | "quiet_hours"
    | "digest"
    | "channel_unavailable"
    | "not_requested"
    | "no_push_permission"
    /** Marketing only: no effective opt-in for this channel (spec 048, second consent layer). */
    | "no_consent"
    /** A sandbox academy reaches only its staff outside the inbox (row 20.28). */
    | "sandbox"
    /** Messages email is a fallback for a member with no push device; this one has one. */
    | "push_available"
    /** Messages email is limited to one per thread per hour per member. */
    | "rate_limited"
    /** FOLLOWUP-G: this kind never goes on this channel (`TEXT_POLICY`). */
    | "not_allowed"
    /** NS11: the academy hasn't turned this channel on for the kind (family invites). */
    | "academy_off";
}

export interface DeliveryPlan {
  mandatory: boolean;
  urgent: boolean;
  decisions: ChannelDecision[];
}

export interface DeliveryContext {
  /** Recipient has granted OS push permission on at least one device. */
  pushPermitted?: boolean;
  /**
   * Per-academy availability (SMS once the academy's provider is verified). Omitted channels
   * fall back to `CHANNEL_INFO[channel].available`.
   */
  channelAvailable?: Partial<Record<NotificationChannel, boolean>>;
  /** Marketing only: channels with an effective opt-in. Every other channel is skipped. */
  marketingConsent?: Partial<Record<NotificationChannel, boolean>>;
  /** A sandbox academy and a recipient who isn't staff there: the inbox only, nothing leaves. */
  sandboxNonStaff?: boolean;
  /**
   * Messages only: this member already got a message email for the same thread within the last
   * hour (`MESSAGE_EMAIL_WINDOW_MS`). Anything further waits for the next window.
   */
  messageEmailRecent?: boolean;
  /**
   * FOLLOWUP-B: the academy setting "Urgent account notices ignore quiet hours" (default on).
   * `false` holds the governed account / billing kinds (`QUIET_HOURS_GOVERNED_KINDS`) until quiet
   * hours end; nothing else reads it.
   */
  urgentAccountIgnoresQuietHours?: boolean;
  /** NS11: the academy's own switch per text channel, for `academy`-rule kinds (family invites). */
  academyText?: Partial<Record<"sms" | "whatsapp", boolean>>;
}

/** One message email per thread per member per hour. */
export const MESSAGE_EMAIL_WINDOW_MS = 3_600_000;

/**
 * Decide, per channel, what happens to an intent for its recipient right now.
 *
 * - In-app is always recorded (it's the inbox) unless the intent restricts channels.
 * - Mandatory intents ignore mutes on `MANDATORY_CHANNELS` and quiet hours; urgent ones also ignore digest.
 *   The one exception: an academy that turned "Urgent account notices ignore quiet hours" off holds
 *   the governed account / billing kinds until quiet hours end (`QUIET_HOURS_GOVERNED_KINDS`).
 * - SMS / WhatsApp follow the kind's `TEXT_POLICY` rule before the matrix is read.
 * - Otherwise: muted → skip; digest mode → digest at `digestAt`; quiet hours → defer to window end
 *   (in-app is never deferred — it's silent).
 */
export function shouldDeliver(
  intent: NotificationIntent,
  prefs: Preference,
  now: Date,
  ctx: DeliveryContext = {},
): DeliveryPlan {
  const mandatory = isMandatory(intent);
  const urgent = isUrgent(intent);
  const quiet = inQuietHours(prefs.quietHours, prefs.timezone, now);
  const child = intent.athleteId ? prefs.children[intent.athleteId] : undefined;
  const cap = kindChannels(intent);

  const decisions = NOTIFICATION_CHANNELS.map((channel): ChannelDecision => {
    if (intent.channels && !intent.channels.includes(channel))
      return { channel, action: "skip", reason: "not_requested" };
    if (ctx.sandboxNonStaff && channel !== "in_app")
      return { channel, action: "skip", reason: "sandbox" };
    if (!(ctx.channelAvailable?.[channel] ?? CHANNEL_INFO[channel].available))
      return { channel, action: "skip", reason: "channel_unavailable" };
    // The per-kind cap covers only the kinds added with it (notification-policy.ts): a kind that
    // existed before has none, so its matrix cells, SMS / WhatsApp and the mandatory forcing
    // below are untouched.
    if (!intent.channels && cap && !cap.includes(channel))
      return { channel, action: "skip", reason: "not_requested" };
    if (intent.category === "marketing" && !ctx.marketingConsent?.[channel])
      return { channel, action: "skip", reason: "no_consent" };
    if (channel === "push" && ctx.pushPermitted === false)
      return { channel, action: "skip", reason: "no_push_permission" };
    // SMS / WhatsApp per kind (FOLLOWUP-G, notification-policy.ts `TEXT_POLICY`).
    const rule = channel === "sms" || channel === "whatsapp" ? textRule(intent, channel) : null;
    if (rule === "never") return { channel, action: "skip", reason: "not_allowed" };
    // Urgent / safety: SMS only when push can't reach the person.
    if (rule === "fallback" && ctx.pushPermitted !== false)
      return { channel, action: "skip", reason: "push_available" };
    if (rule === "academy" && !ctx.academyText?.[channel as "sms" | "whatsapp"])
      return { channel, action: "skip", reason: "academy_off" };

    const forced = mandatory && MANDATORY_CHANNELS.includes(channel);
    // Marketing: the consent ledger (checked above) is the switch, not the preferences matrix;
    // an `academy`-rule kind: the academy's switch (checked above).
    // An `always`-rule kind (a member's own recovery notices): every time, whatever the matrix.
    const enabled =
      intent.category === "marketing" ||
      rule === "academy" ||
      rule === "always" ||
      channelEnabled(prefs, intent.category, channel, intent.athleteId);
    if (!enabled && !forced) {
      return { channel, action: "skip", reason: child?.paused ? "child_paused" : "muted" };
    }
    // Messages email is the fallback for a member the push can't reach, at most once an hour
    // per thread: it says only that a message is waiting (never its text).
    if (channel === "email" && intent.category === "messages") {
      if (ctx.pushPermitted === true) return { channel, action: "skip", reason: "push_available" };
      if (ctx.messageEmailRecent) return { channel, action: "skip", reason: "rate_limited" };
    }
    if (channel === "in_app")
      return { channel, action: "send", reason: forced && !enabled ? "mandatory" : "enabled" };
    // FOLLOWUP-B: with the academy's "Urgent account notices ignore quiet hours" off, only the
    // governed account / billing kinds wait for quiet hours to end. Safeguarding, emergency,
    // pickup, medical-alert and security kinds are never on that list.
    if (quiet && ctx.urgentAccountIgnoresQuietHours === false && quietHoursGoverned(intent))
      return {
        channel,
        action: "defer",
        sendAt: nextLocalTime(prefs.quietHours.end, prefs.timezone, now).toISOString(),
        reason: "quiet_hours",
      };
    if (urgent)
      return { channel, action: "send", reason: forced && !enabled ? "mandatory" : "enabled" };

    // A messages email is the generic "new message" notice: it is never folded into a digest,
    // which would list the preview text it must not carry.
    if (
      !mandatory &&
      rule !== "academy" &&
      prefs.mode[intent.category] === "digest" &&
      !(channel === "email" && intent.category === "messages")
    ) {
      return {
        channel,
        action: "digest",
        sendAt: nextLocalTime(prefs.digestAt, prefs.timezone, now).toISOString(),
        reason: "digest",
      };
    }
    // Quiet hours hold back only what the member may turn off: a mandatory kind always goes
    // through (spec 057 settings table: "mandatory kinds ... always bypass").
    if (quiet && !mandatory) {
      return {
        channel,
        action: "defer",
        sendAt: nextLocalTime(prefs.quietHours.end, prefs.timezone, now).toISOString(),
        reason: "quiet_hours",
      };
    }
    return { channel, action: "send", reason: forced && !enabled ? "mandatory" : "enabled" };
  });

  return { mandatory, urgent, decisions };
}

// ───────────────────────────── digest batching ─────────────────────────────

export interface DigestEntry {
  intent: NotificationIntent;
  channel: NotificationChannel;
  sendAt: Iso;
}

export interface DigestBatch {
  recipientUserId: string;
  channel: NotificationChannel;
  sendAt: Iso;
  /** Grouped by category, in `NOTIFICATION_CATEGORIES` order. */
  sections: { category: NotificationCategory; label: string; items: NotificationIntent[] }[];
  count: number;
}

/** Group digest-bound intents into one message per recipient × channel × send time; dedupes by `dedupeKey`. */
export function batchDigests(entries: DigestEntry[]): DigestBatch[] {
  const groups = new Map<string, DigestEntry[]>();
  for (const e of entries) {
    const key = `${e.intent.recipientUserId}|${e.channel}|${e.sendAt}`;
    const list = groups.get(key) ?? [];
    if (!list.some((x) => x.intent.dedupeKey === e.intent.dedupeKey)) list.push(e);
    groups.set(key, list);
  }
  return [...groups.values()]
    .map((list) => {
      const first = list[0]!;
      const sections = NOTIFICATION_CATEGORIES.map((category) => ({
        category,
        label: CATEGORY_INFO[category].label,
        items: list
          .filter((e) => e.intent.category === category)
          .map((e) => e.intent)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      })).filter((s) => s.items.length > 0);
      return {
        recipientUserId: first.intent.recipientUserId,
        channel: first.channel,
        sendAt: first.sendAt,
        sections,
        count: list.length,
      };
    })
    .sort(
      (a, b) =>
        a.sendAt.localeCompare(b.sendAt) || a.recipientUserId.localeCompare(b.recipientUserId),
    );
}

// ───────────────────────────── inbox model ─────────────────────────────

export type InlineActionKind = "rsvp_going" | "rsvp_not_going" | "pay" | "acknowledge";

export interface InlineAction {
  kind: InlineActionKind;
  label: string;
  /** Navigating actions (Pay) open a screen; they never charge from the inbox. */
  navigates: boolean;
}

export interface DeepLink {
  /** Expo Router path in `apps/academorix/mobile`. */
  mobile: string;
  /** Console route in `apps/academorix/console`. */
  console: string;
}

export interface Notification {
  id: string;
  recipientUserId: string;
  category: NotificationCategory;
  kind: string;
  title: string;
  body: string;
  athleteId: string | null;
  createdAt: Iso;
  readAt: Iso | null;
  archivedAt: Iso | null;
  mandatory: boolean;
  deepLink: DeepLink | null;
  actions: InlineAction[];
  /** Set once an inline action has been taken (e.g. "rsvp_going"). */
  actedWith: InlineActionKind | null;
  data: Record<string, string | number | boolean | null | undefined>;
  /** "Let AI draft this" (in-app only; present only while the server allows it). */
  ai?: AiHint | null;
  /** The kind asks this person to act (`NEEDS_YOU`, R1-08); set by the server on every item. */
  needsYou?: boolean;
  /** When the kind has one: the time by which to act (a date-only field is the end of that day, UTC). */
  deadline?: Iso | null;
}

export type InboxFolder = "unread" | "read" | "archived" | "all";

export function inFolder(
  n: Pick<Notification, "readAt" | "archivedAt">,
  folder: InboxFolder,
): boolean {
  if (folder === "archived") return n.archivedAt !== null;
  if (n.archivedAt !== null) return false;
  if (folder === "unread") return n.readAt === null;
  if (folder === "read") return n.readAt !== null;
  return true;
}

export function unreadCount(items: Pick<Notification, "readAt" | "archivedAt">[]): number {
  return items.filter((n) => inFolder(n, "unread")).length;
}

// ───────────────────────────── deep links & safe actions ─────────────────────────────

type LinkBuilder = (data: Record<string, unknown>) => DeepLink | null;
/** A job's own console path ("/athletes"); anything else falls back to the home page. */
const jobLink = (v: unknown) =>
  typeof v === "string" && /^\/(?!\/)[\w\-/?=&.]*$/.test(v) ? v : "/";
const s = (v: unknown) => (typeof v === "string" ? encodeURIComponent(v) : "");

/**
 * The "This wasn't me" page with its token (ACA-2901 f4). ACA-2952: `#token=` is the link's form;
 * `?token=` is legacy, accepted only for a notice stored before the move. Nothing else passes.
 */
const WASNT_ME_LINK = /^\/security\/wasnt-me(?:#token=|\?token=)[\w.%-]+$/;

/** The recovery page's path, a 256-bit token in its fragment (member-recovery.ts `recoveryLink`). */
const RECOVERY_LINK = /^https?:\/\/[^/?#\s]+(\/recover\/cancel#t=[A-Za-z0-9_-]{43})$/;

/**
 * ACA-2768: where a member's recovery notice opens. The "This wasn't me" page on the sign-in host
 * (path and fragment: the token stays in the fragment, never sent to a server by the browser); any
 * other value opens Sign-in and security instead, so a notice can never send the app elsewhere.
 */
export function memberRecoveryNoticeLink(link: unknown): DeepLink {
  const m = typeof link === "string" ? RECOVERY_LINK.exec(link) : null;
  const path = m?.[1];
  return path
    ? { mobile: path, console: path }
    : { mobile: "/settings", console: "/settings/security" };
}

/** Deep-link routing table: `category.kind` → app routes. Keep in step with the apps' routers. */
export const DEEP_LINKS: Partial<Record<`${NotificationCategory}.${string}`, LinkBuilder>> = {
  "schedule.session_created": (d) => ({
    mobile: `/events/${s(d.eventId)}`,
    console: `/schedule/events/${s(d.eventId)}`,
  }),
  "schedule.session_changed": (d) => ({
    mobile: `/events/${s(d.eventId)}`,
    console: `/schedule/events/${s(d.eventId)}`,
  }),
  "schedule.session_cancelled": (d) => ({
    mobile: `/events/${s(d.eventId)}`,
    console: `/schedule/events/${s(d.eventId)}`,
  }),
  "schedule.fixture_result": (d) => ({
    mobile: `/competition/${s(d.fixtureId)}`,
    console: `/competition/fixtures/${s(d.fixtureId)}`,
  }),
  "schedule.match_goal": (d) => ({
    mobile: `/match/${s(d.fixtureId)}/live`,
    console: `/competition/match-live?fixture=${s(d.fixtureId)}`,
  }),
  "schedule.match_goal_own_child": (d) => ({
    mobile: `/match/${s(d.fixtureId)}/live`,
    console: `/competition/match-live?fixture=${s(d.fixtureId)}`,
  }),
  "schedule.match_full_time": (d) => ({
    mobile: `/match/${s(d.fixtureId)}/live`,
    console: `/competition/match-live?fixture=${s(d.fixtureId)}`,
  }),
  "progress.match_injury_flag": (d) => ({
    mobile: `/match/${s(d.fixtureId)}/live`,
    console: `/competition/match-live?fixture=${s(d.fixtureId)}`,
  }),
  "progress.match_report_ready": (d) => ({
    mobile: `/match/${s(d.fixtureId)}/summary`,
    console: `/competition/match-reports`,
  }),
  "progress.story_posted": (d) =>
    d.athleteId
      ? { mobile: `/players/${s(d.athleteId)}`, console: `/people/athletes/${s(d.athleteId)}` }
      : d.fixtureId
        ? {
            mobile: `/match/${s(d.fixtureId)}/live`,
            console: `/competition/match-live?fixture=${s(d.fixtureId)}`,
          }
        : null,
  "schedule.fixture_moved": (d) => ({
    mobile: `/competition/${s(d.fixtureId)}`,
    console: `/competition/fixtures/${s(d.fixtureId)}`,
  }),
  "rsvp.rsvp_reminder": (d) => ({
    mobile: `/events/${s(d.eventId)}`,
    console: `/schedule/events/${s(d.eventId)}`,
  }),
  "rsvp.rsvp_summary": (d) => ({
    mobile: `/events/${s(d.eventId)}`,
    console: `/schedule/events/${s(d.eventId)}`,
  }),
  "schedule.coach_session_reminder": (d) => ({
    mobile: `/events/${s(d.eventId)}`,
    console: `/schedule/events/${s(d.eventId)}`,
  }),
  "schedule.booking_confirmed": (d) => ({
    mobile: `/events/${s(d.eventId)}`,
    console: `/schedule/events/${s(d.eventId)}`,
  }),
  // A funded cancel (units back or used) opens the wallet; a seat-only cancel, the session.
  "schedule.booking_cancelled": (d) =>
    d.outcome
      ? { mobile: "/wallet", console: "/finance/entitlements" }
      : { mobile: `/events/${s(d.eventId)}`, console: `/schedule/events/${s(d.eventId)}` },
  "schedule.booking_changed": () => ({ mobile: "/wallet", console: "/finance/entitlements" }),
  "schedule.session_waitlist_offer": (d) => ({
    mobile: `/events/${s(d.eventId)}`,
    console: `/schedule/events/${s(d.eventId)}`,
  }),
  "attendance.marked_absent": (d) => ({
    mobile: `/events/${s(d.eventId)}`,
    console: `/schedule/events/${s(d.eventId)}`,
  }),
  "attendance.marked_late": (d) => ({
    mobile: `/events/${s(d.eventId)}`,
    console: `/schedule/events/${s(d.eventId)}`,
  }),
  "attendance.register_rejected": (d) => ({
    mobile: `/attendance/${s(d.eventId)}`,
    console: `/attendance/registers`,
  }),
  "attendance.absence_streak": (d) => ({
    mobile: `/players/${s(d.athleteId)}`,
    console: `/people/athletes/${s(d.athleteId)}`,
  }),
  "attendance.checked_in": (d) => ({
    mobile: `/events/${s(d.eventId)}`,
    console: `/schedule/events/${s(d.eventId)}`,
  }),
  "progress.assessment_published": (d) => ({
    mobile: `/players/${s(d.athleteId)}`,
    console: `/people/athletes/${s(d.athleteId)}`,
  }),
  "progress.goal_updated": (d) => ({
    mobile: `/players/${s(d.athleteId)}`,
    console: `/people/athletes/${s(d.athleteId)}`,
  }),
  "progress.note_shared": (d) => ({
    mobile: `/players/${s(d.athleteId)}`,
    console: `/people/athletes/${s(d.athleteId)}`,
  }),
  "progress.highlight_reel_ready": (d) => ({
    mobile: `/match/${s(d.fixtureId)}/highlights`,
    console: `/competition/video/highlights`,
  }),
  "progress.report_ready": (d) => ({
    mobile: `/players/${s(d.athleteId)}`,
    console: `/people/athletes/${s(d.athleteId)}`,
  }),
  "progress.award_issued": (d) => ({
    mobile: `/players/${s(d.athleteId)}`,
    console: `/people/athletes/${s(d.athleteId)}`,
  }),
  "progress.wearable_reconnect": (d) => ({
    mobile: `/players/${s(d.athleteId)}`,
    console: `/people/athletes/${s(d.athleteId)}`,
  }),
  "payments.invoice_issued": (d) => ({
    mobile: `/invoices/${s(d.invoiceId)}`,
    console: `/invoices/${s(d.invoiceId)}`,
  }),
  "payments.payment_due": (d) => ({
    mobile: `/invoices/${s(d.invoiceId)}`,
    console: `/invoices/${s(d.invoiceId)}`,
  }),
  "payments.payment_failed": (d) => ({
    mobile: `/invoices/${s(d.invoiceId)}`,
    console: `/invoices/${s(d.invoiceId)}`,
  }),
  "payments.payment_received": (d) => ({
    mobile: `/invoices/${s(d.invoiceId)}`,
    console: `/invoices/${s(d.invoiceId)}`,
  }),
  "payments.refund_issued": (d) => ({
    mobile: `/invoices/${s(d.invoiceId)}`,
    console: `/invoices/${s(d.invoiceId)}`,
  }),
  "payments.refund_requested": () => ({ mobile: "/orders", console: "/refunds" }),
  "payments.refund_decided": () => ({ mobile: "/wallet", console: "/refunds" }),
  "payments.refund_failed": (d) => ({
    mobile: d.orderId ? `/orders/${s(d.orderId)}` : "/wallet",
    console: "/refunds",
  }),
  "payments.wallet_credit_added": () => ({ mobile: "/wallet", console: "/wallets" }),
  "payments.session_units_expiring": () => ({ mobile: "/wallet", console: "/wallets" }),
  "payments.session_units_low": () => ({ mobile: "/packs", console: "/finance/entitlements" }),
  "payments.session_allowance_renewed": () => ({
    mobile: "/wallet",
    console: "/finance/entitlements",
  }),
  "payments.extra_session_approval": (d) => ({
    mobile: `/extras/${s(d.extraId)}`,
    console: "/finance/exceptions",
  }),
  "payments.extra_session_charged": (d) => ({
    mobile: d.invoiceId ? `/invoices/${s(d.invoiceId)}` : "/wallet",
    console: "/finance/exceptions",
  }),
  "payments.order_updated": (d) => ({
    mobile: `/orders/${s(d.orderId)}`,
    console: `/orders/${s(d.orderId)}`,
  }),
  "payments.return_updated": (d) => ({ mobile: `/orders/${s(d.orderId)}`, console: "/returns" }),
  "payments.case_updated": (d) => ({
    mobile: `/cases/${s(d.caseId)}`,
    console: `/cases/${s(d.caseId)}`,
  }),
  "payments.dispute_opened": () => ({ mobile: "/notifications", console: "/disputes" }),
  "payments.membership_suspended": (d) => ({
    mobile: d.invoiceId ? `/invoices/${s(d.invoiceId)}` : "/notifications",
    console: "/finance/memberships",
  }),
  "staff.message_reported": (d) => ({
    mobile: "/notifications",
    console: d.threadId ? `/messages?thread=${s(d.threadId)}` : "/messages",
  }),
  "staff.card_suggestion_proposed": () => ({
    mobile: "/notifications",
    console: "/development/performance",
  }),
  "staff.showcase_render_ready": (d) => ({
    mobile: "/notifications",
    console: d.pieceId ? `/marketing/showcase/${s(d.pieceId)}/output` : "/marketing/showcase",
  }),
  "staff.showcase_render_failed": () => ({
    mobile: "/notifications",
    console: "/marketing/showcase/renders",
  }),
  "staff.showcase_taken_down": (d) => ({
    mobile: "/notifications",
    console: d.pieceId ? `/marketing/showcase/${s(d.pieceId)}/output` : "/marketing/showcase",
  }),
  "staff.video_analysis_ready": (d) => ({
    mobile: `/match/${s(d.fixtureId)}/video-results`,
    console: `/competition/video/${s(d.fixtureId)}`,
  }),
  "staff.video_analysis_failed": (d) => ({
    mobile: `/match/${s(d.fixtureId)}/video-results`,
    console: `/competition/video/${s(d.fixtureId)}`,
  }),
  "announcements.announcement": () => ({ mobile: "/announcements", console: "/announcements" }),
  "messages.message": (d) => ({
    mobile: `/messages/${s(d.threadId)}`,
    console: `/messages?thread=${s(d.threadId)}`,
  }),
  "messages.mention": (d) => ({
    mobile: `/messages/${s(d.threadId)}`,
    console: `/communication/messages?thread=${s(d.threadId)}`,
  }),
  "documents.document_expiring": () => ({
    mobile: "/documents",
    console: "/people/documents?tab=expiring",
  }),
  "documents.clearance_expiring": (d) => ({
    mobile: `/medical/${s(d.athleteId)}`,
    console: "/health",
  }),
  "documents.document_rejected": () => ({ mobile: "/documents", console: "/people/documents" }),
  "documents.signature_requested": (d) => ({
    mobile: `/documents/sign/${s(d.requestId)}`,
    console: "/people/documents?tab=signatures",
  }),
  "safeguarding.pickup_notice": (d) => ({
    mobile: `/players/${s(d.athleteId)}`,
    console: `/safety`,
  }),
  "safeguarding.late_pickup": () => ({ mobile: "/notifications", console: "/front-desk" }),
  "safeguarding.incident_reported": () => ({ mobile: "/notifications", console: "/safety" }),
  "safeguarding.concern_update": () => ({ mobile: "/notifications", console: "/safety" }),
  "safeguarding.welfare_check": (d) => ({
    mobile: `/players/${s(d.athleteId)}`,
    console: "/safety",
  }),
  "account.new_sign_in": () => ({ mobile: "/settings", console: "/settings/security" }),
  "account.password_changed": () => ({ mobile: "/settings", console: "/settings/security" }),
  "account.access_changed": () => ({ mobile: "/settings", console: "/settings/users" }),
  // ACA-2768: the notice opens the email's own "This wasn't me" page (cancel / close the recovery).
  "account.member_recovery_requested": (d) => memberRecoveryNoticeLink(d.link),
  "account.member_recovery_completed": (d) => memberRecoveryNoticeLink(d.link),
  "account.trial_reminder": () => ({ mobile: "/settings", console: "/settings/plan" }),
  "account.subscription_unpaid": () => ({ mobile: "/settings", console: "/settings/plan" }),
  "account.ai_credits_low": () => ({ mobile: "/settings", console: "/settings/ai" }),
  "account.ai_approval_waiting": (d) => ({
    mobile: `/ai/approvals?id=${s(d.approvalId)}`,
    console: `/ai/approvals?id=${s(d.approvalId)}`,
  }),
  "account.ai_credits_used_up": () => ({ mobile: "/settings", console: "/settings/ai" }),
  "account.ai_video_low": () => ({ mobile: "/settings", console: "/settings/ai" }),
  "account.ai_video_used_up": () => ({ mobile: "/settings", console: "/settings/ai" }),
  // Where the safeguarding lead is named (Settings → Safeguarding opens the pickup and DSL page).
  "account.no_safeguarding_lead": () => ({ mobile: "/settings", console: "/health/pickup" }),
  // ACA-2881: the person asked answers on their own page; owners and admins see the item.
  "account.safeguarding_lead_nomination": (d) => ({
    mobile: "/notifications",
    console:
      d.forNominee === true ? "/me/safeguarding-lead" : "/settings/requirements#safeguarding_lead",
  }),
  // Support access (spec 046): granted / entered / revoked / expired — the grants list.
  "account.support_access": () => ({ mobile: "/help", console: "/help/support-access" }),
  "account.support_ticket_replied": (d) => ({
    mobile: "/help",
    console: `/help?ticket=${s(d.ticketId)}`,
  }),
  "account.provider_paused": () => ({ mobile: "/settings", console: "/marketing/settings" }),
  // A background job finished: open what it made (its console path), else the inbox.
  "account.job_finished": (d) => ({ mobile: "/notifications", console: jobLink(d.link) }),
  "account.job_failed": (d) => ({ mobile: "/notifications", console: jobLink(d.link) }),
  "account.file_quarantined": () => ({ mobile: "/notifications", console: "/settings/audit" }),
  "account.requirement_requested": () => ({
    mobile: "/notifications",
    console: "/settings/requirements",
  }),
  // ACA-2901 f4: the notice opens its own "This wasn't me" page; anything else, Sign-in & security.
  // ACA-2952: the link carries its token in the fragment (`#token=`, identity's wasntMePath); the
  // query form (`?token=`) is kept only for notices stored before that change (legacy).
  "account.email_unlock": (d) => ({
    mobile: "/settings",
    console: typeof d.link === "string" && WASNT_ME_LINK.test(d.link) ? d.link : "/me/security",
  }),
  // Marketing (048): the preference link every promotional push / in-app message carries (6.2).
  "marketing.promotion": () => ({
    mobile: "/notifications/preferences",
    console: "/notifications/preferences",
  }),
  // Staff push (spec 054 B5): ids only. The mobile link is the record under the app's staff mode
  // (a tap switches the app to the staff persona and the academy the push came from first,
  // apps/academorix/mobile/src/functions/deep-link.function.ts); the console link is a route the console has today.
  "staff.approval_requested": (d) => ({
    mobile: `/staff/approval/${s(d.approvalId)}`,
    console: `/front-desk/approvals?id=${s(d.approvalId)}`,
  }),
  "staff.expense_submitted": (d) => ({
    mobile: `/staff/expense/${s(d.expenseId)}`,
    console: "/finance/expenses",
  }),
  "staff.registration_submitted": (d) => ({
    mobile: `/staff/registration/${s(d.registrationId)}`,
    console: "/enrollment/registrations",
  }),
  "staff.clearance_due": (d) => ({
    mobile: `/staff/clearance/${s(d.athleteId)}`,
    console: `/health/medical?athlete=${s(d.athleteId)}`,
  }),
  "staff.incident_reported_staff": (d) => ({
    mobile: `/staff/incident/${s(d.incidentId)}`,
    console: "/health/incidents",
  }),
  // Sites revamp: the staff member's own Website profile answers the ask. The app's root route
  // (not under /staff), so a coach who holds no staff persona opens it too; the console's own
  // profile page holds the same switch.
  "staff.website_profile_asked": () => ({
    mobile: "/website-profile",
    console: "/settings/profile",
  }),
  // The editor's quotes section shows each quote's permission; the inbox is enough on a phone.
  "staff.website_quote_answered": () => ({ mobile: "/notifications", console: "/website" }),
  // Staff official photos (ACA-1470): reviewers open the Photos queue in the console; the person
  // whose photo was decided opens their own official-photo screen (a root route, any persona).
  "staff.staff_photo_waiting": () => ({
    mobile: "/notifications",
    console: "/settings/users?tab=photos",
  }),
  "staff.staff_photo_approved": () => ({ mobile: "/official-photo", console: "/settings/profile" }),
  "staff.staff_photo_rejected": () => ({ mobile: "/official-photo", console: "/settings/profile" }),
  // ACA-2768: an owner reads the notice and, if it looks wrong, finds the member under Users.
  "staff.member_recovery_requested": () => ({
    mobile: "/notifications",
    console: "/settings/users",
  }),
  // The guardian answers the ask in the app (yes with a name choice, or no).
  "documents.quote_permission_asked": (d) => ({
    mobile: `/website-quote/${s(d.askId)}`,
    console: "/notifications",
  }),
};

/** The persona whose screens a notification's mobile link opens; null = any persona. */
export function notificationPersona(category: NotificationCategory, kind?: string): "staff" | null {
  // A video analysis notice goes to the coach who started it, who may hold no staff persona: the
  // route is a top-level screen, so the tap stays in the persona the person is in.
  if (kind !== undefined && PERSONA_FREE_STAFF_KINDS.includes(kind)) return null;
  return category === "staff" ? "staff" : null;
}

const PERSONA_FREE_STAFF_KINDS: readonly string[] = [
  "video_analysis_ready",
  "video_analysis_failed",
  // The person's own photo screen is a root route: any persona opens it.
  "staff_photo_approved",
  "staff_photo_rejected",
];

export function deepLinkFor(n: {
  category: NotificationCategory;
  kind: string;
  data: Record<string, unknown>;
}): DeepLink | null {
  const build = DEEP_LINKS[`${n.category}.${n.kind}`];
  return build ? build(n.data) : null;
}

/** Inline actions that are safe from the inbox: an RSVP answer, or opening the pay sheet. */
export function inlineActionsFor(n: {
  category: NotificationCategory;
  kind: string;
  data: Record<string, unknown>;
}): InlineAction[] {
  // A coach's copy of a moved session has no RSVP: it is the family's to answer.
  if (n.data.audience === "coach") return [];
  if (n.category === "rsvp" || (n.category === "schedule" && n.kind === "session_changed")) {
    return [
      { kind: "rsvp_going", label: "Going", navigates: false },
      { kind: "rsvp_not_going", label: "Can't go", navigates: false },
    ];
  }
  if (
    n.category === "payments" &&
    (n.kind === "payment_due" || n.kind === "payment_failed" || n.kind === "invoice_issued")
  ) {
    return [{ kind: "pay", label: "Pay", navigates: true }];
  }
  if (n.category === "safeguarding" && n.kind === "pickup_notice") {
    return [{ kind: "acknowledge", label: "Acknowledge", navigates: false }];
  }
  return [];
}

// ───────────────────────────── "needs you" (console Activity, R1-08) ─────────────────────────────

/**
 * Does a notice of this kind wait on the person? `true`: it asks them to act (an answer, a
 * decision, a document, a fix). `{ deadline }`: the same, and `data[deadline]` (an ISO time or a
 * `YYYY-MM-DD` day) is the time limit. `false`: news only (the console's Updates tab, never
 * counted). Reviewed table: a new kind in `NotificationPayloads` fails the typecheck until it
 * chooses. Nothing here is acted on from the list by a swipe or a key: acting opens the item.
 */
export type NeedsYouRule = boolean | { deadline: string };

export const NEEDS_YOU: {
  [C in NotificationCategory]: Record<keyof NotificationPayloads[C] & string, NeedsYouRule>;
} = {
  schedule: {
    session_created: false,
    session_changed: true, // the family answers Going / Can't go
    session_cancelled: false,
    fixture_result: false,
    coach_session_reminder: false,
    session_waitlist_offer: { deadline: "offerExpiresAt" },
    booking_changed: false,
    fixture_moved: false,
    private_session_update: false,
    booking_confirmed: false,
    booking_cancelled: false,
    ai_brief_ready: true, // an Assistant draft waits for review
    ai_weekly_ready: true,
    ai_term_drafts_ready: true,
    match_goal: false,
    match_goal_own_child: false,
    match_full_time: false,
  },
  rsvp: { rsvp_reminder: { deadline: "respondBy" }, rsvp_summary: false },
  attendance: {
    marked_absent: false,
    marked_late: false,
    checked_in: false,
    register_rejected: true,
    absence_streak: false,
    session_update: false,
  },
  progress: {
    match_injury_flag: false,
    match_report_ready: false,
    story_posted: false,
    assessment_published: false,
    goal_updated: false,
    note_shared: false,
    highlight_reel_ready: false,
    report_ready: false,
    award_issued: false,
    wearable_reconnect: true,
    return_to_play_update: false,
    injury_status: false,
  },
  payments: {
    invoice_issued: { deadline: "dueOn" },
    payment_due: { deadline: "dueOn" },
    payment_failed: true,
    payment_received: false,
    refund_issued: false,
    refund_requested: true, // the academy decides
    refund_decided: false,
    refund_failed: true,
    wallet_credit_added: false,
    session_units_expiring: false,
    session_units_low: false,
    session_allowance_renewed: false,
    extra_session_approval: true,
    extra_session_charged: false,
    order_updated: false,
    return_updated: false,
    case_updated: false,
    dispute_opened: { deadline: "dueBy" },
    invoice_voided: false,
    plan_cancelled: false,
    membership_paused: false,
    membership_suspended: true,
  },
  announcements: {
    announcement: false,
    place_offer: { deadline: "expiresAt" },
    registration_decided: false,
    transfer_update: false,
    family_invite: false,
  },
  documents: {
    document_expiring: { deadline: "expiresOn" },
    clearance_expiring: { deadline: "expiresOn" },
    document_rejected: true,
    signature_requested: { deadline: "dueOn" },
    document_update: false,
    quote_permission_asked: true, // the academy asks: say yes, choose the name, or say no
  },
  messages: { message: false, mention: false },
  community: {
    post_published: false,
    story_published: false,
    live_started: false,
    comment_on_post: false,
    reply_to_comment: false,
    post_held: true,
    post_approved: false,
    post_removed: false,
    consent_withdrawn: true,
    moderation_needed: true,
    safety_review: true,
    readiness_missing: true,
    external_consent_withdrawn: true,
    external_take_down: true,
  },
  staff: {
    approval_requested: true,
    expense_submitted: true,
    registration_submitted: true,
    clearance_due: true,
    incident_reported_staff: true,
    approval_decided: false,
    expense_decided: false,
    expense_paid: false,
    card_suggestion_proposed: true,
    showcase_render_ready: false,
    showcase_render_failed: true, // Try again
    showcase_taken_down: true, // owners and admins must know a piece came down
    message_reported: true,
    website_profile_asked: true, // the academy asks the member to show their profile
    website_quote_answered: false,
    video_analysis_ready: false,
    video_analysis_failed: true, // Retry or delete the upload
    staff_photo_waiting: true, // Approve or reject
    staff_photo_approved: false,
    staff_photo_rejected: true, // Add another photo
    member_recovery_requested: false, // informational: the member stops it themself
  },
  safeguarding: {
    pickup_notice: true, // Acknowledge
    incident_reported: true,
    concern_update: false,
    welfare_check: true,
    pickup_blocked: true,
    late_pickup: true,
    emergency_alert: true,
    concern_raised: true,
  },
  account: {
    new_sign_in: false,
    password_changed: false,
    access_changed: true, // a credential lapses: renew it
    member_recovery_requested: true, // stop it if it wasn't you
    member_recovery_completed: true, // set up a new second step (or close it if it wasn't you)
    trial_reminder: { deadline: "trialEndsAt" },
    subscription_unpaid: true,
    provider_paused: true,
    file_quarantined: true,
    support_ticket_replied: false,
    trial_ended: true,
    subscription_payment_failed: true,
    operator_action: false,
    closure_update: false,
    role_changed: false,
    invite_accepted: false,
    invite_expiring: { deadline: "expiresAt" },
    organization_member_changed: false,
    ownership_transfer: false,
    organization_break_glass: false,
    organization_domain_lapsed: true, // re-prove the record, or move the people off the domain
    requirement_requested: true, // send the document the academy was asked for
    ai_credits_low: false,
    ai_approval_waiting: { deadline: "expiresAt" }, // approve or decline before it expires
    ai_credits_used_up: false,
    ai_video_low: false,
    ai_video_used_up: false,
    no_safeguarding_lead: true,
    email_unlock: true, // This wasn't me, if it wasn't
    safeguarding_lead_nomination: false, // the person asked answers from their own page
  },
  marketing: { promotion: false },
};

/** The rule for a stored notice; a kind outside the typed table (digest, legacy) is news. */
export function needsYouRule(category: string, kind: string): NeedsYouRule {
  const rules = (NEEDS_YOU as Record<string, Record<string, NeedsYouRule> | undefined>)[category];
  return rules?.[kind] ?? false;
}

/** Whether a stored notice waits on the person. */
export const needsYou = (category: string, kind: string): boolean =>
  needsYouRule(category, kind) !== false;

/** How far `timeZone` is ahead of UTC at the instant `ms`, in minutes (0 for an unknown zone). */
function zoneOffsetMinutes(ms: number, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(ms));
    const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const asUtc = Date.UTC(
      n("year"),
      n("month") - 1,
      n("day"),
      n("hour"),
      n("minute"),
      n("second"),
    );
    return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60_000);
  } catch {
    return 0;
  }
}

/** The last millisecond of `day` (YYYY-MM-DD) in `timeZone`, as epoch ms. */
export function endOfDayIn(day: string, timeZone: string): number {
  const utcEnd = Date.parse(`${day}T23:59:59.999Z`);
  // The zone's offset at that wall time; a second pass settles a day that changes offset (DST).
  const first = utcEnd - zoneOffsetMinutes(utcEnd, timeZone) * 60_000;
  return utcEnd - zoneOffsetMinutes(first, timeZone) * 60_000;
}

/**
 * The notice's time limit as an ISO time, or null. A bare day means the end of that day in the
 * ACADEMY's time zone (`timeZone`; UTC when none is known), not in UTC: a deadline "on the 21st"
 * in Dubai ends at 23:59 Dubai time.
 */
export function needsYouDeadline(
  category: string,
  kind: string,
  data: Record<string, unknown>,
  timeZone = "UTC",
): string | null {
  const rule = needsYouRule(category, kind);
  if (typeof rule !== "object") return null;
  const v = data[rule.deadline];
  if (typeof v !== "string" || v === "") return null;
  const t = /^\d{4}-\d{2}-\d{2}$/.test(v) ? endOfDayIn(v, timeZone) : Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** Every `category.kind` that needs the person (for the server's count query). */
export const NEEDS_YOU_KEYS: readonly string[] = Object.entries(NEEDS_YOU).flatMap(([c, kinds]) =>
  Object.entries(kinds as Record<string, NeedsYouRule>)
    .filter(([, rule]) => rule !== false)
    .map(([k]) => `${c}.${k}`),
);

/** Materialise the inbox row for an intent (in-app is the record of truth). */
export function toNotification(intent: NotificationIntent, id: string): Notification {
  const data = intent.data as unknown as Record<
    string,
    string | number | boolean | null | undefined
  >;
  return {
    id,
    recipientUserId: intent.recipientUserId,
    category: intent.category,
    kind: intent.kind,
    title: intent.title,
    body: intent.body,
    athleteId: intent.athleteId ?? null,
    createdAt: intent.createdAt,
    readAt: null,
    archivedAt: null,
    mandatory: isMandatory(intent),
    deepLink: deepLinkFor({ category: intent.category, kind: intent.kind, data }),
    actions: inlineActionsFor({ category: intent.category, kind: intent.kind, data }),
    actedWith: null,
    data,
  };
}

// ───────────────────────────── delivery log & retries ─────────────────────────────

/**
 * `sending`: claimed by a dispatcher, the provider is being called (a crash leaves it there until
 * the reaper hands it to a person). `skipped`: the channel was not set up or the address cannot
 * receive (the server records why).
 */
export const DELIVERY_STATUSES = [
  "queued",
  "sending",
  "sent",
  "delivered",
  "skipped",
  "failed",
  "bounced",
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

const TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  queued: ["sending", "sent", "skipped", "failed", "bounced"],
  sending: ["sent", "skipped", "failed", "bounced"], // the outcome of the claimed send
  sent: ["delivered", "failed", "bounced"],
  delivered: [],
  skipped: [], // terminal: the channel was not set up or cannot receive; the server writes why
  failed: ["queued", "sending"], // a retry re-queues, or a dispatcher claims it directly
  bounced: [], // terminal: the address/device is bad
};

export function canTransition(from: DeliveryStatus, to: DeliveryStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export interface DeliveryAttempt {
  at: Iso;
  status: DeliveryStatus;
  error?: string;
}

export interface DeliveryRecord {
  id: string;
  notificationId: string;
  recipientUserId: string;
  channel: NotificationChannel;
  status: DeliveryStatus;
  attempts: DeliveryAttempt[];
  /** Provider message id once `sent`. */
  providerRef: string | null;
  nextRetryAt: Iso | null;
  lastError: string | null;
  createdAt: Iso;
}

export interface RetryPolicy {
  maxAttempts: number;
  /** Delay before attempt n+1, in seconds (last value repeats). */
  backoffSeconds: number[];
  /** ± fraction of jitter applied by the worker; `nextRetryAt` itself is deterministic. */
  jitter: number;
}

export const RETRY_POLICY: RetryPolicy = {
  maxAttempts: 5,
  backoffSeconds: [60, 300, 1800, 7200],
  jitter: 0.2,
};

/** When to retry a failed delivery, or `null` if it's exhausted / not retryable (bounced, delivered). */
export function nextRetryAt(
  record: Pick<DeliveryRecord, "status" | "attempts">,
  now: Date,
  policy = RETRY_POLICY,
): Iso | null {
  if (record.status !== "failed") return null;
  const tries = record.attempts.filter((a) => a.status === "failed").length;
  if (tries >= policy.maxAttempts) return null;
  const delay = policy.backoffSeconds[Math.min(tries - 1, policy.backoffSeconds.length - 1)] ?? 60;
  return new Date(now.getTime() + Math.max(delay, 0) * 1000).toISOString();
}

/** Apply a provider status update; throws on an impossible transition. */
export function recordDelivery(
  record: DeliveryRecord,
  status: DeliveryStatus,
  now: Date,
  opts: { error?: string; providerRef?: string } = {},
): DeliveryRecord {
  if (!canTransition(record.status, status))
    throw new Error(`Delivery ${record.id}: ${record.status} → ${status} is not allowed`);
  const attempt: DeliveryAttempt = {
    at: now.toISOString(),
    status,
    ...(opts.error ? { error: opts.error } : {}),
  };
  const next: DeliveryRecord = {
    ...record,
    status,
    attempts: [...record.attempts, attempt],
    providerRef: opts.providerRef ?? record.providerRef,
    lastError:
      status === "failed" || status === "bounced"
        ? (opts.error ?? "Unknown error")
        : record.lastError,
    nextRetryAt: null,
  };
  return { ...next, nextRetryAt: nextRetryAt(next, now) };
}

// ───────────────────────────── announcements (audience) ─────────────────────────────

export type AnnouncementPersona = "guardian" | "athlete" | "coach" | "staff";

export interface AnnouncementAudience {
  /** Scope ids (org / branch); empty = whole academy. */
  scopeIds: string[];
  /** Team ids; narrows within the scopes. */
  teamIds: string[];
  personas: AnnouncementPersona[];
}

export function describeAudience(
  a: AnnouncementAudience,
  names: Record<string, string> = {},
): string {
  const who = a.personas.length === 0 ? "Everyone" : a.personas.map((p) => `${p}s`).join(", ");
  const where =
    a.teamIds.length > 0
      ? a.teamIds.map((t) => names[t] ?? t).join(", ")
      : a.scopeIds.length > 0
        ? a.scopeIds.map((t) => names[t] ?? t).join(", ")
        : "the whole academy";
  return `${who.charAt(0).toUpperCase()}${who.slice(1)} in ${where}`;
}
