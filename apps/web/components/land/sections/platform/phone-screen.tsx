/**
 * One screen of the app drawn inside the kit's phone frame for the `/product` overview (ACA-2306):
 * the small capitals, the screen's title, a one-time code, the steps done, the lines, a note, a
 * button and the app's tab bar. Sample data, no person's name, no diagnosis. Every word comes from
 * the section's content; the screen is a picture of the app, so its button and tabs are drawn, not
 * controls. Server component.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { PlatformPhoneScreen } from "@/lib/marketing/content";

import { Lines } from "./parts";

export function PhoneScreen({
  screen,
  className,
}: {
  screen: PlatformPhoneScreen;
  className?: string;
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
      {screen.button ? (
        <span aria-hidden="true" className="pf-ps-btn">
          {screen.button}
        </span>
      ) : null}
      {screen.tabs?.length ? (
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
