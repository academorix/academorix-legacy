/**
 * The home's bands that are words beside one picture, or words over cards: guardian safety, the
 * day at the academy, the owner's charts, the assistant teaser, right to left and the club logos.
 * Server components.
 */
import { Shield } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";

import type {
  AcademyChartsSection,
  AiTeaserSection,
  DayTimelineSection,
  RtlDemoSection,
  SafetyHighlightSection,
  TrustLogosSection,
} from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { AiMark } from "../../brand/ai-mark";
import { Icon } from "../../brand/icon";
import { Checks, Eyebrow, More, Picto, Rule, Section, Status, Title } from "../../kit/base";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";

/** A leading "✦ " the earlier AI badge carried; the AI mark is drawn instead. */
const stripSparkle = (s: string) => s.replace(/^\s*✦\s*/u, "");

/**
 * `safetyHighlight` — guardian safety on night in both themes: the promise, three points, the line
 * that safety is in every plan, and the family app's pickup code beside them.
 */
export function SafetyHighlight({ section, site }: SectionProps<SafetyHighlightSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} tone={section.tone ?? "night"}>
      <div className={cn(section.shot && "ld-frow")}>
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title ?? ""}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          <ul className="flex w-full flex-col gap-5">
            {section.points.map((p) => (
              <li key={p.title} className="flex flex-col gap-1.5">
                <span className="flex items-center gap-3">
                  <Picto icon={p.icon} size="sm" />
                  <h3 className="ld-h4">{p.title}</h3>
                </span>
                <p className="ld-small text-muted">{p.body}</p>
              </li>
            ))}
          </ul>
          {section.note ? (
            <p className="flex items-start gap-2 text-[14px] text-muted">
              <Shield aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-mark" />
              {section.note}
            </p>
          ) : null}
          <More href={section.link.href}>{section.link.label}</More>
        </div>
        {section.shot ? (
          <Shot shot={section.shot} sizes="300px" words={site.settings.land.status} />
        ) : null}
      </div>
    </Section>
  );
}

/**
 * `dayTimeline` — one child through one day: a step per time, each with its pictogram, who acts
 * and where. Six columns on a wide screen; a row to swipe through on a phone.
 */
export function DayTimeline({ section }: SectionProps<DayTimelineSection>) {
  return (
    <Section section={section} tight>
      <ol aria-label={section.title} className="home-timeline" tabIndex={0}>
        {section.steps.map((s) => (
          <li key={s.key} className="home-step">
            <Rule className="h-1.5! w-8!" />
            <span className="ld-h2 tabular-nums" dir="ltr">
              {s.time}
            </span>
            <span className="flex items-start gap-2.5">
              <Picto pictogram={s.pictogram} size="sm" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <h3 className="ld-h4">{s.title}</h3>
                <span className="text-[13px] text-muted">{s.who}</span>
              </span>
            </span>
            <p className="ld-small text-muted">{s.body}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

/**
 * `academyCharts` — the owner's two charts as a shot on the reading-start side, the words on the
 * other. The `note` (sample records, your console shows your own) is the shot's caption.
 */
export function AcademyCharts({ section, site }: SectionProps<AcademyChartsSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} tone={section.tone} tight>
      <div className={cn(section.shot && "ld-frow flip")}>
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
            {section.title ?? ""}
          </Title>
          {section.lede ? <p className="ld-body text-muted">{section.lede}</p> : null}
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
          {section.shot ? null : <p className="ld-fine">{section.note}</p>}
        </div>
        {section.shot ? (
          <Shot
            shot={{ ...section.shot, caption: section.shot.caption ?? section.note }}
            sizes="(max-width: 899px) 92vw, 640px"
            words={site.settings.land.status}
          />
        ) : null}
      </div>
    </Section>
  );
}

/**
 * `aiTeaser` — Academorix AI on the home: the AI mark with the eyebrow, the Beta chip and "On every
 * plan", one card per person it helps, the promises it keeps, and the way to /ai.
 */
export function AiTeaser({ section }: SectionProps<AiTeaserSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} tone={section.tone} tight>
      <header className="ld-head">
        <div className="flex flex-wrap items-center gap-3">
          {section.eyebrow ? (
            <Eyebrow>
              <AiMark className="h-3 w-5 text-(--ai-ink)" />
              {section.eyebrow}
            </Eyebrow>
          ) : null}
          <Status kind="beta">{stripSparkle(section.badge)}</Status>
          <Status kind="sample">{section.status}</Status>
        </div>
        <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
          {section.title}
        </Title>
        <p className="ld-lead text-muted">{section.summary}</p>
      </header>
      <ul className="ld-fgrid c4">
        {section.assistants.map((a) => (
          <li key={a.name} className="ld-feat">
            <Picto icon={a.icon} />
            <h3 className="ld-h3">{a.name}</h3>
            <p className="ld-small">{a.line}</p>
          </li>
        ))}
      </ul>
      <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-3">
        {section.promises?.length ? (
          <ul className="flex flex-wrap gap-x-8 gap-y-3">
            {section.promises.map((p) => (
              <li key={p.text} className="flex items-start gap-2 text-[14px] text-muted">
                {p.icon ? (
                  <Icon className="mt-0.5 size-4 shrink-0 text-mark" name={p.icon} />
                ) : null}
                {p.text}
              </li>
            ))}
          </ul>
        ) : null}
        <More className="ms-auto max-md:ms-0" href={section.link.href}>
          {section.link.label}
        </More>
      </div>
    </Section>
  );
}

/** `rtlDemo` — right to left: the words and checks beside a console screen in Arabic. */
export function RtlDemo({ section, site }: SectionProps<RtlDemoSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} tone={section.tone} tight>
      <div className={cn(section.shot && "ld-frow")}>
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
            {section.title ?? ""}
          </Title>
          {section.lede ? <p className="ld-body text-muted">{section.lede}</p> : null}
          <Checks items={section.points} />
        </div>
        {section.shot ? (
          <Shot
            shot={section.shot}
            sizes="(max-width: 899px) 92vw, 640px"
            words={site.settings.land.status}
          />
        ) : null}
      </div>
    </Section>
  );
}

/**
 * `trustLogos` — academies and clubs that use Academorix. Only a logo with an image and
 * `permissionConfirmed` renders; with none, the section renders nothing at all. Owner decision
 * (15 Nov): no customer logo strip at launch, so the section stays in the document, hidden.
 */
const LOGO_STRIP_AT_LAUNCH: boolean = false;

export function TrustLogos({ section }: SectionProps<TrustLogosSection>) {
  const logos = (section.logos ?? []).filter((l) => l.permissionConfirmed && l.logo?.asset);
  if (!LOGO_STRIP_AT_LAUNCH || !logos.length) return null;
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} tight>
      {section.eyebrow ? <Eyebrow className="mb-6">{section.eyebrow}</Eyebrow> : null}
      <ul className="ld-logos">
        {logos.map((l) => {
          const img = (
            <Image
              alt={l.logo?.alt || l.name}
              className="h-10 w-auto"
              height={80}
              loader={sanityLoader}
              sizes="200px"
              src={urlFor(l.logo!).url()}
              width={200}
            />
          );
          return (
            <li key={l.name} className="ld-logo bg-surface">
              {l.href ? (
                <a
                  className="rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  href={l.href}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {img}
                </a>
              ) : (
                img
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
