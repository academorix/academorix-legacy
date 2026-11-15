/**
 * The tops of the sports pages: `sportsHero` (the index, words over a wide console shot) and
 * `sportHero` (a sport page: the words beside a console shot, or the sport's brand illustration
 * with its sample card over it). Server components.
 */
import { sport } from "@academorix/domain";
import { ChevronRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";

import { BrandIllustration } from "@/components/site/spot-illustration";
import type { SportHeroSection, SportsHeroSection } from "@/lib/marketing/content";

import { Pictogram } from "../../brand/pictogram";
import { Bars, Eyebrow, More, Slab, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";

/** `sportsHero` — the sports index: eyebrow, the page title, a lead, one quiet link, a wide shot. */
export function SportsHero({ section, site }: SectionProps<SportsHeroSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero" id={id}>
      <Slab tone="soft" />
      <Bars className="abs end-(--ld-gutter) top-(--ld-sec) max-[899px]:hidden" size="lg" />
      <div className="ld-wrap flex flex-col gap-12 min-[900px]:gap-16">
        <div className="sp-fit-text relative flex max-w-[760px] flex-col items-start gap-6">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title
            as="h1"
            className="sp-fit"
            id={`${id}-heading`}
            mark={section.titleMark}
            size="display"
          >
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
        </div>
        {section.shot ? (
          <Shot
            priority
            shot={section.shot}
            sizes="(max-width: 1240px) 92vw, 1200px"
            words={site.settings.land.status}
          />
        ) : null}
      </div>
    </section>
  );
}

/**
 * `sportHero` — the top of a sport page: the trail back to the index, eyebrow, title, lead, the
 * proof points as chips and two quiet links (the header's "Book a demo" stays the lime action).
 * A console shot sits beside the words; a sample card (frame `detail`) is drawn over the sport's
 * brand illustration from the registry, with the sport's tag.
 */
export function SportHero({ section, doc, site }: SectionProps<SportHeroSection>) {
  const id = section.anchor ?? section._key;
  const cfg = sport(section.sport);
  const name = doc._type === "sport" ? doc.title : (site.sportNames[section.sport] ?? cfg.name);
  const pictogram = doc._type === "sport" ? doc.pictogram : undefined;
  const shot = section.shot;
  const card = shot?.frame === "detail" ? shot : undefined;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero" id={id}>
      <Slab tone="soft" />
      <div
        className={cn(
          "ld-wrap grid items-center gap-(--ld-col-gap)",
          shot && "min-[900px]:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]",
        )}
      >
        <div className="sp-fit-text flex min-w-0 flex-col items-start gap-6">
          {section.parent ? (
            <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
              <li>
                <Link
                  className="rounded-(--radius) text-muted transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:opacity-80"
                  href={section.parent.href}
                >
                  {section.parent.label}
                </Link>
              </li>
              <li aria-hidden="true" className="flex">
                <ChevronRight className="size-3.5 rtl:-scale-x-100" />
              </li>
              <li aria-current="page" className="text-foreground">
                {name}
              </li>
            </ol>
          ) : null}
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title
            as="h1"
            className="sp-fit"
            id={`${id}-heading`}
            mark={section.titleMark}
            size="display"
          >
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          {section.bullets.length ? (
            <ul className="flex flex-wrap gap-2">
              {section.bullets.map((b) => (
                <li key={b} className="ld-chip">
                  {b}
                </li>
              ))}
            </ul>
          ) : null}
          {section.links?.length ? (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              {section.links.map((l) => (
                <More key={l.href} href={l.href}>
                  {l.label}
                </More>
              ))}
            </div>
          ) : section.ctas.length ? (
            <Actions>
              {section.ctas.map((c, i) => (
                <Cta
                  key={c.href + c.label}
                  href={c.href}
                  size="lg"
                  variant={
                    c.variant === "tertiary" ? "ghost" : (c.variant ?? (i ? "outline" : "primary"))
                  }
                >
                  {c.label}
                </Cta>
              ))}
            </Actions>
          ) : null}
        </div>
        {card ? (
          <div className="relative mx-auto w-full max-w-[480px] min-[900px]:me-0 max-[899px]:mt-4">
            <div className="relative aspect-[1/1] overflow-hidden rounded-(--radius-lg) bg-accent-soft">
              <div className="absolute end-[5%] top-[10%] w-[60%]">
                <BrandIllustration name={cfg.illustration.sport} />
              </div>
              <span className="absolute end-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--sport-tint-soft,var(--surface))] px-2.5 py-1 text-xs font-semibold text-[var(--sport-tint-ink,var(--foreground))]">
                {pictogram ? <Pictogram name={pictogram} size={14} /> : null}
                {name}
              </span>
            </div>
            <Shot
              priority
              caption={false}
              className="absolute -start-8 -bottom-6 w-[58%] max-[899px]:start-3 [&_.ld-stage]:bg-transparent [&_.ld-stage]:p-0"
              shot={card}
              sizes="300px"
              words={site.settings.land.status}
            />
          </div>
        ) : shot ? (
          <div className="relative min-w-0">
            <Shot
              priority
              shot={shot}
              sizes="(max-width: 899px) 92vw, 520px"
              words={site.settings.land.status}
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
