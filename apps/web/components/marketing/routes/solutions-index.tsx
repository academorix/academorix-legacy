import { ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { Metadata } from "next";
import Link from "next/link";

import { CtaLink } from "@/components/marketing/cta-link";
import { Display, Eyebrow } from "@/components/marketing/display";
import { Pictogram } from "@/components/marketing/pictogram";
import { cardCls } from "@/components/marketing/sections/shell";
import { SpeedBar } from "@/components/marketing/speed-bar";
import { TranslationNotice } from "@/components/site/translation-notice";
import { DEFAULT_LOCALE, localePath, type Locale } from "@/lib/i18n/locale";
import { getAll, pathOf, type SolutionDoc } from "@/lib/marketing/content";
import { languageAlternates } from "@/lib/marketing/seo";
import { absoluteUrl } from "@/lib/marketing/site";

const TITLE = "Solutions by role and organisation";
const DESCRIPTION =
  "Academorix for academy owners, coaches, parents and athletes, and for sports academies, clubs, schools, swim schools, multi-sport centres and gyms.";

export function solutionsIndexMetadata(locale: Locale): Metadata {
  const url = absoluteUrl(localePath("/solutions", locale));
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: url, languages: languageAlternates("/solutions") },
    openGraph: { title: TITLE, description: DESCRIPTION, url, type: "website" },
  };
}

function Group({
  id,
  eyebrow,
  title,
  lede,
  docs,
  large,
  locale,
}: {
  id: string;
  eyebrow: string;
  title: string;
  lede: string;
  docs: SolutionDoc[];
  large?: boolean;
  locale: Locale;
}) {
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn(
        "scroll-mt-20 px-4 py-16 sm:px-6 md:py-[72px] lg:px-10",
        !large && "bg-surface-secondary/60",
      )}
      id={id}
    >
      <div className="mx-auto max-w-7xl">
        <header className="mb-10 flex max-w-3xl flex-col gap-3">
          <Eyebrow>{eyebrow}</Eyebrow>
          <Display id={`${id}-heading`}>{title}</Display>
          <p className="type-body-lg text-muted">{lede}</p>
        </header>
        <ul
          className={cn(
            "grid gap-4",
            large ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-2 lg:grid-cols-3",
          )}
        >
          {docs.map((d) => (
            <li
              key={d._id}
              className={cn(
                cardCls,
                "group relative flex flex-col gap-4 p-6 transition-shadow hover:shadow-[0_0_0_1.5px_var(--mark)] motion-reduce:transition-none",
              )}
            >
              {d.pictogram ? (
                <span
                  className={cn(
                    "flex items-center justify-center rounded-(--radius)",
                    large
                      ? "size-16 bg-night text-volt"
                      : "size-12 bg-accent-soft text-accent-soft-foreground",
                  )}
                >
                  <Pictogram name={d.pictogram} size={large ? 32 : 24} />
                </span>
              ) : null}
              <h3 className={large ? "type-h1" : "type-h2"}>
                <Link
                  className="after:absolute after:inset-0 focus-visible:outline-none"
                  href={localePath(pathOf(d), locale)}
                >
                  {d.title}
                </Link>
              </h3>
              <p className="text-sm text-muted">{d.summary}</p>
              <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-link">
                <span aria-hidden>Explore</span>
                <ArrowRight
                  aria-hidden
                  className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none rtl:-scale-x-100"
                />
              </span>
              {/* The whole card is the link; a group focus ring keeps it visible for keyboards. */}
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 rounded-[6px] group-has-[a:focus-visible]:outline-2 group-has-[a:focus-visible]:outline-offset-2 group-has-[a:focus-visible]:outline-focus"
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * `/solutions`: the hand-built index of role and organisation pages. Its own copy is English;
 * on another locale the page carries the translation notice.
 */
export async function SolutionsIndexPage({ locale = DEFAULT_LOCALE }: { locale?: Locale }) {
  const all = await getAll("solution", locale);
  const roles = all.filter((d) => d.kind === "role");
  const orgs = all.filter((d) => d.kind === "organisation");
  return (
    <>
      {locale !== DEFAULT_LOCALE ? <TranslationNotice locale={locale} /> : null}
      <section
        aria-labelledby="solutions-heading"
        className="dark overflow-hidden bg-background px-4 pt-14 pb-16 text-foreground sm:px-6 md:pt-20 md:pb-20 lg:px-10"
      >
        <div className="mx-auto flex max-w-7xl flex-col gap-7">
          <Eyebrow>Solutions</Eyebrow>
          <div className="flex gap-4 sm:gap-6">
            <SpeedBar className="w-3 sm:w-5" />
            <Display as="h1" id="solutions-heading" size="xl">
              Built for <span className="text-mark">everyone</span> on the team
            </Display>
          </div>
          <p className="type-body-lg max-w-[60ch] text-muted">
            Start with who you are, or with the kind of organisation you run. Each page shows the
            jobs Academorix takes off your plate, with the screens you&apos;ll use.
          </p>
          <div className="flex flex-wrap gap-3">
            <CtaLink href={localePath("/demo", locale)} size="lg">
              Book a demo
            </CtaLink>
            <CtaLink href="#organisations" size="lg" variant="secondary">
              Browse by organisation
            </CtaLink>
          </div>
        </div>
      </section>
      <Group
        docs={roles}
        eyebrow="By role"
        id="roles"
        large
        locale={locale}
        lede="Owners run the console; coaches, families and athletes use the app."
        title="Find your role"
      />
      <Group
        docs={orgs}
        eyebrow="By organisation"
        id="organisations"
        locale={locale}
        lede="Schools, swim schools and clubs work differently. These pages cover terms, billing, procurement and integrations for each."
        title="Find your organisation"
      />
    </>
  );
}
