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

  // --- remote config (spec 042): platform, version, outcome, cache age — no person or academy
  config_loaded: {
    platform: p.enum(["ios", "android", "web"]),
    app_version: p.label(),
    outcome: p.enum(["network", "cache", "defaults"]),
    cache_age: p.enum(["none", "lt_1h", "lt_1d", "lt_7d", "gte_7d"]),
  },
  config_update_required: {
    platform: p.enum(["ios", "android", "web"]),
    app_version: p.label(),
    outcome: p.enum(["notice", "force"]),
    cache_age: p.enum(["none", "lt_1h", "lt_1d", "lt_7d", "gte_7d"]),
  },
  config_maintenance_shown: {
    platform: p.enum(["ios", "android", "web"]),
    app_version: p.label(),
    outcome: p.enum(["maintenance"]),
    cache_age: p.enum(["none", "lt_1h", "lt_1d", "lt_7d", "gte_7d"]),
  },
  config_offline_fallback: {
    platform: p.enum(["ios", "android", "web"]),
    app_version: p.label(),
    outcome: p.enum(["cache", "defaults"]),
    cache_age: p.enum(["none", "lt_1h", "lt_1d", "lt_7d", "gte_7d"]),
  },
  // --- settings framework (spec 049): the key and where, never the value -----------------
  settings_changed: {
    /** The setting key ("security.password.minLength") — a code identifier, not a value. */
    key: p.label(),
    scope_kind: p.enum(["platform", "tenant", "node", "user"]),
    enforced: p.boolean(),
    reset: p.boolean(),
    surface: p.enum(["console", "mobile"]),
  },
  settings_search_miss: { query_length: p.number() },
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
  // --- theming (spec 043 `branding.saved` / `appearance.changed`; snake_case per the catalog)
  branding_saved: {
    has_logo_dark: p.boolean(),
    radius: p.enum(["none", "sm", "md", "lg", "full"]),
    /** A vetted font id, or `baseline`. */
    font: p.label(),
    mode_locked: p.boolean(),
    findings: p.number(),
  },
  appearance_changed: {
    mode: p.enum(["light", "dark", "system"]),
    /** `academy` or a Colour Preset's Product Name. */
    preset: p.enum([
      "academy",
      "sky",
      "mint",
      "lavender",
      "coral",
      "cobalt",
      "indigo",
      "crimson",
      "tangerine",
      "emerald",
      "ink",
    ]),
    text_size: p.enum(["sm", "md", "lg", "xl"]),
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
