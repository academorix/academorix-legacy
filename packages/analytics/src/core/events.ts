import { defineEvents, p } from "./catalog";

/*
 * The standard Academorix catalog. Apps may add their own with `mergeCatalogs`; a new
 * domain event goes here when more than one surface sends it.
 */
export const ACADEMORIX_EVENTS = defineEvents({
  // --- navigation -----------------------------------------------------------------------
  page_view: { path: p.path(), referrer_path: p.path().optional() },
  screen_view: { screen: p.label(), path: p.path().optional() },

  // --- interaction (<Trackable>) --------------------------------------------------------
  /** `target` is a stable element id ("nav.athletes", "cta.book_demo"), never its text. */
  click: { target: p.label(), area: p.label().optional(), href: p.path().optional() },
  impression: { target: p.label(), area: p.label().optional() },

  // --- forms: field NAMES only, never values --------------------------------------------
  form_step_started: { form_id: p.label(), step_id: p.label(), step_index: p.number() },
  form_step_completed: { form_id: p.label(), step_id: p.label(), step_index: p.number() },
  form_step_error: {
    form_id: p.label(),
    step_id: p.label(),
    step_index: p.number(),
    error_count: p.number(),
    /** Comma-separated field names ("name,city"). */
    fields: p.label(),
  },
  form_submitted: { form_id: p.label() },
  form_submit_failed: { form_id: p.label(), error_code: p.label() },

  // --- consent --------------------------------------------------------------------------
  consent_updated: { analytics: p.boolean(), replay: p.boolean() },

  // --- key domain events ----------------------------------------------------------------
  rsvp_answered: {
    event_id: p.id(),
    response: p.enum(["going", "not_going", "maybe"]),
    /** training / match / … from the event, not free text. */
    event_kind: p.label(),
    persona: p.enum(["coach", "family", "athlete", "staff"]),
  },
  invoice_paid: {
    invoice_id: p.id(),
    currency: p.label(),
    amount_minor: p.number(),
    method: p.enum(["card", "apple_pay", "google_pay", "wallet", "bank_transfer", "cash", "other"]),
  },
  athlete_registered: {
    sport: p.label(),
    source: p.enum(["console", "family", "import"]),
  },

  // --- authentication (spec 044, Requirement 11.3 / 11.4): enums and a boolean only -------
  auth_step: {
    screen: p.enum([
      "email",
      "workspace",
      "method",
      "magic_sent",
      "two_factor",
      "backup_code",
      "session_expired",
      "signed_out",
    ]),
    method: p.enum(["password", "passkey", "magic_link", "totp", "backup_code", "none"]),
    outcome: p.enum(["shown", "success", "failure"]),
    surface: p.enum(["console", "mobile"]),
    has_academy_context: p.boolean(),
  },
  auth_slide_viewed: {
    /** The Slide Registry's stable id ("coach", "trial" …), never its text. */
    slide_id: p.label(),
    context: p.enum(["signin", "signup"]),
  },
});

export type AcademorixEvents = typeof ACADEMORIX_EVENTS;
