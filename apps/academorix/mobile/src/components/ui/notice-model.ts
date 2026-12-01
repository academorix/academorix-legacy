/*
 * The pure rules of `Notice` (src/components/ui/notice.tsx), kept out of the component so they are tested
 * without rendering. No React, no native imports (so the icon is a name here; the component maps it to
 * a glyph).
 *
 * What the rules protect (apps/academorix/help/src/internal/standards/ui.md): colour is never the only signal (every tone has a
 * default icon, and the words always come with it); role `alert` only for what must interrupt (a
 * danger notice by default), everything else is information read out politely; tokens only.
 */

export type NoticeTone = "info" | "success" | "warning" | "danger";

/** `alert` interrupts; `status` reads out politely; `none` is plain text (the screen decides). */
export type NoticeRole = "alert" | "status" | "none";

export type NoticeIconName = "info" | "shield-check" | "triangle-alert" | "circle-alert";

export type NoticeIconColor =
  | "muted"
  | "success-soft-foreground"
  | "warning-soft-foreground"
  | "danger-soft-foreground";

export type NoticeLiveRegion = "none" | "polite" | "assertive";

/** The icon a tone carries when the screen does not pick one. */
export function noticeIconName(tone: NoticeTone): NoticeIconName {
  switch (tone) {
    case "info":
      return "info";
    case "success":
      return "shield-check";
    case "warning":
      return "triangle-alert";
    case "danger":
      return "circle-alert";
  }
}

const TONE: Record<
  NoticeTone,
  { fill: string; line: string; fg: string; iconColor: NoticeIconColor }
> = {
  info: {
    fill: "bg-surface-secondary",
    line: "border-border",
    fg: "text-foreground",
    iconColor: "muted",
  },
  success: {
    fill: "bg-success-soft",
    line: "border-success",
    fg: "text-success-soft-foreground",
    iconColor: "success-soft-foreground",
  },
  warning: {
    fill: "bg-warning-soft",
    line: "border-warning",
    fg: "text-warning-soft-foreground",
    iconColor: "warning-soft-foreground",
  },
  danger: {
    fill: "bg-danger-soft",
    line: "border-danger",
    fg: "text-danger-soft-foreground",
    iconColor: "danger-soft-foreground",
  },
};

/** Text and icon colour of a tone (the soft pair, never a raw colour). */
export const noticeTone = (tone: NoticeTone) => ({
  fg: TONE[tone].fg,
  iconColor: TONE[tone].iconColor,
});

/** `xl` is the family's corner (the Surface corner, ui.md "Feedback"); `md` and `lg` stay for a note that must sit tighter. */
const RADIUS = { md: "rounded-md", lg: "rounded-lg", xl: "rounded-xl" } as const;

export type NoticeBoxInput = {
  tone: NoticeTone;
  /** Tighter padding and a smaller icon, for a note inside a card or a form. */
  compact?: boolean;
  radius?: "md" | "lg" | "xl";
  /** A hairline in the tone colour. Default true. */
  bordered?: boolean;
  /** Something sits above or below the row, so the box spaces its parts. */
  spaced?: boolean;
};

/** The classes of the outer box. */
export function noticeBoxClass({
  tone,
  compact = false,
  radius = "xl",
  bordered = true,
  spaced = false,
}: NoticeBoxInput): string {
  const t = TONE[tone];
  return [
    RADIUS[radius],
    bordered ? `border ${t.line}` : "",
    compact ? "p-3" : "p-4",
    t.fill,
    spaced ? "gap-2" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** The row of icon and words: roomy leaves 12 between them, compact 8. */
export function noticeRowClass(compact: boolean, align: "start" | "center" = "start"): string {
  return `flex-row ${align === "center" ? "items-center" : "items-start"} ${compact ? "gap-2" : "gap-3"}`;
}

export const noticeIconSize = (compact: boolean): number => (compact ? 16 : 20);

/** The column of title and words. `tight` closes the gap between them to 2. */
export const noticeColumnClass = (tight: boolean): string =>
  `min-w-0 flex-1 ${tight ? "gap-0.5" : "gap-1"}`;

/** The title: a bold line in the tone colour (a smaller semibold one in a compact note). */
export function noticeTitleClass(tone: NoticeTone, compact: boolean): string {
  return `${compact ? "font-body-semibold text-sm" : "font-body-bold text-base"} ${TONE[tone].fg}`;
}

/**
 * The words. Under a title they are plain foreground; alone they take the tone colour. `calm` adds the
 * looser line height of the calm screens.
 */
export function noticeBodyClass(tone: NoticeTone, hasTitle: boolean, calm = false): string {
  return `font-body text-sm ${calm ? "leading-5 " : ""}${hasTitle ? "text-foreground" : TONE[tone].fg}`;
}

/** The largest the words grow with the device's text size: calm screens stop at 1.4. */
export const noticeFontCap = (calm: boolean): number | undefined => (calm ? 1.4 : undefined);

export type NoticeAccessibility = {
  accessibilityRole: "alert" | undefined;
  accessibilityLiveRegion: NoticeLiveRegion | undefined;
};

/**
 * The role and live region of a notice. By default a danger notice is an `alert` and every other tone is
 * a polite `status`; the screen can say otherwise, and `liveRegion` always wins.
 */
export function noticeAccessibility(
  tone: NoticeTone,
  role?: NoticeRole,
  liveRegion?: NoticeLiveRegion,
): NoticeAccessibility {
  const resolved: NoticeRole = role ?? (tone === "danger" ? "alert" : "status");
  return {
    accessibilityRole: resolved === "alert" ? "alert" : undefined,
    accessibilityLiveRegion: liveRegion ?? (resolved === "status" ? "polite" : undefined),
  };
}

/** What a screen reader says for the whole notice: the title, then the words when they are plain text. */
export function noticeSpokenLabel(title: string | undefined, body: unknown): string | undefined {
  const words = typeof body === "string" && body !== "" ? body : undefined;
  if (title && words) return `${title}. ${words}`;
  return title ?? words;
}

/**
 * Whether the notice reads out as one element. A notice with an action inside it must not (the action
 * has to stay reachable), unless the screen says so.
 */
export function noticeIsGrouped(hasAction: boolean, accessible?: boolean): boolean {
  return accessible ?? !hasAction;
}
