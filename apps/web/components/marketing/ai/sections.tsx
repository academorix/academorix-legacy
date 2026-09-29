/**
 * `_type → component` map for the Academorix Engine (AI, coming soon). Server components; the
 * scroll-driven engine and the waitlist form are client islands beside this file.
 */
import { ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";
import type { ReactNode } from "react";

import type {
  AiEngineSection,
  AiSection,
  AiTeaserSection,
  AiWaitlistSection,
  SectionBase,
} from "@/lib/marketing/content";
import { LOCALE_META } from "@/lib/i18n/locale";

import { Badge } from "../badge";
import { CtaLink } from "../cta-link";
import { Display, Eyebrow } from "../display";
import { Icon } from "../icon";
import { JsonLd } from "../json-ld";
import { MarkedTitle, TONE, cardCls, textLinkCls } from "../sections/shell";
import type { SectionProps, SectionRenderers } from "../sections/types";
import { SportPattern } from "../sport-pattern";
import { EngineSection } from "./engine-section";
import { WaitlistForm } from "./waitlist-form";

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

/** The whole `/ai` body: hero, the eight-phase engine, and the "data out" cards. */
function AiEngine({ section, site }: SectionProps<AiEngineSection>) {
  const id = section.anchor ?? section._key;
  const rtl = LOCALE_META[site.locale].dir === "rtl";
  const heading = (text: string, mark: string | undefined, hid: string) => (
    <Display id={hid}>
      <MarkedTitle mark={mark} title={text} />
    </Display>
  );
  return (
    <div className={cn(TONE[section.tone ?? "default"])}>
      {/* Hero */}
      <section
        aria-labelledby={`${id}-heading`}
        className="relative overflow-hidden px-4 pt-14 pb-16 sm:px-6 md:pt-24 md:pb-24 lg:px-10"
        id={id}
      >
        <SportPattern className="absolute inset-0 size-full text-foreground/[0.06]" kind="grid" />
        <div className="relative mx-auto flex max-w-5xl flex-col items-start gap-7">
          <p className="inline-flex items-center gap-2 rounded-(--radius) border border-separator px-2.5 py-1 font-mono text-[11px] tracking-[0.12em] text-muted uppercase">
            <span aria-hidden className="size-1.5 rounded-full bg-volt" />
            {section.specBadge}
          </p>
          <Display as="h1" id={`${id}-heading`} size="xl">
            <MarkedTitle mark={section.titleMark} title={section.title} />
          </Display>
          {section.lede ? (
            <p className="type-body-lg max-w-[62ch] text-muted">{section.lede}</p>
          ) : null}
          {section.ctas.length ? (
            <div className="flex flex-wrap gap-3">
              {section.ctas.map((c) => (
                <CtaLink
                  key={c.href + c.label}
                  href={c.href}
                  size="lg"
                  variant={c.variant ?? "primary"}
                >
                  {c.label}
                </CtaLink>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {/* Engine */}
      <section
        aria-labelledby={`${section.engineAnchor}-heading`}
        className="scroll-mt-20 border-t border-separator px-4 py-16 sm:px-6 md:py-[72px] lg:px-10"
        id={section.engineAnchor}
      >
        <div className="mx-auto max-w-7xl">
          <header className="mb-10 flex max-w-3xl flex-col gap-3 md:mb-12">
            <Eyebrow>{section.engineEyebrow}</Eyebrow>
            {heading(
              section.engineTitle,
              section.engineTitleMark,
              `${section.engineAnchor}-heading`,
            )}
            {section.engineLede ? (
              <p className="type-body-lg max-w-[72ch] text-muted">{section.engineLede}</p>
            ) : null}
          </header>
          <EngineSection rtl={rtl} section={section} />
        </div>
      </section>

      {/* Data out */}
      <section
        aria-labelledby={`${section.outputsAnchor}-heading`}
        className="scroll-mt-20 border-t border-separator px-4 py-16 sm:px-6 md:py-[72px] lg:px-10"
        id={section.outputsAnchor}
      >
        <div className="mx-auto max-w-7xl">
          <header className="mb-10 flex max-w-3xl flex-col gap-3 md:mb-12">
            <Eyebrow>{section.outputsEyebrow}</Eyebrow>
            {heading(
              section.outputsTitle,
              section.outputsTitleMark,
              `${section.outputsAnchor}-heading`,
            )}
            {section.outputsLede ? (
              <p className="type-body-lg max-w-[72ch] text-muted">{section.outputsLede}</p>
            ) : null}
          </header>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {section.outputs.map((o) => (
              <li key={o.title} className={cn(cardCls, "flex flex-col gap-3 p-6")}>
                <div className="flex items-start justify-between gap-3">
                  <span className="flex size-10 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
                    <Icon className="size-5" name={o.icon} />
                  </span>
                  <Badge>{o.badge}</Badge>
                </div>
                <h3 className="type-h3">{o.title}</h3>
                <p className="text-sm text-muted">{o.body}</p>
              </li>
            ))}
          </ul>
          <p className="type-caption mt-6 text-muted">{section.note}</p>
        </div>
      </section>

      {section.faqs.length ? (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: section.faqs.map((i) => ({
              "@type": "Question",
              name: i.q,
              acceptedAnswer: { "@type": "Answer", text: i.a },
            })),
          }}
        />
      ) : null}
    </div>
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
  aiWaitlist: AiWaitlist,
  aiTeaser: AiTeaser,
};
