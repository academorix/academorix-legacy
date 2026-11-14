import type { StudioLiveSection } from "@/lib/marketing/content";
import { SHOT_THEMES } from "@/lib/marketing/shot-themes";

import { Checks, Eyebrow, Section, Title } from "../../kit/base";
import { BrowserFrame } from "../../kit/frames";
import type { SectionProps } from "../types";
import { LoopFoot, LoopFrames } from "./loop";

/**
 * `studioLive` — two coaches on one board (LandCoachStudioP2, the night band): the words and
 * checks on the reading-start side, the board in a browser window on the far side, its frames
 * cross-fading in turn with a pause switch under it.
 */
export function StudioLive({ section }: SectionProps<StudioLiveSection>) {
  const id = section.anchor ?? section._key;
  const first = section.loop.frames[0];
  return (
    <Section head={false} id={id} tone={section.tone ?? "night"}>
      <div className="ld-frow cs-frow">
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          {section.checks?.length ? <Checks items={section.checks} /> : null}
        </div>
        <div className="cs-loop flex min-w-0 flex-col gap-4">
          <BrowserFrame
            theme={first ? (first.theme ?? SHOT_THEMES[first.src]) : undefined}
            url={first?.url}
          >
            <LoopFrames
              frames={section.loop.frames}
              seconds={section.loop.seconds}
              sizes="(max-width: 899px) 92vw, 720px"
            />
          </BrowserFrame>
          <LoopFoot note={section.loop.note} pause={section.pauseLabel} play={section.playLabel} />
        </div>
      </div>
    </Section>
  );
}
