import type { HomePlatformSection } from "@/src/constants/marketing/content";

import { Eyebrow, More, Picto, Title } from "#components/land/kit/base";
import { BrowserFrame, Lift } from "#components/land/kit/frames";
import { InverseStage } from "#components/land/kit/inverse-stage";
import { LiveMoment, MotionRuntime } from "#components/land/kit/motion";
import { Rail } from "#components/land/kit/rail";
import { SmartLink } from "#components/land/util/smart-link";
import type { SectionProps } from "../types";
import { ShotScreen } from "./shot-parts";

/**
 * `homePlatform` — "Everything an academy runs" (board LandHome): the head with the way to the
 * whole platform, and a rail of capability cards (the kit's `Rail`: the row fades where there is
 * more, nudges once, arrows at its end). Each card shows one light moment of the console (no
 * sidebar, no browser bar) cut by the card, the capability's name as the link to its one home page,
 * a line, and who uses it.
 *
 * Motion (PAGE-TYPES 13): the cards rise 60 ms apart and the row nudges once; the card most in
 * view plays its one live moment (a check-in row turns "In 16:49", the drill arrow draws, an
 * invoice turns Paid, "On duty" pulses once: src/styles/land/home.css, `.axl .h2-*`); a card lifts 2 px
 * on hover.
 */
export function HomePlatform({ section }: SectionProps<HomePlatformSection>) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  return (
    <InverseStage aria-labelledby={headingId} className="ld-sec tight hm-sec" id={id}>
      <MotionRuntime />
      <div className="ld-wrap">
        <div className="hm-head">
          <div className="flex flex-col items-start gap-4">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title id={headingId} mark={section.titleMark} size="h1">
              {section.title ?? ""}
            </Title>
          </div>
          <div className="hm-aside">
            {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
            {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
          </div>
        </div>
        <Rail
          bleed
          className="hm-rail"
          gap={24}
          labels={{
            region: section.labels.list,
            previous: section.labels.previous,
            next: section.labels.next,
          }}
          motion="stagger"
        >
          {section.cards.map((c) => (
            <LiveMoment key={c.href + c.title} as="article" className="hm-card" duration={5000}>
              <div className="hm-pic">
                <div className="hm-fr" data-lift={c.lift ? "" : undefined}>
                  <BrowserFrame anchor="body" theme={c.shot.theme} url={c.shot.url}>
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
            </LiveMoment>
          ))}
        </Rail>
      </div>
    </InverseStage>
  );
}
