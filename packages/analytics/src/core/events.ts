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

  // --- support access + help (spec 046, Requirement 7) ------------------------------------
  /** A Support Grant changed: catalogued enums / numbers only — never the reason or a name. */
  support_grant: {
    event: p.enum(["created", "entered", "revoked", "expired"]),
    scope: p.enum(["account", "academy"]),
    duration_hours: p.number(),
    special: p.boolean(),
  },
  help_opened: {
    route: p.path(),
    category: p.enum(["panel", "settings", "profile"]),
  },
  help_ticket: {
    route: p.path(),
    category: p.enum(["question", "problem", "billing", "account", "feature_request", "other"]),
  },
});

export type AcademorixEvents = typeof ACADEMORIX_EVENTS;
