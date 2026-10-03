/**
 * Calendar sync service routes — Google/Outlook calendar integration.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

export const CALENDAR_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  calendarSync: {
    service: "calendar-sync",
    endpoint: "GET /calendar-sync",
    impl: (c) => async () => {
      throw new Error("Calendar sync endpoint not yet implemented");
    },
  },

  connectCalendar: {
    service: "calendar-sync",
    endpoint: "POST /calendar-sync/connect",
    impl: (c) => async (input) => {
      throw new Error("Connect calendar endpoint not yet implemented");
    },
  },

  disconnectCalendar: {
    service: "calendar-sync",
    endpoint: "POST /calendar-sync/disconnect",
    impl: (c) => async (input) => {
      throw new Error("Disconnect calendar endpoint not yet implemented");
    },
  },

  setCalendarSyncPrefs: {
    service: "calendar-sync",
    endpoint: "PUT /calendar-sync/preferences",
    impl: (c) => async (input) => {
      throw new Error("Set calendar sync prefs endpoint not yet implemented");
    },
  },

  calendarFeedIcs: {
    service: "calendar-sync",
    endpoint: "GET /calendar/feeds/:feedId/:token.ics",
    impl: (c) => async (input) => {
      throw new Error("Calendar feed ICS endpoint not yet implemented");
    },
  },
};
