import { cn } from "@heroui/styles";

import type { GrowHeroSection } from "@/lib/marketing/content";

import { AiMark } from "../../brand/ai-mark";
import { Icon } from "../../brand/icon";
import { Bars, Eyebrow, More, Slab, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { Notice } from "./parts";

/**
 * `growHero` — the top of a product tour: eyebrow (or a badge), the page title with its marked
 * words on the lime slab, the lead, short points behind icons, the actions, and one product shot
 * (or two phones side by side) over a slanted slab.
 */
export function GrowHero({ section, site }: SectionProps<GrowHeroSection>) {
  const id = section.anchor ?? section._key;
  const dark = section.tone === "night";
  const shots = section.shots.slice(0, 2);
  const pair = shots.length > 1;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-hero", dark && "dark ld-band")}
      id={id}
    >
      <Slab tone={dark ? undefined : "soft"} />
      <Bars className="absolute end-(--ld-gutter) top-8 max-[899px]:hidden" />
      <div className="ld-wrap">
        <div className="ld-frow">
          <div className="ld-ftext gap-5!">
            {section.badge ? (
              <span className="ld-chip h-7! gap-2! font-medium">
                {section.ai ? <AiMark className="h-3 w-5 text-(--ai-ink)" /> : null}
                {section.badge}
              </span>
            ) : null}
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="h1">
              {section.title}
            </Title>
            <p className="ld-lead text-muted">{section.body}</p>
            {section.highlights?.length ? (
              <ul className="ld-small flex flex-col gap-2.5">
                {section.highlights.map((h) => (
                  <li key={h.text} className="flex items-center gap-3">
                    {h.icon ? <Icon className="size-4 shrink-0 text-mark" name={h.icon} /> : null}
                    <span>{h.text}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {section.ctas?.length ? (
              <Actions>
                {section.ctas.map((c, i) => (
                  <Cta
                    key={c.href + c.label}
                    href={c.href}
                    size="lg"
                    variant={
                      c.variant === "tertiary"
                        ? "ghost"
                        : c.variant === "secondary"
                          ? "outline"
                          : (c.variant ?? (i ? "outline" : "primary"))
                    }
                  >
                    {c.label}
                  </Cta>
                ))}
              </Actions>
            ) : null}
            {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
            {section.note ? (
              <p className="ld-fine flex items-center gap-2">
                {section.noteIcon ? (
                  <Icon className="size-3.5 shrink-0 text-mark" name={section.noteIcon} />
                ) : null}
                {section.note}
              </p>
            ) : null}
            <Notice notice={section.notice} />
          </div>
          <div
            className={cn(
              "relative min-w-0",
              pair && "grid grid-cols-2 items-start gap-4 sm:gap-6 min-[900px]:gap-5",
            )}
          >
            {shots.map((s, i) => (
              <Shot
                key={s.src}
                className={cn(pair && "max-sm:[&_.ld-cap]:text-[13px]")}
                priority={i === 0}
                shot={s}
                sizes={pair ? "(max-width: 899px) 46vw, 320px" : "(max-width: 899px) 92vw, 700px"}
                words={site.settings.land.status}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
