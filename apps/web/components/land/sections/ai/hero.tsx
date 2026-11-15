/**
 * `aiHero` — the night hero of `/ai` (board LandAIPageP1): the badge with the Academorix AI mark and
 * its Beta chip, the page's one h1, the lede and the actions (the ghost button and a quiet link;
 * the page's one lime action is the closing band's), beside the Assistant's answer cut by its frame
 * with the sources it used lifted in front of it.
 */
import type { AiHeroSection } from "@/lib/marketing/content";

import { AiMark } from "../../brand/ai-mark";
import { More, Status, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Lift } from "../../kit/frames";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { ScreenPic } from "./parts";

export function AiHero({ section, site }: SectionProps<AiHeroSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  const status = section.status && section.status !== "shipped" ? section.status : null;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero dark ld-band ai-hero" id={id}>
      <div className="ld-wrap grid items-center gap-14 min-[1000px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col items-start gap-6">
          {section.badge || status ? (
            <span className="flex flex-wrap items-center gap-3">
              {section.badge ? (
                <span className="ai-badge">
                  <AiMark className="size-[18px] text-mark" />
                  {section.badge}
                </span>
              ) : null}
              {status ? <Status kind={status}>{words[status]}</Status> : null}
            </span>
          ) : null}
          <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          {section.ctas?.length ? (
            <Actions>
              {section.ctas.map((c) =>
                c.variant === "tertiary" ? (
                  <More key={c.href + c.label} href={c.href}>
                    {c.label}
                  </More>
                ) : (
                  <Cta
                    key={c.href + c.label}
                    href={c.href}
                    size="lg"
                    variant={c.variant === "primary" ? "primary" : "outline"}
                  >
                    {c.label}
                  </Cta>
                ),
              )}
            </Actions>
          ) : null}
        </div>
        <div className="ai-hero-fig">
          <Shot caption={false} priority shot={section.shot} words={words} />
          {section.lift ? (
            <Lift
              className="ai-hero-lift"
              style={{ ["--ai-lift-w" as string]: `${section.liftWidth ?? 330}px` }}
            >
              <ScreenPic shot={section.lift} sizes="330px" />
            </Lift>
          ) : null}
        </div>
      </div>
    </section>
  );
}
