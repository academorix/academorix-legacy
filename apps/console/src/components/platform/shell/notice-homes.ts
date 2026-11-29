/*
 * Where each of the nine banners the old shell stacked above the content lives in the new shell
 * (R1-10, ui.md 5e "Where a notice may appear"). One home each, and the unit test reads the
 * sources to prove it: the component is mounted in its home's file and nowhere else in the frame.
 *
 *   app-strip   the one slot above the top bar, for what is true of the whole app; the most severe
 *               true banner holds it (`strip-model.ts`, ui.md "The app strip: one slot")
 *   setup-chip  the one "Setup" chip by the page title, for unfinished set-up
 *   page-info   the "i" card by the page title (tips and news)
 *   whats-new / activity   homes of release news and of what arrives while you are elsewhere
 *               (the Activity panel's Updates tab shows What's new); no banner needs them today
 */
export type NoticeHome = "app-strip" | "setup-chip" | "page-info" | "whats-new" | "activity";

export interface NoticeHomeEntry {
  home: NoticeHome;
  /** The file that mounts it, relative to `components/platform`. */
  file: string;
  /** The JSX tag that file renders for it. */
  mount: string;
}

export const NOTICE_HOMES = {
  // Security and money: the most severe of the slot's banners (`STRIP_ORDER`).
  FactorBanner: { home: "app-strip", file: "shell/strip-host.tsx", mount: "FactorBanner" },
  PlanBanner: { home: "app-strip", file: "shell/strip-host.tsx", mount: "PlanBanner" },
  // The whole app is in a test mode, holds sample data, is in set-up mode, or a support grant is on.
  SandboxBanner: { home: "app-strip", file: "shell/strip-host.tsx", mount: "SandboxBanner" },
  SampleBanner: { home: "app-strip", file: "shell/strip-host.tsx", mount: "SampleBanner" },
  // The set-up strip (R1-45): "Set-up mode · nothing reaches families yet · Go live". The guide is a
  // floating card from the rail foot, not a banner, so it is not in this table.
  SetupBanner: { home: "app-strip", file: "shell/strip-host.tsx", mount: "SetupBanner" },
  AcademyNotice: { home: "app-strip", file: "shell/strip-host.tsx", mount: "AcademyNotice" },
  // A bar about the desktop app; its handoff page must be able to cover the screen.
  OpenInApp: { home: "app-strip", file: "shell/strip-host.tsx", mount: "OpenInApp" },
  // VAT reminders are unfinished set-up for owners and admins.
  VatBanner: { home: "setup-chip", file: "page-info/setup-chip.tsx", mount: "VatReminders" },
  // A tip (get the phone app), so it is the info card's row.
  AppBanner: { home: "page-info", file: "page-info/page-info-card.tsx", mount: "AppBanner" },
} as const satisfies Record<string, NoticeHomeEntry>;

export type BannerName = keyof typeof NOTICE_HOMES;
