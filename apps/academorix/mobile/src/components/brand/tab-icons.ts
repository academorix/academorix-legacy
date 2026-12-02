import type { ImageSourcePropType } from "react-native";

/**
 * Brand tab-bar glyphs as template PNGs (the tab tint colours them). Generated from the
 * pictogram grammar by `scripts/tab-icons.mjs`: outline by default, the same silhouette
 * filled when selected. NativeTabs takes raster images only, hence PNG rather than SVG.
 */
export const TAB_ICON = {
  home: {
    default: require("@/src/assets/tabs/home.png"),
    selected: require("@/src/assets/tabs/home-active.png"),
  },
  schedule: {
    default: require("@/src/assets/tabs/schedule.png"),
    selected: require("@/src/assets/tabs/schedule-active.png"),
  },
  progress: {
    default: require("@/src/assets/tabs/progress.png"),
    selected: require("@/src/assets/tabs/progress-active.png"),
  },
  payments: {
    default: require("@/src/assets/tabs/payments.png"),
    selected: require("@/src/assets/tabs/payments-active.png"),
  },
  person: {
    default: require("@/src/assets/tabs/person.png"),
    selected: require("@/src/assets/tabs/person-active.png"),
  },
  notes: {
    default: require("@/src/assets/tabs/notes.png"),
    selected: require("@/src/assets/tabs/notes-active.png"),
  },
  roster: {
    default: require("@/src/assets/tabs/roster.png"),
    selected: require("@/src/assets/tabs/roster-active.png"),
  },
  plans: {
    default: require("@/src/assets/tabs/plans.png"),
    selected: require("@/src/assets/tabs/plans-active.png"),
  },
} satisfies Record<string, { default: ImageSourcePropType; selected: ImageSourcePropType }>;
