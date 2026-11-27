/*
 * The feedback rules that are the same on every surface (docs/standards/ui.md "Feedback"), as plain
 * values with no React and no library: the web `notify` (`@academorix/ui/web`) and the phone's
 * `useToast` (apps/mobile/lib/toast.ts) both read them, so a toast stays as long on a phone as it does
 * in the console.
 *
 * The times are SETTINGS, not constants (owner, 18 Nov): the numbers below are the defaults; Ops can set
 * the platform defaults (`ui.feedback.toastMs.*`) and a member can turn on "Keep messages on screen
 * longer" (`accessibility.keepMessagesLonger`). `feedbackSettingsFrom` reads both from the entries the
 * Settings Service already returns and clamps every value, so a bad row never breaks a toast.
 */
export type FeedbackKind = "success" | "info" | "warning" | "danger";

export interface FeedbackDurations {
  success: number;
  info: number;
  warning: number;
  withAction: number;
}

/** The default times in ms; danger and loading stay until they are closed and are not settings. */
export const FEEDBACK_MS: Readonly<FeedbackDurations> = {
  success: 4000,
  info: 4000,
  warning: 6000,
  withAction: 8000,
};

/** The widest each platform setting may be set to (ms): never an instant toast, never a long one. */
export const FEEDBACK_MS_BOUNDS: Readonly<
  Record<keyof FeedbackDurations, { min: number; max: number }>
> = {
  success: { min: 2000, max: 10000 },
  info: { min: 2000, max: 10000 },
  warning: { min: 3000, max: 15000 },
  withAction: { min: 4000, max: 20000 },
};

/** The setting keys: four platform defaults (Ops) and one personal switch (the member). */
export const FEEDBACK_SETTING_KEYS = {
  success: "ui.feedback.toastMs.success",
  info: "ui.feedback.toastMs.info",
  warning: "ui.feedback.toastMs.warning",
  withAction: "ui.feedback.toastMs.withAction",
  keepLonger: "accessibility.keepMessagesLonger",
} as const;

/** "Keep messages on screen longer" doubles every time; it never shortens one. */
export const KEEP_LONGER_SCALE = 2;

/** At most this many toasts show at once: three on the web, two on the phone. */
export const FEEDBACK_MAX_VISIBLE = { web: 3, phone: 2 } as const;

/** The duration for a kind (0 = stays): danger never leaves by itself; an action makes it longer. */
export function feedbackDuration(
  kind: FeedbackKind | "loading",
  opts: { hasAction?: boolean; scale?: number; ms?: Readonly<FeedbackDurations> } = {},
): number {
  if (kind === "danger" || kind === "loading") return 0;
  const table = opts.ms ?? FEEDBACK_MS;
  const base = opts.hasAction ? table.withAction : table[kind];
  return Math.round(base * Math.max(1, opts.scale ?? 1));
}

export interface FeedbackSettings {
  ms: FeedbackDurations;
  /** 1, or `KEEP_LONGER_SCALE` when the member turned the switch on. */
  scale: number;
}

type Entry = { key: string; value?: unknown };

const clampMs = (v: unknown, name: keyof FeedbackDurations): number => {
  const { min, max } = FEEDBACK_MS_BOUNDS[name];
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max
    ? v
    : FEEDBACK_MS[name];
};

/**
 * The live settings from the effective-settings entries (platform and user scope together). A missing,
 * non-integer or out-of-bounds time is its default for that kind; only `true` turns the switch on.
 */
export function feedbackSettingsFrom(entries: readonly Entry[] | undefined): FeedbackSettings {
  const get = (key: string): unknown => entries?.find((e) => e.key === key)?.value;
  const K = FEEDBACK_SETTING_KEYS;
  return {
    ms: {
      success: clampMs(get(K.success), "success"),
      info: clampMs(get(K.info), "info"),
      warning: clampMs(get(K.warning), "warning"),
      withAction: clampMs(get(K.withAction), "withAction"),
    },
    scale: get(K.keepLonger) === true ? KEEP_LONGER_SCALE : 1,
  };
}
