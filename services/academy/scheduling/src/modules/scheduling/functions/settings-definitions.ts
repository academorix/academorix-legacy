import { defineSettings } from "@academorix/settings";

/*
 * Private-session policy (blueprint §13.4, row 2.51) as spec 049 keys: data only (the Settings
 * Service's registry and `pnpm academorix gen settings` import it). Scheduling reads the academy's values
 * when a payer cancels or a coach / desk marks a no-show (private-sessions.ts).
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;
/** The academy calendar is edited by whoever manages the schedule (`PUT /schedule/calendar`). */
const CALENDAR = { tenant: "events.manage" } as const;

/** The zone wall times are expanded in until an academy sets its own. */
export const DEFAULT_CALENDAR_TIME_ZONE = "Asia/Dubai";

function timeZoneError(v: unknown): string | null {
  if (typeof v !== "string" || !v) return "must be a time zone name";
  try {
    void new Intl.DateTimeFormat("en", { timeZone: v });
    return null;
  } catch {
    return "is not a known time zone";
  }
}

function seasonError(v: unknown): string | null {
  if (v === null) return null;
  const x = v as { name?: unknown; startsOn?: unknown; endsOn?: unknown } | undefined;
  if (typeof x !== "object" || x === null) return "must be a season window or empty";
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (typeof x.name !== "string" || typeof x.startsOn !== "string" || typeof x.endsOn !== "string")
    return "needs a name, a start date and an end date";
  if (!iso.test(x.startsOn) || !iso.test(x.endsOn)) return "dates are YYYY-MM-DD";
  return x.startsOn <= x.endsOn ? null : "must end after it starts";
}

export default defineSettings("scheduling", {
  // Spec 058 E.39: how long a waitlist offer holds the freed seat (and the family's units).
  "booking.waitlist.offerMinutes": {
    type: "integer",
    default: 120,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.booking.waitlist.offerMinutes",
      description: "setting.booking.waitlist.offerMinutes.description",
    },
    keywords: ["waitlist", "waiting list", "offer", "full session", "booking"],
    page: "payments",
    group: "booking",
    order: 5,
    ui: { min: 5, max: 2880, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  "privateSessions.cancelHoursBefore": {
    type: "integer",
    default: 24,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.privateSessions.cancelHoursBefore",
      description: "setting.privateSessions.cancelHoursBefore.description",
    },
    keywords: ["private session", "cancel", "cutoff", "late"],
    page: "privateSessions",
    group: "policy",
    order: 1,
    ui: { min: 0, max: 168, unit: "setting.unit.hours" },
    surfaces: ["console"],
  },
  "privateSessions.noShowFee": {
    type: "enum",
    default: "full",
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.privateSessions.noShowFee",
      description: "setting.privateSessions.noShowFee.description",
    },
    keywords: ["private session", "no-show", "fee", "charge"],
    page: "privateSessions",
    group: "policy",
    order: 2,
    ui: {
      options: [
        { id: "full", i18n: "setting.option.noShowFee.full" },
        { id: "none", i18n: "setting.option.noShowFee.none" },
      ],
    },
    surfaces: ["console"],
  },
  // Smart RSVP reminder (spec 057 V.41): how long before a one-off session the one automatic
  // reminder goes to regular attendees who haven't answered (a series uses its own
  // `rsvp.reminderHoursBefore`; smart-reminder.ts). 0 = off.
  "rsvp.smartReminder.hoursBefore": {
    type: "integer",
    default: 24,
    scopes: ["tenant"],
    permission: EDIT,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 48 ? null : "Choose 0 to 48",
    sensitivity: "public",
    i18n: {
      label: "setting.rsvp.smartReminder.hoursBefore",
      description: "setting.rsvp.smartReminder.hoursBefore.description",
    },
    keywords: ["rsvp", "reminder", "attendance", "families", "no answer"],
    page: "general",
    group: "rsvp",
    order: 1,
    ui: { min: 0, max: 48, unit: "setting.unit.hours" },
    surfaces: ["console"],
  },
  // Coach defaults (spec 057 V.27): the academy sets the default length (and may lock it); each
  // coach keeps their own reminder and RSVP-summary lead times.
  "coach.session.defaultMinutes": {
    type: "integer",
    default: 90,
    scopes: ["tenant", "user"],
    permission: EDIT,
    perTenantUser: true,
    lockable: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 15 && Number(v) <= 480 ? null : "Choose 15 to 480",
    sensitivity: "public",
    i18n: {
      label: "setting.coach.session.defaultMinutes",
      description: "setting.coach.session.defaultMinutes.description",
    },
    keywords: ["session", "length", "duration", "coach"],
    page: "general",
    group: "coaching",
    order: 1,
    ui: { min: 15, max: 480, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  // Minute leads as enum ids so the app's settings list can offer them as choices.
  "coach.session.reminderMinutes": {
    type: "enum",
    default: "60",
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    sensitivity: "public",
    i18n: {
      label: "setting.coach.session.reminderMinutes",
      description: "setting.coach.session.reminderMinutes.description",
    },
    keywords: ["session", "reminder", "coach"],
    page: "general",
    group: "coaching",
    order: 2,
    ui: {
      options: ["0", "15", "30", "60", "120"].map((id) => ({
        id,
        i18n: `setting.option.coachLead.${id}`,
      })),
    },
    surfaces: ["mobile"],
  },
  // How long before the start the coach gets the RSVP summary (default 2 h).
  "coach.rsvpSummary.at": {
    type: "enum",
    default: "120",
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    sensitivity: "public",
    i18n: {
      label: "setting.coach.rsvpSummary.at",
      description: "setting.coach.rsvpSummary.at.description",
    },
    keywords: ["rsvp", "summary", "coach", "who is coming"],
    page: "general",
    group: "coaching",
    order: 3,
    ui: {
      options: ["60", "120", "240", "1440"].map((id) => ({
        id,
        i18n: `setting.option.coachLead.${id}`,
      })),
    },
    surfaces: ["mobile"],
  },
  // The academy calendar (row 2.8h): the former `calendar_settings` row. The conflict engine's
  // zone, the current season window and its term breaks; edited through `PUT /schedule/calendar`
  // (which keeps the break rules), shown read-only in the settings framework.
  "calendar.timeZone": {
    type: "string",
    default: DEFAULT_CALENDAR_TIME_ZONE,
    scopes: ["tenant"],
    permission: CALENDAR,
    validate: timeZoneError,
    sensitivity: "public",
    i18n: {
      label: "setting.calendar.timeZone",
      description: "setting.calendar.timeZone.description",
    },
    keywords: ["time zone", "timezone", "calendar", "schedule"],
    page: "general",
    group: "calendar",
    order: 20,
    ui: { customPage: "calendar" },
    surfaces: ["console"],
  },
  "calendar.season": {
    type: "json",
    default: null,
    scopes: ["tenant"],
    permission: CALENDAR,
    validate: seasonError,
    sensitivity: "public",
    i18n: {
      label: "setting.calendar.season",
      description: "setting.calendar.season.description",
    },
    keywords: ["season", "term", "calendar", "schedule"],
    page: "general",
    group: "calendar",
    order: 21,
    ui: { customPage: "calendar" },
    surfaces: ["console"],
  },
  "calendar.breaks": {
    type: "json",
    default: [],
    scopes: ["tenant"],
    permission: CALENDAR,
    validate: (v) => (Array.isArray(v) && v.length <= 200 ? null : "must be a list of breaks"),
    sensitivity: "public",
    i18n: {
      label: "setting.calendar.breaks",
      description: "setting.calendar.breaks.description",
    },
    keywords: ["break", "holiday", "term", "calendar", "schedule"],
    page: "general",
    group: "calendar",
    order: 22,
    ui: { customPage: "calendar" },
    surfaces: ["console"],
  },
});
