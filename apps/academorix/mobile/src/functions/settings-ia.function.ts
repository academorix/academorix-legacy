import type { Persona } from "@academorix/domain";

import type { AcademorixMessageKey } from "../types/message.type";

/*
 * Mobile Settings IA (spec 057 §5.2, V.22): the same eight sections for every persona, in this
 * order. A section shows only when the persona has at least one row in it. Each spec 049 group
 * with user-scope keys is placed in one section here; `personas` hides a group from the personas
 * it doesn't concern (presentation only: the server still decides `editable`).
 */

export const SETTINGS_SECTIONS = [
  "account",
  "appearance",
  "language",
  "notifications",
  "persona",
  "privacy",
  "connected",
  "help",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

type Placement = { section: SettingsSection; personas?: readonly Persona[] };

const PAYERS = ["family", "athlete"] as const;

export const SETTINGS_GROUP_SECTION: Record<string, Placement> = {
  // appearance (theme, tours and icon have their own editors; the rest are console-only)
  theme: { section: "appearance" },
  icon: { section: "appearance" },
  tours: { section: "appearance" },
  layout: { section: "appearance" },
  dashboards: { section: "appearance" },
  tables: { section: "appearance" },
  notices: { section: "appearance" },
  // "Keep messages on screen longer" (accessibility.keepMessagesLonger): a switch row, ui.md 5g.8
  accessibility: { section: "appearance" },
  dismissed: { section: "appearance" },
  // the Website editor's remembered panels (website.editor.panels): console-only, like layout
  editorLayout: { section: "appearance" },
  // language and region
  language: { section: "language" },
  formats: { section: "language" },
  // persona section
  autopay: { section: "persona", personas: PAYERS },
  receipts: { section: "persona", personas: PAYERS },
  desk: { section: "persona", personas: ["staff"] },
  coaching: { section: "persona", personas: ["coach"] },
  attendance: { section: "persona", personas: ["coach"] },
  // a coach's free / busy overlay on the agenda (row 2.8); console-only for now
  calendar: { section: "persona", personas: ["coach"] },
  // "Live match alerts" (notifications.match.liveAlerts): its switch is on the live match screen
  match: { section: "notifications" },
  // "Show me on the academy website" (marketing.website.showMe): its editor is Me › Website
  // profile (board CoachConsent), with the surname and bio, so Settings shows no second switch
  website: { section: "account", personas: ["coach", "staff"] },
  // A staff member's acknowledgement of the staff photo notice (staff.photo.noticeAcknowledged,
  // ACA-683): its editor is the notice itself (console Users and access; the phone's Official photo),
  // never a Settings row, so it sits with the website answer in the account section
  staffPhotos: { section: "account", personas: ["coach", "staff"] },
  // privacy and data
  analytics: { section: "privacy" },
  profile: { section: "privacy", personas: ["athlete"] },
  // a staff member's own yes to their photo on the academy's public website (FA-12g)
  websitePhoto: { section: "privacy", personas: ["coach", "staff"] },
  // Sidekick reply preferences, dictation and hints: their editor is the Sidekick settings sheet
  // (src/app/ai/settings.tsx, from the assistant's gear)
  preferences: { section: "help" },
};

/** Which of `groupIds` (spec 049 groups) `section` renders for `persona`, in the order above. */
export function groupsInSection(
  groupIds: readonly string[],
  section: SettingsSection,
  persona: Persona | null,
): string[] {
  return Object.entries(SETTINGS_GROUP_SECTION)
    .filter(
      ([id, p]) =>
        groupIds.includes(id) &&
        p.section === section &&
        (!p.personas || (persona !== null && p.personas.includes(persona))),
    )
    .map(([id]) => id);
}

/** The persona section's title: Family / My training / Coaching / Front desk. */
export const PERSONA_SECTION_TITLE: Record<Persona, AcademorixMessageKey> = {
  family: "mobile.settings.section.family",
  athlete: "mobile.settings.section.athlete",
  coach: "mobile.settings.section.coach",
  staff: "mobile.settings.section.staff",
};
