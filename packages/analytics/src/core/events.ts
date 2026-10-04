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

  // --- onboarding (spec 045 Req 9, 11.10): ids, enums and buckets only ---------------------
  onboarding_step: {
    journey: p.enum(["personal", "academy"]),
    step_id: p.label(),
    outcome: p.enum(["shown", "completed", "skipped"]),
    surface: p.enum(["console", "mobile"]),
    persona: p.enum(["coach", "family", "athlete", "staff"]),
  },
  onboarding_completed: {
    journey: p.enum(["personal", "academy"]),
    steps_skipped: p.number(),
    duration_bucket: p.enum(["under_2m", "2_5m", "5_15m", "over_15m", "unknown"]),
  },
  onboarding_sample: {
    action: p.enum(["load", "remove"]),
    size: p.enum(["none", "minimal", "full"]),
  },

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
});

export type AcademorixEvents = typeof ACADEMORIX_EVENTS;
