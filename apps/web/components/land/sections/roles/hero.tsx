import { ChevronRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";

import { localePath } from "@/lib/i18n/locale";
import { getPage, pathOf, type SolutionHeroSection } from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { Pictogram } from "../../brand/pictogram";
import { Bars, Eyebrow, More, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { withFacts } from "./facts";

/**
 * The trail above a solution page's title: its index page (`/solutions`, by the index page's own
 * title) and the page itself. Nothing is drawn on a page that is not under an index.
 */
async function Crumbs({
  path,
  title,
  locale,
}: {
  path: string;
  title: string;
  locale: SectionProps<SolutionHeroSection>["site"]["locale"];
}) {
  const base = path.split("/")[1];
  if (!base || path === `/${base}`) return null;
  const index = await getPage("page", base, locale);
  if (!index) return null;
  return (
    <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
      <li>
        <Link
          className="rounded-(--radius) text-muted transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:opacity-80"
          href={localePath(pathOf(index), locale)}
        >
          {index.title}
        </Link>
      </li>
      <li aria-hidden="true" className="flex">
        <ChevronRight className="size-3.5 rtl:-scale-x-100" />
      </li>
      <li aria-current="page" className="text-foreground">
        {title}
      </li>
    </ol>
  );
}

/**
 * `solutionHero` — the top of a role or organisation page, on night: the trail back to
 * `/solutions`, eyebrow, the page title with its marked words, a lead, the lines this person gets
 * (an icon each), the actions (an outline button, then quiet links; a `primary` action is the lime
 * one) and small print; on the far side the screen this person works in, or, without a shot, the
 * page's pictogram on a card.
 */
export async function SolutionHero({ section, doc, site }: SectionProps<SolutionHeroSection>) {
  const id = section.anchor ?? section._key;
  const dark = (section.tone ?? "night") === "night";
  const buttons = section.ctas.filter((c) => c.variant !== "tertiary");
  const links = section.ctas.filter((c) => c.variant === "tertiary");
  const phone = section.shot?.frame === "phone" || section.shot?.frame === "android";
  /** A fragment (a card, a panel) is drawn at about its own size, not stretched to a screen's width. */
  const fragment = section.shot?.frame === "detail";
  const narrow = phone || fragment;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-hero pt-(--ld-sec-tight)!", dark && "dark ld-band")}
      id={id}
    >
      <Bars className="abs end-(--ld-gutter) top-12 max-[899px]:hidden" size="lg" />
      <div className="ld-wrap flex flex-col gap-6">
        <Crumbs locale={site.locale} path={pathOf(doc)} title={doc.title} />
        <div
          className={cn(
            "grid items-center gap-(--ld-col-gap)",
            narrow
              ? "min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]"
              : "min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,37.5rem)]",
          )}
        >
          <div className="flex min-w-0 flex-col items-start gap-5">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
              {section.title}
            </Title>
            <p className="ld-lead text-muted">{withFacts(section.body)}</p>
            {section.highlights.length ? (
              <ul className="flex flex-col gap-3">
                {section.highlights.map((h) => (
                  <li key={h.text} className="ld-small flex items-start gap-3">
                    <Icon className="mt-0.5 size-5 shrink-0 text-mark" name={h.icon} />
                    <span>{withFacts(h.text)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {buttons.length || links.length ? (
              <Actions className="items-center">
                {buttons.map((c) => (
                  <Cta
                    key={c.href + c.label}
                    href={c.href}
                    size="lg"
                    variant={c.variant === "primary" ? "primary" : "outline"}
                  >
                    {c.label}
                  </Cta>
                ))}
                {links.map((c) => (
                  <More key={c.href + c.label} href={c.href}>
                    {c.label}
                  </More>
                ))}
              </Actions>
            ) : null}
            {section.note ? <p className="ld-small text-muted">{withFacts(section.note)}</p> : null}
          </div>
          {section.shot ? (
            <div
              className={cn(
                "min-w-0",
                phone && "mx-auto w-full max-w-[20rem]",
                fragment && "mx-auto w-full max-w-[24rem]",
              )}
            >
              <Shot
                priority
                shot={section.shot}
                sizes={narrow ? "384px" : "(max-width: 899px) 92vw, 600px"}
                words={site.settings.land.status}
              />
            </div>
          ) : (
            <div className="ld-feat mx-auto w-full max-w-[26rem] gap-5! p-8!">
              <span className="flex items-center gap-4">
                <span
                  aria-hidden="true"
                  className="flex size-20 shrink-0 items-center justify-center rounded-(--radius-lg) bg-accent-soft text-accent-soft-foreground"
                >
                  <Pictogram name={section.pictogram} size={48} />
                </span>
                <span className="ld-h3">{section.cardLabel}</span>
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
