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
export type MarketingChannelSet = (typeof MARKETING_CHANNEL_SETS)[number];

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
});

export type AcademorixEvents = typeof ACADEMORIX_EVENTS;
