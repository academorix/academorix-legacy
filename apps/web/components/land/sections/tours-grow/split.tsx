/**
 * Words beside a picture, the bleeding list and the works-with strip (boards LandModuleWebsites,
 * Marketing, Reports, Apps, Setup on canvas-v21-3; patterns on LandSectionCraft). Server
 * components; every word comes from the section.
 */
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { GrowListSection, GrowSplitSection, GrowWorksSection } from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { More, Section } from "../../kit/base";
import { shotForLocale } from "../../kit/live-shot-variants";
import { motion } from "../../kit/motion";
import { CheckList, Figure, frameThemeFor, Pic } from "../modules/parts";
import type { SectionProps } from "../types";
import { BAND, Chip, GrowH2, GrowLabel, LivePic, sectionId, Tile } from "./parts";

/* -------------------------------------------------------------------------------- split */

export function GrowSplit({ section, site }: SectionProps<GrowSplitSection>) {
  const settings = site.settings;
  const stack = section.layout === "stack";
  const bleed = (section.scene ?? "bleed") === "bleed";
  // on the inverse stage the product frames stay light (PAGE-TYPES 18)
  const theme = frameThemeFor(section.tone);

  const head = (
    <>
      <GrowLabel settings={settings}>{section.eyebrow}</GrowLabel>
      {section.status && section.status !== "shipped" ? (
        <span className="flex">
          <Chip settings={settings} status={section.status} />
        </span>
      ) : null}
      <GrowH2 section={section} />
    </>
  );

  const pain = section.pain ? (
    section.pain.label ? (
      <div className="tg-block is-pain">
        <span className="tg-block-k">
          <TriangleExclamation aria-hidden="true" />
          {section.pain.label}
        </span>
        <p>{section.pain.text}</p>
      </div>
    ) : (
      <p className="tg-pain">
        <TriangleExclamation aria-hidden="true" />
        <span>
          {section.pain.title ? <b>{section.pain.title}</b> : null}
          <span>{section.pain.text}</span>
        </span>
      </p>
    )
  ) : null;

  const provides = section.provides ? (
    <div className="tg-block">
      <span className="tg-block-k">
        <CircleCheck aria-hidden="true" />
        {section.provides.label}
      </span>
      <p>{section.provides.text}</p>
    </div>
  ) : null;

  const lede = section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null;
  const body = section.body ? <p className="mod-p text-muted">{section.body}</p> : null;
  const checks = section.checks?.length ? (
    <CheckList items={section.checks.map((text) => ({ text }))} settings={settings} />
  ) : null;
  const steps = section.steps?.length ? (
    <ol className="mod-steps tg-steps">
      {section.steps.map((s) => (
        <li key={s.title}>
          <span className="flex flex-col gap-1">
            <b>{s.title}</b>
            <span>{s.body}</span>
          </span>
        </li>
      ))}
    </ol>
  ) : null;
  const files = section.files ? (
    <div className="tg-files">
      <span className="ld-fine">{section.files.label}</span>
      <ul aria-label={section.files.label} className="tg-files-row">
        {section.files.items.map((f) => (
          <li key={f} className="tg-file">
            {f}
          </li>
        ))}
      </ul>
    </div>
  ) : null;
  const links = section.links?.length ? (
    <p className="tg-links">
      {section.links.map((l) => (
        <More key={l.href + l.label} href={l.href}>
          {l.label}
        </More>
      ))}
    </p>
  ) : null;

  const scene = (
    <div
      className={cn("tg-split-s", stack ? "is-wide" : bleed ? "mod-split-s is-bleed" : "is-tray")}
    >
      <div className={cn(section.phoneShot && "max-md:hidden")}>
        <LivePic
          cropped
          shot={shotForLocale(section.shot, site.locale)}
          sizes={stack ? "(max-width: 1279px) 94vw, 1200px" : "(max-width: 767px) 100vw, 820px"}
          theme={theme}
        />
      </div>
      {section.phoneShot ? (
        <div className="md:hidden">
          <LivePic
            cropped
            shot={shotForLocale(section.phoneShot, site.locale)}
            sizes="100vw"
            theme={theme}
          />
        </div>
      ) : null}
    </div>
  );

  if (stack)
    return (
      <Section {...BAND} section={section}>
        <div className="tg-stack-head">
          <div className="flex flex-col items-start gap-5">
            {head}
            {lede}
            {body}
          </div>
          <div className="flex flex-col gap-5">
            {checks}
            {links}
          </div>
        </div>
        {scene}
        {section.figures?.length ? (
          <div className="mod-figs is-three mt-12">
            {section.figures.map((f) => (
              <Figure
                key={f.shot.src}
                figure={f}
                settings={settings}
                sizes="(max-width: 767px) 94vw, 400px"
                theme={theme}
              />
            ))}
          </div>
        ) : null}
      </Section>
    );

  return (
    <Section {...BAND} section={section} className={cn("tg-split", bleed && "is-bleed")}>
      <div className={cn("mod-split-g tg-split-g", section.flip && "is-flip")}>
        <div className={cn("mod-split-t tg-split-t", pain && provides && "has-rule")}>
          {head}
          {pain}
          {provides}
          {lede}
          {body}
          {checks}
          {steps}
          {files}
          {links}
        </div>
        {scene}
      </div>
    </Section>
  );
}

/* --------------------------------------------------------------------------------- list */

export function GrowList({ section, site }: SectionProps<GrowListSection>) {
  const settings = site.settings;
  return (
    <Section {...BAND} className="tg-list" section={section}>
      <div className="tg-list-g">
        <div className="flex flex-col items-start gap-5">
          <GrowLabel settings={settings} status={section.status}>
            {section.eyebrow}
          </GrowLabel>
          <GrowH2 section={section} />
          {section.lede ? <p className="mod-p text-muted">{section.lede}</p> : null}
        </div>
        <ul className="tg-list-tray" {...motion("stagger")}>
          {section.rows.map((r) => (
            <li key={r.title} className="tg-list-row">
              {r.thumb ? (
                <span className="tg-list-thumb">
                  <Pic shot={r.thumb} sizes="96px" />
                </span>
              ) : r.icon ? (
                <Icon className="tg-list-i" name={r.icon} />
              ) : null}
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <b>{r.title}</b>
                {r.body ? <span className="text-muted">{r.body}</span> : null}
              </span>
              {r.tag ? <span className="tg-tag">{r.tag}</span> : null}
              <Chip settings={settings} status={r.status} />
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

/* -------------------------------------------------------------------------------- works */

export function GrowWorks({ section, site }: SectionProps<GrowWorksSection>) {
  const id = sectionId(section);
  return (
    <Section
      {...BAND}
      className="tg-works-band"
      label={section.title}
      section={{ ...section, title: undefined }}
    >
      <div className="tg-works">
        <div>
          <h3 className="tg-works-h" id={`${id}-heading`}>
            {section.title}
          </h3>
          {section.lede ? <p className="ld-small text-muted">{section.lede}</p> : null}
        </div>
        <div className="tg-works-r">
          {/* one row of medium partner tiles (owner round 3, screenshot 366), however many there are */}
          <ul aria-labelledby={`${id}-heading`} className="tg-works-tiles">
            {section.tiles.map((t) => (
              <li key={t.name}>
                <Tile settings={site.settings} tile={t} />
              </li>
            ))}
          </ul>
          {section.note ? <p className="ld-fine text-muted">{section.note}</p> : null}
        </div>
      </div>
    </Section>
  );
}
