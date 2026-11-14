/**
 * Frames: how a screen is presented (docs/standards/ui.md, "Frames"). One of each on the whole
 * site, chosen by what is shown:
 *
 * - `BrowserFrame`  a console, Ops, Oversight or academy-site page (desktop web)
 * - `WindowFrame`   the desktop app (macOS window chrome with the real title)
 * - `PhoneFrame`    the app on a phone: iPhone by default; `platform="android"` only for something
 *                   only Android has, or iPhone and Android side by side (never a maker's mark)
 * - `TabletFrame`   the front-desk station or a kiosk (landscape)
 * - `EmailFrame`    an email: a quiet card with sender, subject and preheader, no mail-app chrome
 * - `Stage`         a component or a fragment (a card, a chart, a table slice, the player card):
 *                   a surface panel in the page's own theme, never a dark box posing as a screen
 *
 * The hardware never mirrors in right-to-left (the frames set `dir="ltr"` on their chrome); the
 * content inside is the caller's. `theme` is the screenshot's own theme: the chrome follows it.
 * Drawn from tokens with plain elements (no artwork). Styles: styles/land.css, section 7.
 */
import { Lock } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

type FrameTheme = "light" | "dark";
const themed = (theme?: FrameTheme) =>
  theme === "dark" ? "dark" : theme === "light" ? "light" : "";

export function BrowserFrame({
  url,
  theme,
  children,
  className,
}: {
  /** The real host in the address pill: `app.academorix.com`, `<slug>.academorix.com`. */
  url?: string;
  theme?: FrameTheme;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("ld-browser", themed(theme), className)}>
      <div aria-hidden="true" className="ld-bbar" dir="ltr">
        <span className="ld-windots">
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
      <div className="ld-screen">{children}</div>
    </div>
  );
}

export function WindowFrame({
  title,
  theme,
  children,
  className,
}: {
  /** The window's real title, e.g. "Academorix". */
  title?: string;
  theme?: FrameTheme;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("ld-browser ld-window", themed(theme), className)}>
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

/** The stage: a component or a fragment shown without a device, on a surface panel. */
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
