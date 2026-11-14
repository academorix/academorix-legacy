import { cn } from "@heroui/styles";

import type { StudioHeroSection } from "@/lib/marketing/content";
import { SHOT_THEMES } from "@/lib/marketing/shot-themes";

import { Bars, Eyebrow, More, Slab, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { TabletFrame } from "../../kit/frames";
import type { SectionProps } from "../types";
import { LoopFoot, LoopFrames } from "./loop";

/**
 * `studioHero` — the Coach Studio page's top (LandCoachStudioP1): the title and lead with a quiet
 * action and a link down the page on the reading-start side; the board on a tablet on the far side,
 * playing its three steps (frames that cross-fade, with a pause switch).
 */
export function StudioHero({ section }: SectionProps<StudioHeroSection>) {
  const id = section.anchor ?? section._key;
  const dark = (section.tone ?? "night") === "night";
  const first = section.loop.frames[0];
  const theme = first ? (first.theme ?? SHOT_THEMES[first.src]) : undefined;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-hero", dark && "dark ld-band", section.tone === "muted" && "alt")}
      id={id}
    >
      <Slab tone={dark ? undefined : "soft"} />
      <div className="ld-wrap grid items-center gap-(--ld-col-gap) min-[1000px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col items-start gap-6">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          {section.ctas?.length || section.link ? (
            <Actions className="items-center">
              {section.ctas?.map((c) => (
                <Cta
                  key={c.href + c.label}
                  href={c.href}
                  size="lg"
                  variant={c.variant === "primary" ? "primary" : "outline"}
                >
                  {c.label}
                </Cta>
              ))}
              {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
            </Actions>
          ) : null}
        </div>
        <div className="cs-loop relative flex min-w-0 flex-col gap-4">
          <Bars className="abs -top-7 end-0 max-[999px]:hidden" size="sm" />
          <TabletFrame theme={theme}>
            <LoopFrames
              priority
              frames={section.loop.frames}
              seconds={section.loop.seconds}
              sizes="(max-width: 999px) 92vw, 680px"
            />
          </TabletFrame>
          <LoopFoot
            className="justify-center"
            note={section.loop.note}
            pause={section.pauseLabel}
            play={section.playLabel}
          />
        </div>
      </div>
    </section>
  );
}
