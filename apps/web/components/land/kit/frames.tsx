/**
 * Frames: how a screen is presented (docs/standards/ui.md, "Frames"; PAGE-TYPES.md section 7,
 * "Product frames and phones", owner 15 Nov). One of each on the whole site, chosen by what is
 * shown:
 *
 * - `BrowserFrame`  a console, Ops, Oversight or academy-site page (desktop web). Calm: radius 14,
 *                   a hairline ring and four soft stacked shadows; the bar is the surface, no
 *                   grey band. Bare (no bar) by default; the
 *                   address bar, without dots, only where the address matters (an academy's own
 *                   site: a `url` that is not the console's host, or `bar="address"`)
 * - `WindowFrame`   the desktop app (a quiet title bar with the real title)
 * - `PhoneFrame`    the app on a phone: iPhone by default; `platform="android"` only for something
 *                   only Android has, or iPhone and Android side by side (never a maker's mark)
 * - `PhoneCrop`     the zoomed phone (everywhere but /product/app and /download): drawn larger than
 *                   its card and cut by the card's bottom edge (`lk-crop`), with one element lifted
 *                   out in front at full size (`Lift`, `lk-lift`)
 * - `TabletFrame`   the front-desk station or a kiosk (landscape)
 * - `EmailFrame`    an email: a quiet card with sender, subject and preheader, no mail-app chrome
 * - `Stage`         a component or a fragment (a card, a chart, a table slice, the player card):
 *                   a surface panel in the page's own theme, never a dark box posing as a screen
 *
 * Window and browser frames also take `tray` (kept for callers: it draws nothing extra, ui.md
 * "Surfaces" 5: the window is one ring and one soft shadow, never a bezel) and `flush` (an edge the section cuts: straight, no radius and no shadow on it,
 * `lk-flush-b` / `-r` / `-l`, logical: `r` is the inline end). Captions go under the frame
 * (`Cap`, the slanted bar). Existing callers keep working and pick up the calm look unchanged.
 *
 * The hardware never mirrors in right-to-left (the frames set `dir="ltr"` on their chrome); the
 * content inside is the caller's. `theme` is the screenshot's own theme: the chrome follows it.
 * Drawn from tokens with plain elements (no artwork). Styles: styles/land.css, sections 7 and 7b.
 */
import { Lock } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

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
 * shadow, no fade on that edge); `end` / `start` bleed off that side of the card instead, for every
 * card of the row. Put the frame in a `PicArea` (24 px from the picture area's top and sides).
 * Never anchor one card's frame and float the next one's.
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
  /** Kept for callers: draws nothing extra (no bezel, ui.md "Surfaces" 5). */
  tray?: boolean;
  /** Edges the section cuts (straight, no shadow). */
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
  /** Kept for callers: draws nothing extra (no bezel, ui.md "Surfaces" 5). */
  tray?: boolean;
  /** Edges the section cuts (straight, no shadow). */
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

/** The status line of a handset: 9:41, full signal, Wi-Fi and battery. Decorative. */
function StatusBar() {
  return (
    <div aria-hidden="true" className="ld-status" dir="ltr">
      <span>9:41</span>
      <span className="ld-status-icons">
        <i className="ld-signal" />
        <i className="ld-wifi" />
        <i className="ld-battery" />
      </span>
    </div>
  );
}

export function PhoneFrame({
  platform = "ios",
  theme,
  children,
  className,
}: {
  platform?: "ios" | "android";
  theme?: FrameTheme;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("ld-phoneframe", platform, themed(theme), className)}>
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
 * One element lifted out in front of a frame at full size (`lk-lift`; PAGE-TYPES section 21.3).
 * One per frame. Never a device (no bezel: a phone or tablet inside a lift is drawn bare), radius
 * 12, a hairline and the soft stacked shadow. It hangs over the frame's edge by 24 to 40 px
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
 * The picture area of a card whose frame is anchored (`FrameAnchor`): the frame stands on the card
 * body, 24 px from this area's top and sides. Use it in every card of the row, with the same
 * `anchor`; the card's body follows it.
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
