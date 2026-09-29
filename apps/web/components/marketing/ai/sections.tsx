/**
 * `_type → component` map for Academorix Intelligence (AI, coming soon). Server components;
 * animation and interactive mockups live in client islands beside this file.
 */
import { ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";
import type { ComponentType, ReactNode } from "react";

import type {
  AiEngineSection,
  AiPrinciplesSection,
  AiSection,
  AiTeaserSection,
  AiWaitlistSection,
  AssistantKey,
  AssistantShowcaseSection,
  SectionBase,
} from "@/lib/marketing/content";

import { Badge } from "../badge";
import { Display, Eyebrow } from "../display";
import { Icon } from "../icon";
import { MarkedTitle, SectionShell, cardCls, textLinkCls } from "../sections/shell";
import type { SectionProps, SectionRenderers } from "../sections/types";
import { EngineDiagram } from "./engine-diagram";
import { AthleteMockup } from "./mockups/athlete";
import { CoachMockup } from "./mockups/coach";
import { OwnerMockup } from "./mockups/owner";
import { ParentMockup } from "./mockups/parent";
import { VideoMockup } from "./mockups/video";
import { WaitlistForm } from "./waitlist-form";

const TONE = {
  default: "",
  muted: "bg-surface-secondary/60",
  night: "dark bg-background text-foreground",
} as const;

/** Section frame for sections that lay out their own header (two-column layouts). */
function Frame({
  section,
  children,
  className,
}: {
  section: SectionBase;
  children: ReactNode;
  className?: string;
}) {
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn(
        "scroll-mt-20 overflow-hidden px-4 py-16 sm:px-6 md:py-[72px] lg:px-10",
        TONE[section.tone ?? "default"],
        className,
      )}
      id={id}
    >
      <div className="mx-auto max-w-7xl">{children}</div>
    </section>
  );
}

function AiEngine({ section, site }: SectionProps<AiEngineSection>) {
  return (
    <SectionShell section={section}>
      <EngineDiagram labels={site.settings.labels.common} section={section} />
    </SectionShell>
  );
}

const MOCKUPS: Record<AssistantKey, ComponentType> = {
  coach: CoachMockup,
  owner: OwnerMockup,
  athlete: AthleteMockup,
  parent: ParentMockup,
  video: VideoMockup,
};

function AssistantShowcase({ section, site }: SectionProps<AssistantShowcaseSection>) {
  const id = section.anchor ?? section._key;
  const Mockup = MOCKUPS[section.assistant];
  const mockupFirst = section.mockupSide === "start";
  return (
    <Frame section={section}>
      <div className="grid items-start gap-10 lg:grid-cols-2 lg:gap-16">
        <div className={cn("flex flex-col gap-6", mockupFirst && "lg:order-2")}>
          <header className="flex flex-col gap-3">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">{section.name}</span>
              <span className="text-muted">· {section.audience}</span>
              <Badge>{section.badge}</Badge>
            </p>
            <Display id={`${id}-heading`}>
              <MarkedTitle mark={section.titleMark} title={section.title ?? section.name} />
            </Display>
            <p className="type-body-lg max-w-[60ch] text-muted">{section.summary}</p>
          </header>
          <ul className="grid gap-4 sm:grid-cols-2">
            {section.capabilities.map((c) => (
              <li key={c.title} className="flex gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
                  <Icon className="size-4" name={c.icon} />
                </span>
                <div className="flex flex-col gap-0.5">
                  <h3 className="font-semibold">{c.title}</h3>
                  <p className="text-sm text-muted">{c.body}</p>
                </div>
              </li>
            ))}
          </ul>
          {section.guardrails?.length ? (
            <ul
              aria-label={site.settings.labels.common.guardrails}
              className="flex flex-col gap-2 border-t border-separator pt-4"
            >
              {section.guardrails.map((g) => (
                <li key={g} className="flex items-start gap-2 text-sm">
                  <Icon className="mt-0.5 size-4 shrink-0 text-mark" name="shield" />
                  {g}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <figure className={cn("flex flex-col gap-3", mockupFirst && "lg:order-1")}>
          <Mockup />
          <figcaption className="type-caption text-muted">{section.caption}</figcaption>
        </figure>
      </div>
    </Frame>
  );
}

function AiPrinciples({ section }: SectionProps<AiPrinciplesSection>) {
  return (
    <SectionShell section={section}>
      <ol className="grid gap-px overflow-hidden rounded-[6px] bg-separator sm:grid-cols-2 lg:grid-cols-3">
        {section.items.map((p, i) => (
          <li key={p.title} className="flex flex-col gap-3 bg-background p-6">
            <div className="flex items-center justify-between">
              <span className="flex size-10 items-center justify-center rounded-(--radius) bg-surface text-mark">
                <Icon className="size-5" name={p.icon} />
              </span>
              <span
                aria-hidden
                className="font-display text-3xl font-black text-muted/50 italic tabular-nums"
              >
                {String(i + 1).padStart(2, "0")}
              </span>
            </div>
            <h3 className="type-h3">{p.title}</h3>
            <p className="text-sm text-muted">{p.body}</p>
          </li>
        ))}
      </ol>
    </SectionShell>
  );
}

function AiWaitlist({ section, site }: SectionProps<AiWaitlistSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Frame section={section}>
      <div className="grid items-start gap-10 lg:grid-cols-[1fr_1.3fr] lg:gap-16">
        <header className="flex flex-col gap-4 lg:sticky lg:top-24">
          <div className="flex flex-wrap items-center gap-3">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Badge>{site.settings.labels.common.comingSoon}</Badge>
          </div>
          <Display id={`${id}-heading`}>
            <MarkedTitle mark={section.titleMark} title={section.title} />
          </Display>
          <p className="type-body-lg text-muted">{section.body}</p>
          <ul className="flex flex-col gap-2">
            {section.points.map((p) => (
              <li key={p} className="flex items-start gap-2 text-sm">
                <Icon className="mt-0.5 size-4 shrink-0 text-mark" name="check" />
                {p}
              </li>
            ))}
          </ul>
        </header>
        <WaitlistForm copy={site.settings.forms} section={section} />
      </div>
    </Frame>
  );
}

/** Compact home-page teaser: one card, four small assistant tiles, a link to `/ai`. */
function AiTeaser({ section }: SectionProps<AiTeaserSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn(
        "scroll-mt-20 px-4 py-12 sm:px-6 md:py-16 lg:px-10",
        TONE[section.tone ?? "default"],
      )}
      id={id}
    >
      <div
        className={cn(
          cardCls,
          "mx-auto grid max-w-7xl gap-8 p-6 md:p-8 lg:grid-cols-[1fr_1.4fr] lg:items-center lg:gap-12",
        )}
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="new">{section.badge}</Badge>
            <Badge>{section.status}</Badge>
            {section.eyebrow ? <Eyebrow className="ms-1">{section.eyebrow}</Eyebrow> : null}
          </div>
          <Display id={`${id}-heading`} size="title">
            <MarkedTitle mark={section.titleMark} title={section.title} />
          </Display>
          <p className="text-muted">{section.summary}</p>
          <p>
            <Link className={textLinkCls} href={section.link.href}>
              {section.link.label} <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Link>
          </p>
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:gap-3">
          {section.assistants.map((a) => (
            <li
              key={a.name}
              className="flex flex-col gap-2 rounded-(--radius) border border-separator p-3 sm:p-4"
            >
              <Icon className="size-5 text-mark" name={a.icon} />
              <span className="text-sm font-semibold">{a.name}</span>
              <span className="text-xs text-muted">{a.line}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export const AI_SECTIONS: SectionRenderers<AiSection> = {
  aiEngine: AiEngine,
  assistantShowcase: AssistantShowcase,
  aiPrinciples: AiPrinciples,
  aiWaitlist: AiWaitlist,
  aiTeaser: AiTeaser,
};
