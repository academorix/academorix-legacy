import { cn } from "@heroui/styles";

import type { HomePlatformSection } from "@/lib/marketing/content";

import { Eyebrow, More, Picto, Title } from "../../kit/base";
import { BrowserFrame, Lift } from "../../kit/frames";
import { SmartLink } from "../../util/smart-link";
import type { SectionProps } from "../types";
import { Rail } from "./rail";
import { ShotScreen } from "./shot-parts";

/**
 * `homePlatform` — "Everything an academy runs" (board LandHome): the head with the way to the
 * whole platform and the previous / next buttons, and a rail of capability cards. Each card shows
 * one light moment of the console (no sidebar, no browser bar) cut by the card, the capability's
 * name as the link to its one home page, a line, and who uses it.
 */
export function HomePlatform({ section }: SectionProps<HomePlatformSection>) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  return (
    <section
      aria-labelledby={headingId}
      className={cn("ld-sec tight hm-sec", section.tone === "muted" && "alt")}
      id={id}
    >
      <div className="ld-wrap">
        <Rail
          aside={
            <>
              {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
              {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
            </>
          }
          head={
            <div className="flex flex-col items-start gap-4">
              {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
              <Title id={headingId} mark={section.titleMark} size="h1">
                {section.title ?? ""}
              </Title>
            </div>
          }
          items={section.cards.map((c) => ({
            key: c.href + c.title,
            node: (
              <>
                <div className="hm-pic">
                  <div className="hm-fr" data-lift={c.lift ? "" : undefined}>
                    <BrowserFrame flush="b" theme={c.shot.theme} url={c.shot.url}>
                      <ShotScreen shot={c.shot} sizes="336px" />
                    </BrowserFrame>
                  </div>
                  {c.lift ? (
                    <Lift className="hm-lift">
                      <ShotScreen shot={c.lift} sizes="160px" />
                    </Lift>
                  ) : null}
                </div>
                <div className="hm-body">
                  <span className="flex items-center gap-3">
                    {c.icon ? <Picto icon={c.icon} size="sm" /> : null}
                    <h3 className="ld-h4">
                      <SmartLink className="hm-link" href={c.href}>
                        {c.title}
                      </SmartLink>
                    </h3>
                  </span>
                  <p className="ld-small text-muted">{c.body}</p>
                  <ul aria-label={section.labels.usedBy} className="flex flex-wrap gap-1.5">
                    {c.who.map((w) => (
                      <li key={w} className="ld-chip sm">
                        {w}
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            ),
          }))}
          labels={section.labels}
        />
      </div>
    </section>
  );
}
