import { defineEvents, p } from "./catalog";

/** Marketing channels in canonical order (spec 048: email, push, in_app, sms). */
const MARKETING_CHANNEL_ORDER = ["email", "push", "in_app", "sms"] as const;

/**
 * Every non-empty channel set as one enum value ("email,push"), so a campaign's channel list
 * is still a closed enum (the catalog has no list type).
 */
export const MARKETING_CHANNEL_SETS = [
  "email",
  "push",
  "in_app",
  "sms",
  "email,push",
  "email,in_app",
  "email,sms",
  "push,in_app",
  "push,sms",
  "in_app,sms",
  "email,push,in_app",
  "email,push,sms",
  "email,in_app,sms",
  "push,in_app,sms",
  "email,push,in_app,sms",
] as const;

/** The hint kinds of `@academorix/domain` `AI_HINT_KINDS` (kept in step by its test). */
export const AI_HINT_EVENT_KINDS = [
  "coach.session-notes",
  "coach.player-summary",
  "coach.assessment-wording",
  "coach.brief",
  "family.billing",
  "family.week",
  "family.todo",
] as const;

export type MarketingChannelSet = (typeof MARKETING_CHANNEL_SETS)[number];

/**
 * The steps of a Media day portrait the surfaces report (MD-14). Each is the verb of the matching
 * `portrait.<step>` audit action of `@academorix/audit`, so the log and the counts read alike.
 */
export const MEDIA_DAY_PORTRAIT_STEPS = [
  "requested",
  "succeeded",
  "failed",
  "cancelled",
  "checks_passed",
  "refused",
  "coach_approved",
  "coach_returned",
  "approved",
  "declined",
  "withdrawn",
] as const;

/** A channel list as its catalog enum value (canonical order, unknown channels dropped). */
export function marketingChannelSet(channels: readonly string[]): MarketingChannelSet | null {
  const v = MARKETING_CHANNEL_ORDER.filter((c) => channels.includes(c)).join(",");
  return (MARKETING_CHANNEL_SETS as readonly string[]).includes(v)
    ? (v as MarketingChannelSet)
    : null;
}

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
  consent_updated: {
    analytics: p.boolean(),
    replay: p.boolean(),
    advertising: p.boolean().optional(),
  },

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
  // spec 057 §3.4: the variant id is a coded icon name, never a person.
  app_icon_changed: { variant: p.label(), source: p.enum(["member", "academy_offer"]) },
  // Academy community (spec 055): enums and counts only — never a caption, a name or an id of a
  // person, a post or an athlete.
  community_post_created: {
    kind: p.enum(["post", "story", "share"]),
    audience: p.enum(["academy", "branch", "team"]),
    media: p.enum(["none", "photo", "video"]),
    held: p.boolean(),
  },
  community_story_viewed: { audience: p.enum(["academy", "branch", "team"]) },
  community_live_joined: { state: p.enum(["live", "replay"]) },
  community_reported: {
    target: p.enum(["post", "story", "comment", "live"]),
    reason: p.enum([
      "inappropriate",
      "child_safety",
      "no_photo_consent",
      "bullying",
      "spam",
      "other",
    ]),
  },
  // Showcase (spec 059 requirement 9.3): kinds, destinations, counts and reason codes only —
  // never a person, an athlete, a piece's words or a picture.
  showcase_piece_created: { kind: p.enum(["clip", "collage", "photo_set"]) },
  showcase_render_queued: { renders: p.number(), pictures: p.number(), people: p.number() },
  showcase_output_published: {
    destination: p.enum(["community", "website"]),
    files: p.number(),
    people: p.number(),
  },
  /** A take-down as the academy meets it on the output page (the server takes it down). */
  showcase_output_taken_down: {
    reason: p.enum(["source_taken_down", "consent_withdrawn", "athlete_archived", "post_removed"]),
  },

  // --- acquisition funnel (row 20.16): one event, the step is an enum; never who --------
  // Paid / renewed / cancelled are server-side conversions (billing), not client events.
  funnel_step: {
    step: p.enum([
      "sign_up_started",
      "sign_up",
      "email_verified",
      "academy_created",
      "checkout_started",
    ]),
    surface: p.enum(["landing", "console", "mobile"]),
  },
  // --- onboarding (spec 045 Req 9, 11.10): ids, enums and buckets only ---------------------
  onboarding_step: {
    journey: p.enum(["personal", "academy", "arrival"]),
    step_id: p.label(),
    outcome: p.enum(["shown", "completed", "skipped"]),
    surface: p.enum(["console", "mobile"]),
    persona: p.enum(["coach", "family", "athlete", "staff"]),
  },
  onboarding_completed: {
    journey: p.enum(["personal", "academy", "arrival"]),
    steps_skipped: p.number(),
    duration_bucket: p.enum(["under_2m", "2_5m", "5_15m", "over_15m", "unknown"]),
  },
  onboarding_sample: {
    action: p.enum(["load", "remove"]),
    size: p.enum(["none", "minimal", "full"]),
  },

  // --- walkthrough stories + push primer (spec 053): coded ids and enums only --------------
  story_shown: {
    story_id: p.label(),
    surface: p.enum(["console", "mobile"]),
    trigger: p.enum(["first_visit", "info_button", "settings"]),
    version: p.number(),
    slide_count: p.number(),
  },
  story_slide_viewed: {
    story_id: p.label(),
    surface: p.enum(["console", "mobile"]),
    slide_index: p.number(),
    advance: p.enum(["auto", "tap", "swipe", "key", "button", "a11y"]),
  },
  story_completed: {
    story_id: p.label(),
    surface: p.enum(["console", "mobile"]),
    trigger: p.enum(["first_visit", "info_button", "settings"]),
    version: p.number(),
    seconds: p.number(),
  },
  story_skipped: {
    story_id: p.label(),
    surface: p.enum(["console", "mobile"]),
    trigger: p.enum(["first_visit", "info_button", "settings"]),
    slide_index: p.number(),
    method: p.enum(["skip", "close", "escape", "backdrop", "swipe_down"]),
  },
  story_cta_tapped: {
    story_id: p.label(),
    surface: p.enum(["console", "mobile"]),
    cta_id: p.label(),
    cta_kind: p.enum(["route", "action"]),
  },
  tours_reset: {
    surface: p.enum(["console", "mobile"]),
    scope: p.enum(["all", "one"]),
  },
  // --- first-open welcome (ACA-2835): the brand opening, once per member ---------------------
  /** It played to its end (or its three-second cap). `ms`: how long it was on screen. */
  welcome_seen: {
    surface: p.enum(["console", "mobile", "desktop"]),
    reduced_motion: p.boolean(),
    ms: p.number(),
  },
  /** Skipped: Skip, a key, a click, or a link that went straight to its page (`ms` 0). */
  welcome_skipped: {
    surface: p.enum(["console", "mobile", "desktop"]),
    method: p.enum(["skip", "key", "pointer", "link"]),
    ms: p.number(),
  },
  tours_autoplay_changed: {
    surface: p.enum(["console", "mobile"]),
    enabled: p.boolean(),
  },
  push_primer_shown: {
    trigger: p.enum(["onboarding", "inbox", "story", "settings"]),
    permission: p.enum(["undetermined", "denied"]),
  },
  push_primer_answered: {
    trigger: p.enum(["onboarding", "inbox", "story", "settings"]),
    choice: p.enum(["turn_on", "not_now", "open_settings"]),
    result: p.enum(["granted", "denied", "undetermined", "unavailable"]),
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

  // --- mobile staff mode (spec 054 Req 11.1): enums and counts only, never who or which child --
  staff_task_completed: {
    task: p.enum([
      "check_in",
      "pickup_verified",
      "pickup_blocked",
      "payment_recorded",
      "athlete_registered",
      "approval_decided",
      "expense_decided",
      "clearance_recorded",
      "incident_reported",
    ]),
    profile: p.enum(["manager", "desk", "back_office"]),
    offline: p.boolean(),
    duration_ms: p.number(),
  },
  staff_console_handoff: {
    target_kind: p.enum([
      "athlete",
      "family",
      "invoice",
      "order",
      "refund",
      "expense",
      "incident",
      "medical",
      "registration",
      "approval",
      "transfer",
      "event",
    ]),
    /** The phone screen it left from; ids become `:id`. */
    from: p.path(),
  },
  desk_queue_replayed: { sent: p.number(), conflicts: p.number() },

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
    method: p.enum(["password", "passkey", "magic_link", "social", "totp", "backup_code", "none"]),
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
    category: p.enum(["panel", "settings", "profile", "story"]),
  },
  help_ticket: {
    route: p.path(),
    category: p.enum(["question", "problem", "billing", "account", "feature_request", "other"]),
  },
  // --- marketing (spec 048, 10.2 / 10.3): enums and booleans only, never a count or a person
  /** A campaign changed state from the console (created → draft, scheduled, approved, cancelled). */
  marketing_campaign: {
    state: p.enum(["draft", "scheduled", "awaiting_approval", "sending", "sent", "cancelled"]),
    /** The channel set, in canonical order (`marketingChannelSet`). */
    channels: p.enum(MARKETING_CHANNEL_SETS),
    /** The recipient count as a bucket — never the count itself. */
    audience_bucket: p.enum(["1", "2_50", "51_200", "201_1000", "1000_plus"]),
    approval_required: p.boolean(),
  },
  /** A guardian changed their own marketing consent in the app. */
  marketing_consent_changed: {
    channel: p.enum(["email", "push", "in_app", "sms"]),
    value: p.enum(["opt_in", "opt_out"]),
  },
  // --- collaboration (spec 047 criterion 6.3: enums only, no ids, no names) ----------------
  presence_room_joined: presenceProps(),
  presence_softlock_shown: presenceProps(),
  presence_conflict: presenceProps(),
  // --- Academorix AI: hints and the Sidekick settings (plan ai-full-scope §4, §5) ----------
  // Coded values only: the hint kind and where it showed, never the record, a name or text.
  ai_hint_shown: aiHintProps(),
  ai_hint_used: aiHintProps(),
  ai_hint_dismissed: aiHintProps(),
  ai_settings_changed: {
    setting: p.enum([
      "tone",
      "length",
      "language",
      "dictation",
      "suggest_hints",
      "hints_reset",
      "brief",
    ]),
    value: p
      .enum(["friendly", "formal", "short", "detailed", "auto", "en", "ar", "ru", "on", "off"])
      .optional(),
    surface: p.enum(["console", "mobile"]),
  },
  // --- Media day (MD-14): AI studio portraits. Coded values only — never a child, a photo, a
  // portrait id, a check's score or a reason. Sent only while the academy has the module on.
  /** A portrait moved a step (the audit log keeps who and which one; analytics keeps the count). */
  media_day_portrait: {
    step: p.enum(MEDIA_DAY_PORTRAIT_STEPS),
    surface: p.enum(["console", "mobile"]),
  },
  /** A Media day page opened: the staff roster, the coach's review queue or the family page. */
  media_day_opened: {
    place: p.enum(["roster", "review", "family"]),
    surface: p.enum(["console", "mobile"]),
  },
  /** Someone opened the "AI-made" mark to read how the portrait was made (provenance). */
  media_day_mark_opened: { surface: p.enum(["console", "mobile"]) },
});

function aiHintProps() {
  return {
    hint_kind: p.enum(AI_HINT_EVENT_KINDS),
    surface: p.enum(["console", "mobile"]),
    place: p.enum(["inbox", "todo", "home"]),
  };
}

function presenceProps() {
  return {
    record_type: p.enum([
      "board",
      "plan",
      "lineup",
      "athlete",
      "household",
      "session",
      "register",
      "invoice",
    ]),
    participants_bucket: p.enum(["1", "2", "3-5", "6-10", "11+"]),
    outcome: p.enum([
      "live",
      "partial",
      "unavailable",
      "shown",
      "reloaded",
      "overwritten",
      "cancelled",
    ]),
    surface: p.enum(["console", "mobile"]),
  };
}

export type AcademorixEvents = typeof ACADEMORIX_EVENTS;
