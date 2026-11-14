import { Fragment } from "react";

import type { IconKey, PersonaHeroSection } from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { Bars, Checks, Eyebrow, More, Slab, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { PersonaTabs } from "./persona-tabs";
import { StickyBar } from "./sticky-bar";

/** The tab's glyph for each person (presentation, not content). */
const PERSONA_ICON: Record<PersonaHeroSection["personas"][number]["key"], IconKey> = {
  owner: "home",
  coach: "stopwatch",
  frontDesk: "briefcase",
  medical: "heartPulse",
  parent: "persons",
  athlete: "medal",
};

/**
 * `personaHero` — the home's first screen: the one hero line, the lead and the actions, then
 * "See it as" tabs for six people at the academy, each with its points, its page and the screen it
 * sees. On a phone the screen comes first and a sticky bar keeps "Book a demo" in reach.
 *
 * Actions: the lime "Book a demo" shows in the hero on a phone only (on wider screens the header
 * carries it), the trial is the grey action and "Explore the platform" a quiet link.
 */
export function PersonaHero({ section, site }: SectionProps<PersonaHeroSection>) {
  const id = section.anchor ?? section._key;
  const actionsId = `${id}-actions`;
  const primary = section.ctas.find((c) => c.variant === "primary");
  const buttons = section.ctas.filter((c) => c.variant !== "tertiary");
  const links = section.ctas.filter((c) => c.variant === "tertiary");
  const words = site.settings.land.status;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero home-hero" id={id}>
      <Slab tone="soft" />
      <Bars className="abs end-(--ld-gutter) top-(--ld-sec) max-[899px]:hidden" size="lg" />
      <div className="ld-wrap flex flex-col gap-(--ld-head-gap)">
        <div className="flex max-w-[780px] flex-col items-start gap-6">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="hero">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          <div className="flex w-full flex-col items-start gap-4" id={actionsId}>
            <Actions className="max-md:w-full max-md:flex-col max-md:items-stretch">
              {buttons.map((c) => (
                <Cta
                  key={c.href + c.label}
                  className={c.variant === "primary" ? "max-md:w-full md:hidden" : "max-md:w-full"}
                  href={c.href}
                  size="lg"
                  track={c.variant === "primary" ? "cta.home.hero.demo" : "cta.home.hero.trial"}
                  variant={c.variant === "primary" ? "primary" : "secondary"}
                >
                  {c.label}
                </Cta>
              ))}
              {links.map((c) => (
                <More key={c.href} className="max-md:self-start md:ms-2" href={c.href}>
                  {c.label}
                </More>
              ))}
            </Actions>
            {section.note ? <p className="ld-fine">{section.note}</p> : null}
          </div>
          {section.bullets?.length ? <Checks items={section.bullets} /> : null}
        </div>
        <PersonaTabs
          label={section.personasLabel}
          panels={section.personas.map((p) => (
            <Fragment key={p.key}>
              <h2 className="ld-h3">{p.headline}</h2>
              <Checks items={p.points} />
              <More href={p.href}>{p.linkLabel ?? p.label}</More>
            </Fragment>
          ))}
          shots={section.personas.map((p, i) =>
            p.shot ? (
              <Shot
                key={p.key}
                priority={i === 0}
                shot={p.shot}
                sizes="(max-width: 899px) 92vw, 700px"
                words={words}
              />
            ) : null,
          )}
          tabs={section.personas.map((p) => ({
            key: p.key,
            label: p.label,
            icon: <Icon className="size-[18px] shrink-0" name={PERSONA_ICON[p.key]} />,
          }))}
        />
        {/* Inside the wrap: a direct child of .ld-hero is made relative, and the bar is fixed. */}
        {primary ? (
          <StickyBar
            href={primary.href}
            label={site.settings.land.sticky.label}
            text={primary.label}
            watchId={actionsId}
          />
        ) : null}
      </div>
    </section>
  );
}
