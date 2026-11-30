/**
 * One screen of the app drawn inside the kit's phone frame for the `/product` overview (ACA-2306):
 * the small capitals, the screen's title, a one-time code, the steps done, the lines, a note, a
 * button and the app's tab bar. Sample data, no person's name, no diagnosis. Every word comes from
 * the section's content; the screen is a picture of the app, so its button and tabs are drawn, not
 * controls. Server component.
 *
 * A picture that answers a press (ui.md "Frames") passes its own `button` and `tabs` (client parts,
 * ./phone-screen-client); without them they stay drawn.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type { PlatformPhoneScreen } from "@/src/constants/marketing/content";

import { Lines } from "./parts";

export function PhoneScreen({
  screen,
  className,
  button,
  tabs,
}: {
  screen: PlatformPhoneScreen;
  className?: string;
  /** The screen's button as a control (in place of the drawn one). */
  button?: ReactNode;
  /** The tab bar as a control (in place of the drawn one). */
  tabs?: ReactNode;
}) {
  return (
    <span className={cn("pf-ps", className)}>
      <span className="pf-ps-k">{screen.kicker}</span>
      <span className="pf-ps-t">{screen.title}</span>
      {screen.code ? (
        <span aria-label={screen.codeLabel} className="pf-ps-code" role="img">
          {[...screen.code].map((d, i) => (
            <i key={i} aria-hidden="true">
              {d}
            </i>
          ))}
        </span>
      ) : null}
      {screen.steps?.length ? (
        <span className="pf-ps-steps">
          {screen.steps.map((s) => (
            <span key={s} className="ld-st ok">
              <Check aria-hidden="true" />
              {s}
            </span>
          ))}
        </span>
      ) : null}
      <Lines className="pf-ps-lines" lines={screen.rows} />
      {screen.note ? <span className="pf-ps-note">{screen.note}</span> : null}
      {screen.button && button ? button : null}
      {screen.button && !button ? (
        <span aria-hidden="true" className="pf-ps-btn">
          {screen.button}
        </span>
      ) : null}
      {screen.tabs?.length && tabs ? tabs : null}
      {screen.tabs?.length && !tabs ? (
        <span aria-hidden="true" className="pf-ps-tabs">
          {screen.tabs.map((t, i) => (
            <span key={t} className={cn(i === 0 && "on")}>
              <i />
              {t}
            </span>
          ))}
        </span>
      ) : null}
    </span>
  );
}
