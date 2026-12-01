/**
 * Frames: how a screen is presented (apps/academorix/help/src/internal/standards/ui.md, "Frames" and "Surfaces" item 5; PAGE-TYPES.md
 * section 7, "Product frames and phones", owner 15 Nov; the mockup system, owner 28 Nov, ACA-2527).
 *
 * ONE family of five members, and no other path for a product picture:
 *
 * 1. `BrowserFrame` / `WindowFrame`: a console, Ops, Oversight or academy-site page (desktop web), or
 *    the desktop app. The app's own window: a white surface with ONE ring and NO shadow, no inner bezel,
 *    no tray band, no grey slab behind it. It fills its column and stands on the column's start edge.
 *    Bare (no bar) by default; the address bar, without dots, only where the address matters (an
 *    academy's own site: a `url` that is not the console's host, or `bar="address"`). The bar is
 *    the surface, no grey band (ACA-1635).
 * 2. `PhoneFrame`: the app on a phone, iPhone by default (`platform="android"` only for something only
 *    Android has). A real 390 x 844 screen, filled down to the tab bar, the device edge and the soft
 *    two-layer hardware shadow (hardware, not interface); `width` 260 to 360 px.
 * 3. The in-frame drawer: kit/example-picture.tsx (`usePicture().detail`). Always inside its frame,
 *    min(88 %, 340 px), the start edge and the floating shadow over the one scrim.
 * 4. The floating card or toast: `Lift` (a card lifted out in front of a frame) and `PictureToast` (a
 *    toast in the Feedback recipe of ui.md: status tint, one edge, the close inside). The floating tier
 *    is the only one that casts a shadow, and it casts one: `--overlay-shadow`.
 * 5. `TablePanel`: a table slice as a surface with one edge, a muted header on the same surface and
 *    hairline rows. No shadow; it fills its column.
 *
 * Also here: `TabletFrame` (the front-desk station, as the phone), `EmailFrame` (a quiet card, one
 * ring), `Stage` (a component or a fragment on a surface panel), `PicArea` (a card row's picture
 * area) and `PhoneCrop`, the zoomed phone cut by its card's foot, which the pages retire for
 * `PhoneFrame` in their own issues (never inside a story panel, `.mod-case-s`).
 *
 * `tray` stays for its callers and draws nothing extra (ui.md "Surfaces" item 5). `flush` is an edge the
 * section cuts: straight, no radius (`lk-flush-b` / `-r` / `-l`, logical: `r` is the inline end).
 * Captions go under the frame (`Cap`, the slanted bar), on the frame's start edge.
 *
 * The hardware never mirrors in right-to-left (the frames set `dir="ltr"` on their chrome and the side
 * buttons are physical); the content inside mirrors, the phone's status line included, as iOS does.
 * `theme` is the screenshot's own theme: the chrome follows it. Drawn from tokens with plain elements
 * (no artwork). Styles: src/styles/land.css, sections 7 and 7b; the one edge: src/styles/land/frame-edge.css.
 */
import { CircleCheck, CircleInfo, CircleXmark, Lock, TriangleExclamation } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, CSSProperties, ReactNode, SVGProps } from "react";

import { PictureClose } from "./example-picture";

type FrameTheme = "light" | "dark";
const themed = (theme?: FrameTheme) =>
  theme === "dark" ? "dark" : theme === "light" ? "light" : "";

/** An edge the section or card cuts: `b` bottom, `r` inline end, `l` inline start. */
export type FrameFlush = "b" | "r" | "l" | readonly ("b" | "r" | "l")[];
const flushed = (flush?: FrameFlush) =>
  (flush === undefined ? [] : typeof flush === "string" ? [flush] : flush).map(
    (e) => `lk-flush-${e}`,
  );

/**
 * Card-row anchoring (PAGE-TYPES section 21.1). A frame in a card's picture area stands on the
 * card body: `body` runs down to the body's top edge and is cut straight there (no radius, no
 * fade on that edge); `end` / `start` bleed off that side of the card instead, for every card of
 * the row. Put the frame in a `PicArea` (24 px from a CARD's picture area's top and sides; a module
 * figure has no such inset: its frame is the figure's width). Never anchor one card's frame and
 * float the next one's.
 */
export type FrameAnchor = "body" | "end" | "start";
const anchored = (anchor?: FrameAnchor) =>
  anchor === "body"
    ? ["lk-anchor-body", "lk-flush-b"]
    : anchor === "end"
      ? ["lk-anchor-end", "lk-flush-b", "lk-flush-r"]
      : anchor === "start"
        ? ["lk-anchor-start", "lk-flush-b", "lk-flush-l"]
        : [];

/** The console's own hosts: their address does not matter, so their screens go bare. */
const CONSOLE_HOSTS = /^(app|ops|console|oversight)\.academorix\.(com|online)(\/|$)/;

export function BrowserFrame({
  url,
  theme,
  children,
  className,
  bar,
  tray,
  flush,
  anchor,
}: {
  /** The real host in the address pill: `console.academorix.com`, `<slug>.academorix.com`. */
  url?: string;
  theme?: FrameTheme;
  children: ReactNode;
  className?: string;
  /**
   * `address`: the bar with the address pill (an academy's own site, where the address matters).
   * `none`: bare. Unset: the address bar for a `url` that is not the console's host, else bare.
   */
  bar?: "address" | "none";
  /** Kept for its callers: draws nothing extra (one ring for every frame, ui.md "Surfaces" item 5). */
  tray?: boolean;
  /** Edges the section cuts (straight, no radius). */
  flush?: FrameFlush;
  /** Stand on a card's body (see `FrameAnchor`). */
  anchor?: FrameAnchor;
}) {
  const showBar = bar ? bar === "address" : Boolean(url && !CONSOLE_HOSTS.test(url));
  return (
    <div
      className={cn(
        "ld-browser",
        showBar ? "fr-address" : "fr-bare",
        tray && "fr-tray",
        ...flushed(flush),
        ...anchored(anchor),
        themed(theme),
        className,
      )}
    >
      {showBar ? (
        // 36 px toolbar: three neutral dots, the address pill (a lock and the real host), nothing else
        <div aria-hidden="true" className="ld-bbar" dir="ltr">
          <span className="ld-windots lk-dots">
            <i />
            <i />
            <i />
          </span>
          {url ? (
            <span className="ld-url">
              <Lock />
              {url}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="ld-screen">{children}</div>
    </div>
  );
}

export function WindowFrame({
  title,
  theme,
  children,
  className,
  tray,
  flush,
  anchor,
}: {
  /** The window's real title, e.g. "Academorix". */
  title?: string;
  theme?: FrameTheme;
  children: ReactNode;
  className?: string;
  /** Kept for its callers: draws nothing extra (one ring for every frame, ui.md "Surfaces" item 5). */
  tray?: boolean;
  /** Edges the section cuts (straight, no radius). */
  flush?: FrameFlush;
  /** Stand on a card's body (see `FrameAnchor`). */
  anchor?: FrameAnchor;
}) {
  return (
    <div
      className={cn(
        "ld-browser ld-window",
        tray && "fr-tray",
        ...flushed(flush),
        ...anchored(anchor),
        themed(theme),
        className,
      )}
    >
      <div aria-hidden="true" className="ld-bbar" dir="ltr">
        <span className="ld-windots">
          <i />
          <i />
          <i />
        </span>
        {title ? <span className="ld-wtitle">{title}</span> : null}
      </div>
      <div className="ld-screen">{children}</div>
    </div>
  );
}

/**
 * The status line of a handset: 9:41, full signal, Wi-Fi and battery. Decorative. It is the screen's,
 * not the hardware's: it follows the page's direction (the time at the inline start), as iOS does.
 */
function StatusBar() {
  return (
    <div aria-hidden="true" className="ld-status">
      <span>9:41</span>
      <span className="ld-status-icons">
        <i className="ld-signal" />
        <i className="ld-wifi" />
        <i className="ld-battery" />
      </span>
    </div>
  );
}

/** The phone frame's width on a desktop page (ui.md "Frames": 260 to 360 px). */
export const PHONE_WIDTH: Readonly<{ min: number; max: number }> = { min: 260, max: 360 };

/**
 * The one phone frame. The screen is a real 390 x 844 screen (`.ld-phonescreen`, the aspect held by
 * the frame), filled: a list runs on under the floating tab bar, never ends above it, and nothing cuts
 * it. `width` sets the frame's width in px on a desktop page, clamped to 260 to 360 (it narrows with its
 * column); unset, the frame takes its box's width.
 */
export function PhoneFrame({
  platform = "ios",
  theme,
  width,
  children,
  className,
}: {
  platform?: "ios" | "android";
  theme?: FrameTheme;
  /** The frame's width in px on a desktop page, 260 to 360. */
  width?: number;
  children: ReactNode;
  className?: string;
}) {
  const w =
    width === undefined
      ? undefined
      : Math.min(Math.max(Math.round(width), PHONE_WIDTH.min), PHONE_WIDTH.max);
  return (
    <div
      className={cn(
        "ld-phoneframe",
        platform,
        w !== undefined && "is-sized",
        themed(theme),
        className,
      )}
      style={w === undefined ? undefined : { inlineSize: `min(100%, ${w}px)` }}
    >
      <div className="ld-phonebody">
        <div className="ld-phonescreen">
          <StatusBar />
          <span aria-hidden="true" className="ld-island" />
          {children}
          <span aria-hidden="true" className="ld-homebar" />
        </div>
      </div>
    </div>
  );
}

/**
 * The zoomed phone (PAGE-TYPES section 7 item 6): a phone drawn larger than its card (320 to 380 px
 * wide on desktop) and cut by the card's bottom edge, so only the top of the screen shows. The box
 * reserves its height from the phone's width (`show`: the part of the phone's height shown, 0.58 by
 * default), so nothing moves when the picture loads. `lift` is the one element lifted out in front
 * at full size (the pickup code, the Present / Late control, the player card), placed by the caller
 * with `liftStyle` (logical insets: `insetInlineEnd`, `bottom`, …).
 */
export function PhoneCrop({
  children,
  platform,
  theme,
  width = 340,
  show = 0.58,
  lift,
  liftStyle,
  liftClassName,
  className,
}: {
  /** The phone's screen (as for `PhoneFrame`). */
  children: ReactNode;
  platform?: "ios" | "android";
  theme?: FrameTheme;
  /** The phone's width in px on desktop (it narrows with its column). */
  width?: number;
  /** The share of the phone's height that shows above the cut, 0.3 to 1. */
  show?: number;
  lift?: ReactNode;
  liftStyle?: CSSProperties;
  liftClassName?: string;
  className?: string;
}) {
  // An iPhone body is about 2.06 times as tall as it is wide (the PhoneFrame's proportions).
  const ratio = 2.06 * Math.min(Math.max(show, 0.3), 1);
  return (
    <div
      className={cn("lk-crop lk-phonecrop", className)}
      style={{ ["--crop-w" as string]: `${width}px`, ["--crop-r" as string]: String(ratio) }}
    >
      <div className="lk-phonecrop-in">
        <PhoneFrame platform={platform} theme={theme}>
          {children}
        </PhoneFrame>
      </div>
      {lift ? (
        <div className={cn("lk-lift", liftClassName)} style={liftStyle}>
          {lift}
        </div>
      ) : null}
    </div>
  );
}

/** Which edge of its frame a lifted element hangs over. */
export type LiftEdge = "start" | "end" | "top" | "bottom";

/**
 * The floating card of the family: one element lifted out in front of a frame at full size
 * (`lk-lift`; PAGE-TYPES section 21.3). One per frame. Never a device (no bezel: a phone or tablet
 * inside a lift is drawn bare), radius 12, one 1 px edge and the one floating shadow
 * (`--overlay-shadow`). It hangs over the frame's edge by 24 to 40 px
 * (`hang`, clamped) and the caller keeps it 24 px or more inside the card or section, never under
 * the page header and never over the frame's first line. `edge` places it with logical insets;
 * without `edge` the caller places it with `style` or a class, as before.
 */
export function Lift({
  children,
  style,
  className,
  edge,
  hang = 32,
}: {
  children: ReactNode;
  style?: CSSProperties;
  className?: string;
  edge?: LiftEdge;
  /** px the element hangs over the frame's edge, 24 to 40. */
  hang?: number;
}) {
  const h = Math.min(Math.max(hang, 24), 40);
  const at: CSSProperties | undefined = edge
    ? {
        ...(edge === "end" ? { insetInlineEnd: -h } : null),
        ...(edge === "start" ? { insetInlineStart: -h } : null),
        ...(edge === "top" ? { insetBlockStart: -h } : null),
        ...(edge === "bottom" ? { insetBlockEnd: -h } : null),
      }
    : undefined;
  return (
    <div className={cn("lk-lift", className)} style={{ ...at, ...style }}>
      {children}
    </div>
  );
}

/**
 * The picture area of a CARD whose frame is anchored (`FrameAnchor`): the frame stands on the card
 * body, 24 px from this area's top and sides. Use it in every card of the row, with the same
 * `anchor`; the card's body follows it. Never in a module figure: there the frame is the figure's
 * width, on the caption's start edge.
 */
export function PicArea({
  anchor = "body",
  children,
  className,
}: {
  anchor?: FrameAnchor;
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("lk-anchor-pic", `is-${anchor}`, className)}>{children}</div>;
}

export function TabletFrame({
  theme,
  children,
  className,
}: {
  theme?: FrameTheme;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("ld-phoneframe tablet", themed(theme), className)}>
      <div className="ld-phonebody">
        <div className="ld-phonescreen">
          {children}
          <span aria-hidden="true" className="ld-homebar" />
        </div>
      </div>
    </div>
  );
}

/** A toast's status in the Feedback recipe (ui.md "Feedback": no info colour; info is neutral). */
export type PictureToastStatus = "neutral" | "success" | "warning" | "danger";

const TOAST_ICON: Record<PictureToastStatus, ComponentType<SVGProps<SVGSVGElement>>> = {
  neutral: CircleInfo,
  success: CircleCheck,
  warning: TriangleExclamation,
  danger: CircleXmark,
};

/**
 * A toast inside a product picture, in the Feedback recipe of ui.md (never glass): the status's soft
 * tint, one fine edge all the way round, the surface corner, a 16 px icon, the title 14 / 600 in the
 * status's tone, the body 13 in the normal text, one 12 px gap, the close inside (an "Esc" keycap on a
 * fine pointer, an X in a 32 px square with a 44 px target on touch), and the one floating shadow. The
 * caller places it (a `Lift`-like position in the picture); it is part of the picture, so it is not a
 * live region. Styles: src/styles/land.css, "7c · the family's floating toast and table panel".
 */
export function PictureToast({
  status = "neutral",
  title,
  children,
  className,
  style,
}: {
  status?: PictureToastStatus;
  title: ReactNode;
  /** The body line, under the title. */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const Icon = TOAST_ICON[status];
  return (
    <div className={cn("lk-toast", className)} data-feedback={status} style={style}>
      <Icon aria-hidden="true" className="lk-toast-i" />
      <div className="lk-toast-t">
        <b className="lk-toast-h">{title}</b>
        {children ? <span className="lk-toast-b">{children}</span> : null}
      </div>
      <PictureClose className="lk-toast-x" />
    </div>
  );
}

/**
 * A table slice in a picture (the family's table panel): a real `<table>` on a surface with one edge,
 * the header muted on that same surface (no grey band), hairline rows running to the edge, no shadow.
 * It fills its column. `label` names it for assistive technology (a caption that is not shown).
 */
export function TablePanel({
  label,
  head,
  rows,
  className,
}: {
  label: string;
  /** The column heads, in reading order (they mirror in right to left with the content). */
  head: readonly { id: string; label: ReactNode }[];
  /** Each row's cells, in the head's order; the first cell is the row's head. */
  rows: readonly { id: string; cells: readonly ReactNode[] }[];
  className?: string;
}) {
  return (
    <div className={cn("lk-table", className)}>
      <table>
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h.id} scope="col">
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              {head.map((h, i) =>
                i === 0 ? (
                  <th key={h.id} scope="row">
                    {r.cells[i]}
                  </th>
                ) : (
                  <td key={h.id}>{r.cells[i]}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EmailFrame({
  from,
  subject,
  preheader,
  children,
  className,
}: {
  from: string;
  subject: string;
  preheader?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("ld-email", className)}>
      <div className="ld-email-head">
        <span className="ld-fine">{from}</span>
        <span className="ld-h4">{subject}</span>
        {preheader ? <span className="ld-small text-muted">{preheader}</span> : null}
      </div>
      <div className="ld-screen">{children}</div>
    </div>
  );
}

/** The stage: a component or a fragment shown without a device, on the page's ground with a hairline. */
export function Stage({
  children,
  grid,
  className,
}: {
  children: ReactNode;
  /** A faint dot grid behind the component. */
  grid?: boolean;
  className?: string;
}) {
  return <div className={cn("ld-stage", grid && "grid-dots", className)}>{children}</div>;
}
