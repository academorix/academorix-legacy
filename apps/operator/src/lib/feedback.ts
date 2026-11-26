/*
 * The shared feedback rules for Ops toasts (docs/standards/ui.md 5g.8 "Feedback", the console's
 * `components/platform/notify.ts`): success and info stay 4 s, warning 6 s, a toast with an action
 * 8 s, danger STAYS until it is closed; bottom centre, three at most. Pure, so the runner can test it;
 * `notify.tsx` hands it to HeroUI's toast queue and `theming/roles.css` gives the one look.
 */
export type FeedbackKind = "success" | "info" | "warning" | "danger";

/** How long a toast stays, in ms; 0 = until it is closed. */
export const FEEDBACK_MS = { success: 4000, info: 4000, warning: 6000, withAction: 8000 } as const;
export const FEEDBACK_MAX_VISIBLE = 3;
export const FEEDBACK_PLACEMENT = "bottom" as const;

/*
 * The times are SETTINGS (owner, 18 Nov; ui.md "Feedback"): the numbers above are the defaults, Ops sets
 * the platform defaults (`ui.feedback.toastMs.*`) and a person can turn on "Keep messages on screen
 * longer" (`accessibility.keepMessagesLonger`). `feedbackSettingsFrom` reads them from the effective
 * settings entries and clamps every value, so a bad row never breaks a toast.
 */
export type FeedbackDurations = {
  success: number;
  info: number;
  warning: number;
  withAction: number;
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

/** The setting keys: four platform defaults (Ops) and one personal switch. */
export const FEEDBACK_SETTING_KEYS = {
  success: "ui.feedback.toastMs.success",
  info: "ui.feedback.toastMs.info",
  warning: "ui.feedback.toastMs.warning",
  withAction: "ui.feedback.toastMs.withAction",
  keepLonger: "accessibility.keepMessagesLonger",
} as const;

/** "Keep messages on screen longer" doubles every time; it never shortens one. */
export const KEEP_LONGER_SCALE = 2;

export interface FeedbackSettings {
  ms: FeedbackDurations;
  /** 1, or `KEEP_LONGER_SCALE` when the person turned the switch on. */
  scale: number;
}

export const DEFAULT_FEEDBACK_SETTINGS: Readonly<FeedbackSettings> = {
  ms: { ...FEEDBACK_MS },
  scale: 1,
};

type Entry = { key: string; value?: unknown };

const clampMs = (v: unknown, name: keyof FeedbackDurations): number => {
  const { min, max } = FEEDBACK_MS_BOUNDS[name];
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max
    ? v
    : FEEDBACK_MS[name];
};

/**
 * The live settings from effective-settings entries. A missing, non-integer or out-of-bounds time is
 * that kind's default; only `true` turns the switch on.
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

/*
 * The live settings, handed over once by the shell (`FeedbackSettingsBridge`); until then the built-in
 * defaults hold, so a toast never waits for a read.
 */
let live: Readonly<FeedbackSettings> = DEFAULT_FEEDBACK_SETTINGS;

export function configureFeedback(settings: FeedbackSettings): void {
  live = { ms: { ...settings.ms }, scale: Math.max(1, settings.scale) };
}

/** The duration for a kind (0 = stays): danger never leaves by itself; an action makes it longer. */
export function feedbackTimeout(
  kind: FeedbackKind,
  opts: { hasAction?: boolean; settings?: Readonly<FeedbackSettings> } = {},
): number {
  if (kind === "danger") return 0;
  const { ms, scale } = opts.settings ?? live;
  const base = opts.hasAction ? ms.withAction : ms[kind];
  return Math.round(base * Math.max(1, scale));
}
