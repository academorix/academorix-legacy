import type { ImageSourcePropType } from "react-native";

/**
 * Brand tab-bar glyphs as template PNGs (the tab tint colours them). Generated from the
 * pictogram grammar by `scripts/tab-icons.mjs`: outline by default, the same silhouette
 * filled when selected. NativeTabs takes raster images only, hence PNG rather than SVG.
 */
export const TAB_ICON = {
  home: {
    default: require("@/assets/tabs/home.png"),
    selected: require("@/assets/tabs/home-active.png"),
  },
  schedule: {
    default: require("@/assets/tabs/schedule.png"),
    selected: require("@/assets/tabs/schedule-active.png"),
  },
  progress: {
    default: require("@/assets/tabs/progress.png"),
    selected: require("@/assets/tabs/progress-active.png"),
  },
  payments: {
    default: require("@/assets/tabs/payments.png"),
    selected: require("@/assets/tabs/payments-active.png"),
  },
  person: {
    default: require("@/assets/tabs/person.png"),
    selected: require("@/assets/tabs/person-active.png"),
  },
  notes: {
    default: require("@/assets/tabs/notes.png"),
    selected: require("@/assets/tabs/notes-active.png"),
  },
  roster: {
    default: require("@/assets/tabs/roster.png"),
    selected: require("@/assets/tabs/roster-active.png"),
  },
  plans: {
    default: require("@/assets/tabs/plans.png"),
    selected: require("@/assets/tabs/plans-active.png"),
  },
} satisfies Record<string, { default: ImageSourcePropType; selected: ImageSourcePropType }>;
