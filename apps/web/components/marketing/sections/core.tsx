import {
  ArrowDownToLine,
  ArrowRight,
  CircleCheck,
  CircleMinus,
  CircleXmark,
  LogoLinux,
  LogoMacos,
  LogoWindows,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";

import type {
  AppBetaSection,
  AppDownloadsSection,
  AnchorNavSection,
  AppShowcaseSection,
  AudienceGridSection,
  ComparisonCell,
  ComparisonSection,
  CoreSection,
  CtaSection,
  DemoBookingSection,
  DesktopDownloadsSection,
  FactsSection,
  FaqSection,
  FeatureGridSection,
  HeroSection,
  LinkGridSection,
  PricingTeaserSection,
  ProseSection,
  StatsSection,
  TableSection,
  TestimonialsSection,
} from "@/lib/marketing/content";

import { BetaForm } from "../ai/beta-form";
import { AppDownloads, type PlatformAction } from "../app-downloads";
import { Badge } from "../badge";
import { CtaLink } from "../cta-link";
import { DemoForm } from "../demo-form";
import { Display, Eyebrow } from "../display";
import { Faq } from "../faq";
import { Icon } from "../icon";
import { JsonLd } from "../json-ld";
import { AthleteScreen, CoachScreen, FamilyScreen, Phone } from "../phone";
import { PhoneCarousel } from "../phone-carousel";
import { Pictogram } from "../pictogram";
import { PlanFromPrice } from "../preferences/plan-price";
import { TrialBand } from "../pricing/trial-band";
import { SpeedBar } from "../speed-bar";
import { SportPattern } from "../sport-pattern";
import { StoreBadges } from "../store-badges";
import { SmartLink } from "../smart-link";
import { MarkedTitle, SectionShell, TONE, cardCls, textLinkCls } from "./shell";
import type { SectionProps, SectionRenderers } from "./types";
import { fill } from "@/lib/marketing/copy";
import { getDesktopRelease, getDownloadLinks } from "@/lib/marketing/desktop-release";
import { faqLd } from "@/lib/marketing/ld";
import { STORE_URLS } from "@/lib/marketing/site";

const COLS: Record<2 | 3 | 4, string> = {
  2: "md:grid-cols-2",
  3: "md:grid-cols-2 lg:grid-cols-3",
  4: "sm:grid-cols-2 xl:grid-cols-4",
};

function Hero({ section, site }: SectionProps<HeroSection>) {
  const id = section.anchor ?? section._key;
  const visual = section.visual ?? (section.pictogram ? "pictogram" : "none");
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn(
        "relative overflow-hidden px-4 pt-14 pb-16 sm:px-6 md:pt-20 md:pb-24 lg:px-10",
        section.tone === "default" ? "" : "dark bg-background text-foreground",
      )}
      id={id}
    >
      {section.pattern ? (
        <SportPattern
          className="absolute inset-0 size-full text-foreground/[0.07]"
          kind={section.pattern}
        />
      ) : null}
      <div
        className={cn(
          "relative mx-auto grid max-w-7xl items-center gap-12",
          visual !== "none" && "lg:grid-cols-[1.25fr_1fr]",
        )}
      >
        <div className="flex flex-col gap-7">
          <div className="flex flex-wrap items-center gap-3">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            {section.badge ? <Badge tone="new">{section.badge}</Badge> : null}
          </div>
          <div className="flex gap-4 sm:gap-6">
            <SpeedBar className="w-3 sm:w-5" />
            <Display as="h1" id={`${id}-heading`} size="xl">
              <MarkedTitle mark={section.titleMark} title={section.title} />
            </Display>
          </div>
          <p className="type-body-lg max-w-[60ch] text-muted">{section.body}</p>
          {section.ctas?.length ? (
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
          {section.bullets?.length ? (
            <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
              {section.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          ) : null}
        </div>
        {visual === "pictogram" && section.pictogram ? (
          <div className="relative mx-auto flex aspect-square w-full max-w-[360px] items-center justify-center rounded-[6px] bg-surface text-mark shadow-(--surface-shadow)">
            {section.pattern ? (
              <SportPattern
                className="absolute inset-4 text-foreground/15"
                kind={section.pattern}
              />
            ) : null}
            <Pictogram className="relative size-40" name={section.pictogram} size={160} />
          </div>
        ) : null}
        {visual === "phoneCoach" || visual === "phoneFamily" || visual === "phoneAthlete" ? (
          <div className="relative flex justify-center lg:justify-end">
            <Phone
              className="light rotate-[-3deg] max-[400px]:w-[240px]"
              label={site.settings.labels.common.appScreen}
            >
              {visual === "phoneCoach" ? (
                <CoachScreen />
              ) : visual === "phoneFamily" ? (
                <FamilyScreen />
              ) : (
                <AthleteScreen />
              )}
            </Phone>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Facts({ section, site }: SectionProps<FactsSection>) {
  return (
    <section
      aria-label={section.title ?? site.settings.labels.common.atAGlance}
      className="border-b border-separator px-4 py-10 sm:px-6 lg:px-10"
      id={section.anchor}
    >
      <dl className="mx-auto grid max-w-7xl grid-cols-2 gap-8 lg:grid-cols-4">
        {section.items.map((f) => (
          <div key={f.label} className="flex flex-col gap-2">
            <dt className="order-2 text-sm text-muted">{f.label}</dt>
            <dd className="order-1 font-display text-[56px] leading-[0.85] font-black italic tabular-nums">
              {f.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function FeatureGrid({ section }: SectionProps<FeatureGridSection>) {
  return (
    <SectionShell section={section}>
      <ul className={cn("grid gap-4", COLS[section.columns ?? 3])}>
        {section.items.map((f) => (
          <li key={f.title} className={cn(cardCls, "relative flex flex-col gap-3 p-6")}>
            <div className="flex items-start justify-between gap-3">
              <span className="flex size-10 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
                {f.pictogram ? (
                  <Pictogram name={f.pictogram} size={20} />
                ) : f.icon ? (
                  <Icon className="size-5" name={f.icon} />
                ) : null}
              </span>
              {f.badge ? <Badge>{f.badge}</Badge> : null}
            </div>
            <h3 className="type-h3">
              {f.href ? (
                <Link
                  className="after:absolute after:inset-0 hover:underline focus-visible:outline-none"
                  href={f.href}
                >
                  {f.title}
                </Link>
              ) : (
                f.title
              )}
            </h3>
            <p className="text-sm text-muted">{f.body}</p>
          </li>
        ))}
      </ul>
      {section.link ? (
        <p className="mt-8">
          <Link className={textLinkCls} href={section.link.href}>
            {section.link.label} <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Link>
        </p>
      ) : null}
    </SectionShell>
  );
}

function AudienceGrid({ section }: SectionProps<AudienceGridSection>) {
  return (
    <SectionShell section={section}>
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {section.items.map((a) => (
          <li key={a.who} className={cn(cardCls, "group relative flex flex-col gap-4 p-6")}>
            <div className="flex items-center justify-between">
              <span className="flex size-10 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
                <Icon className="size-5" name={a.icon} />
              </span>
              <span className="type-caption text-muted">{a.where}</span>
            </div>
            <div>
              <p className="type-label text-mark">{a.who}</p>
              <h3 className="type-h2 mt-1">
                <Link
                  className="after:absolute after:inset-0 focus-visible:outline-none group-hover:underline"
                  href={a.href}
                >
                  {a.headline}
                </Link>
              </h3>
            </div>
            <ul className="flex flex-col gap-2 text-sm text-muted">
              {a.points.map((p) => (
                <li key={p} className="flex gap-2">
                  <span
                    aria-hidden
                    className="mt-2 h-1 w-2.5 shrink-0 bg-mark [transform:skewX(var(--lean))]"
                  />
                  {p}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </SectionShell>
  );
}

function FaqBlock({ section }: SectionProps<FaqSection>) {
  return (
    <SectionShell section={section}>
      <Faq items={section.items} />
      {section.structuredData ? <JsonLd data={faqLd(section.items)} /> : null}
    </SectionShell>
  );
}

/** Closing band on a volt field — ink on volt in both themes, with the graphite keyline. */
function CtaBand({ section }: SectionProps<CtaSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="px-4 py-16 sm:px-6 md:py-[72px] lg:px-10"
      id={id}
    >
      <div className="relative isolate mx-auto flex max-w-7xl flex-col gap-6 overflow-hidden rounded-[6px] bg-volt p-8 text-ink shadow-[0_0_0_1.5px_var(--graphite)] md:flex-row md:items-end md:justify-between md:p-14">
        {/* Brand tick rows in volt ink, fading from the end edge behind the actions. */}
        <div
          aria-hidden
          className="brand-pattern-tick-rows brand-pattern-on-volt brand-pattern-fade-end pointer-events-none absolute inset-0 -z-10"
        />
        <div className="flex max-w-2xl flex-col gap-4">
          <Display className="text-ink" id={`${id}-heading`}>
            {section.title}
          </Display>
          <p className="type-body-lg text-ink/80">{section.body}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <CtaLink
            className="shadow-none [--button-bg-hover:var(--graphite)] [--button-bg-pressed:var(--graphite)] [--button-bg:var(--ink)] [--button-fg:var(--chalk)] focus-visible:outline-ink"
            href={section.primary.href}
            size="lg"
          >
            {section.primary.label}
          </CtaLink>
          {section.secondary ? (
            <CtaLink
              className="border-ink [--button-bg-hover:oklch(0.135_0.006_125/0.1)] [--button-fg:var(--ink)] focus-visible:outline-ink"
              href={section.secondary.href}
              size="lg"
              variant="outline"
            >
              {section.secondary.label}
            </CtaLink>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function Prose({ section }: SectionProps<ProseSection>) {
  // Block headings sit under the section title when there is one, else directly under the h1.
  const Heading = section.title ? "h3" : "h2";
  const toc = section.tocLabel
    ? section.blocks.filter((b): b is typeof b & { anchor: string; heading: string } =>
        Boolean(b.anchor && b.heading),
      )
    : [];
  return (
    <SectionShell section={section}>
      <div
        className={cn(
          "flex flex-col gap-10",
          toc.length ? "lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start lg:gap-12" : "",
        )}
      >
        {toc.length ? (
          <nav
            aria-label={section.tocLabel}
            className={cn(
              cardCls,
              "p-5 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto",
            )}
          >
            <p className="type-caption mb-3 font-semibold text-foreground">{section.tocLabel}</p>
            <ol className="flex flex-col gap-2 text-sm">
              {toc.map((b) => (
                <li key={b.anchor}>
                  <a
                    className="text-muted underline-offset-4 hover:text-foreground hover:underline"
                    href={`#${b.anchor}`}
                  >
                    {b.heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <div className="flex max-w-3xl min-w-0 flex-col gap-10">
          {section.blocks.map((b, i) => (
            <div
              key={b.anchor ?? b.heading ?? i}
              className={cn(
                "flex flex-col gap-3",
                b.anchor ? "scroll-mt-24" : "",
                b.boxed ? cn(cardCls, "border-s-4 border-s-mark p-6") : "",
              )}
              id={b.anchor}
            >
              {b.heading ? <Heading className="type-h2">{b.heading}</Heading> : null}
              {b.paragraphs.map((p) => (
                <p key={p} className="type-body max-w-[72ch] text-muted">
                  {p}
                </p>
              ))}
              {b.bullets?.length ? (
                <ul className="flex flex-col gap-2 text-muted">
                  {b.bullets.map((x) => (
                    <li key={x} className="flex gap-2">
                      <span
                        aria-hidden
                        className="mt-2.5 h-1 w-2.5 shrink-0 bg-mark [transform:skewX(var(--lean))]"
                      />
                      {x}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </SectionShell>
  );
}

function LinkGrid({ section }: SectionProps<LinkGridSection>) {
  return (
    <SectionShell section={section}>
      <ul className={cn("grid gap-4", COLS[section.columns ?? 3])}>
        {section.items.map((l) => (
          <li
            key={l.href}
            className={cn(
              cardCls,
              "group relative flex flex-col gap-3 p-6 transition-shadow hover:shadow-[0_0_0_1.5px_var(--mark)]",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              {l.pictogram || l.icon ? (
                <span className="flex size-10 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
                  {l.pictogram ? (
                    <Pictogram name={l.pictogram} size={20} />
                  ) : l.icon ? (
                    <Icon className="size-5" name={l.icon} />
                  ) : null}
                </span>
              ) : null}
              {l.badge ? <Badge tone={l.badge === "New" ? "new" : "soon"}>{l.badge}</Badge> : null}
            </div>
            <h3 className="type-h3">
              <SmartLink
                className="after:absolute after:inset-0 focus-visible:outline-none"
                href={l.href}
              >
                {l.title}
              </SmartLink>
            </h3>
            <p className="text-sm text-muted">{l.body}</p>
            <ArrowRight
              aria-hidden
              className="mt-auto size-4 text-link transition-transform group-hover:translate-x-1 motion-reduce:transition-none rtl:-scale-x-100 rtl:group-hover:-translate-x-1"
            />
          </li>
        ))}
      </ul>
    </SectionShell>
  );
}

function Table({ section }: SectionProps<TableSection>) {
  return (
    <SectionShell section={section}>
      <div className={cn(cardCls, "overflow-x-auto")}>
        <table className="w-full min-w-[560px] text-start text-sm">
          <caption className="sr-only">{section.caption}</caption>
          <thead>
            <tr className="border-b border-separator">
              {section.columns.map((c) => (
                <th key={c} className="type-label px-5 py-3 text-start text-muted" scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {section.rows.map((r) => (
              <tr key={r.join("|")} className="border-b border-separator last:border-0">
                {r.map((cell, i) =>
                  i === 0 ? (
                    <th key={i} className="px-5 py-3 text-start font-semibold" scope="row">
                      {cell}
                    </th>
                  ) : (
                    <td key={i} className="px-5 py-3 text-muted">
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {section.note ? <p className="type-caption mt-3 text-muted">{section.note}</p> : null}
    </SectionShell>
  );
}

function Stats({ section, site }: SectionProps<StatsSection>) {
  return (
    <SectionShell section={section}>
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {section.items.map((s) => (
          <div key={s.label} className={cn(cardCls, "flex flex-col gap-2 p-6")}>
            <dt className="order-2 text-sm text-muted">{s.label}</dt>
            <dd className="order-1 font-display text-[48px] leading-[0.85] font-black italic tabular-nums">
              {s.value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="type-caption mt-3 flex items-center gap-2 text-muted">
        <Badge tone="example">{site.settings.labels.common.example}</Badge>
        {section.note}
      </p>
    </SectionShell>
  );
}

const VERDICT = {
  yes: { Icon: CircleCheck, word: "yes", cls: "text-success" },
  partial: { Icon: CircleMinus, word: "partly", cls: "text-warning" },
  no: { Icon: CircleXmark, word: "no", cls: "text-muted" },
} as const;

function Verdict({
  cell,
  words,
}: {
  cell: ComparisonCell;
  words: Record<"yes" | "partly" | "no", string>;
}) {
  if (typeof cell === "object") return <span className="text-sm">{cell.text}</span>;
  const v = VERDICT[cell];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-semibold", v.cls)}>
      <v.Icon aria-hidden className="size-4" />
      <span className={cell === "no" ? "text-muted" : "text-foreground"}>{words[v.word]}</span>
    </span>
  );
}

function Comparison({ section, site }: SectionProps<ComparisonSection>) {
  return (
    <SectionShell section={section}>
      <div className={cn(cardCls, "overflow-x-auto")}>
        <table className="w-full min-w-[640px] text-sm">
          <caption className="sr-only">{section.title}</caption>
          <thead>
            <tr>
              <th className="px-5 py-4 text-start" scope="col">
                <span className="sr-only">{site.settings.labels.common.capability}</span>
              </th>
              {section.columns.map((c) => (
                <th
                  key={c.key}
                  className={cn(
                    "px-5 py-4 text-start align-bottom",
                    c.highlight && "bg-accent-soft/60",
                  )}
                  scope="col"
                >
                  <span className={cn("type-h3", c.highlight && "text-foreground")}>{c.label}</span>
                  {c.highlight ? (
                    <span
                      aria-hidden
                      className="mt-2 block h-1 w-8 bg-mark [transform:skewX(var(--lean))]"
                    />
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {section.rows.map((r) => (
              <tr key={r.feature} className="border-t border-separator">
                <th className="px-5 py-3 text-start font-medium" scope="row">
                  {r.feature}
                </th>
                {r.values.map((v, i) => (
                  <td
                    key={i}
                    className={cn(
                      "px-5 py-3",
                      section.columns[i]?.highlight && "bg-accent-soft/60",
                    )}
                  >
                    <Verdict cell={v} words={site.settings.labels.common} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {section.note ? <p className="type-caption mt-3 text-muted">{section.note}</p> : null}
    </SectionShell>
  );
}

function Testimonials({ section }: SectionProps<TestimonialsSection>) {
  return (
    <SectionShell section={section}>
      <ul className="grid gap-4 lg:grid-cols-3">
        {section.items.map((q) => (
          <li key={q.quote} className={cn(cardCls, "flex flex-col gap-5 p-6")}>
            <span
              aria-hidden
              className="font-display text-[56px] leading-[0.5] font-black text-mark italic"
            >
              “
            </span>
            <blockquote className="type-body-lg">{q.quote}</blockquote>
            <p className="mt-auto text-sm">
              <span className="font-semibold">{q.name}</span>
              <span className="block text-muted">{q.role}</span>
            </p>
          </li>
        ))}
      </ul>
      {section.note ? <p className="type-caption mt-3 text-muted">{section.note}</p> : null}
    </SectionShell>
  );
}

/** Plan summaries from the pricing document (`site.plans`, loaded through the loader). */
function PricingTeaser({ section, site }: SectionProps<PricingTeaserSection>) {
  // The plans in one row (the most popular one highlighted); the free trial as a band below.
  return (
    <SectionShell section={section}>
      <ul
        className={cn(
          "grid gap-4 sm:grid-cols-2",
          site.plans.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-5",
        )}
      >
        {site.plans.map((p) => (
          <li
            key={p.id}
            className={cn(
              "flex flex-col gap-2 rounded-[6px] bg-surface p-6",
              p.featured ? "shadow-[0_0_0_1.5px_var(--mark)]" : "shadow-(--surface-shadow)",
            )}
          >
            <h3 className="type-title italic">{p.name}</h3>
            <p className="text-sm text-muted">{p.limits}</p>
            <p className="type-data mt-2 text-lg">
              <PlanFromPrice fromPrice={p.fromPrice} monthly={p.monthly} />
            </p>
          </li>
        ))}
      </ul>
      {site.trialBand ? <TrialBand band={site.trialBand} className="mt-4" /> : null}
      {site.priceNote ? <p className="type-caption mt-3 text-muted">{site.priceNote}</p> : null}
      <p className="mt-8">
        <Link className={textLinkCls} href={section.link.href}>
          {section.link.label} <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Link>
      </p>
    </SectionShell>
  );
}

const SCREENS = { coach: CoachScreen, family: FamilyScreen, athlete: AthleteScreen } as const;

/** Phone showcase: slide titles, captions and screen descriptions are content; the screens are coded. */
function AppShowcase({ section, site }: SectionProps<AppShowcaseSection>) {
  const { common, store } = site.settings.labels;
  return (
    <SectionShell
      headerAside={<StoreBadges labels={store} locale={site.locale} />}
      section={{ ...section, tone: section.tone ?? "night" }}
    >
      <PhoneCarousel
        label={section.carouselLabel ?? common.appScreens}
        slides={(section.slides ?? []).map((p) => {
          const Screen = SCREENS[p.persona];
          return {
            key: p.persona,
            title: p.title,
            caption: p.caption,
            phone: (
              <Phone
                className="light w-full max-w-[260px]"
                label={fill(common.appScreenPrefix, { screen: p.screenLabel })}
              >
                <Screen />
              </Phone>
            ),
          };
        })}
      />
    </SectionShell>
  );
}

const chipCls =
  "inline-flex h-9 items-center rounded-full border border-border px-4 text-sm font-medium hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

function AnchorNav({ section }: SectionProps<AnchorNavSection>) {
  return (
    <div className={cn("px-4 pb-12 sm:px-6 md:pb-16 lg:px-10", TONE[section.tone ?? "night"])}>
      <nav aria-label={section.label} className="mx-auto max-w-7xl">
        <ul className="flex flex-wrap gap-2">
          {section.items.map((l) => (
            <li key={l.href}>
              <a className={chipCls} href={l.href}>
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function DemoBooking({ section, site }: SectionProps<DemoBookingSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="px-4 py-14 sm:px-6 md:py-20 lg:px-10"
      id={id}
    >
      <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[1fr_1.35fr]">
        <div className="flex flex-col gap-6">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <div className="flex gap-4">
            <SpeedBar className="w-2.5 sm:w-3.5" />
            <Display as="h1" id={`${id}-heading`}>
              <MarkedTitle mark={section.titleMark} title={section.title} />
            </Display>
          </div>
          <p className="type-body-lg text-muted">{section.body}</p>
          <h2 className="type-label mt-4 text-foreground">{section.expectTitle}</h2>
          <ul className="flex flex-col gap-3">
            {section.expect.map((e) => (
              <li key={e} className="flex gap-3">
                <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-mark" />
                <span className="type-body">{e}</span>
              </li>
            ))}
          </ul>
        </div>
        <DemoForm
          copy={site.settings.forms}
          plans={
            site.plans.length ? site.plans.map((p) => ({ id: p.id, label: p.name })) : undefined
          }
          sports={Object.entries(site.sportNames).map(([id, label]) => ({ id, label }))}
        />
      </div>
    </section>
  );
}

/** The anchor of the page's sign-up form (`appBeta`), where a button with no link yet leads. */
const BETA_ANCHOR = "#beta";

/**
 * `/download`: every platform's button from the one link source (`getDownloadLinks`). A desktop
 * app with no public installer says "Coming soon" and offers the email sign-up; a phone app with
 * no listing or public beta offers the beta. No button is ever a dead link.
 */
async function AppDownloadsBlock({ section, site }: SectionProps<AppDownloadsSection>) {
  const links = await getDownloadLinks();
  const store = site.settings.labels.store;
  const actions = section.platforms.map((p): PlatformAction => {
    const href = links[p.platform];
    const base = {
      platform: p.platform,
      name: p.name,
      audience: p.audience,
      requirements: p.requirements,
    };
    if (p.platform === "mac" || p.platform === "windows")
      return href
        ? {
            ...base,
            kind: "download",
            href,
            label: fill(section.download, { platform: p.name }),
            comingSoon: false,
          }
        : { ...base, kind: "form", href: BETA_ANCHOR, label: section.notify, comingSoon: true };
    if (!href)
      return {
        ...base,
        kind: "form",
        href: BETA_ANCHOR,
        label: site.settings.forms.beta.submit,
        comingSoon: false,
      };
    const listed = p.platform === "ios" ? STORE_URLS.appStore : STORE_URLS.googlePlay;
    const label =
      p.platform === "ios"
        ? listed
          ? store.appStoreLabel
          : store.appStoreBetaLabel
        : listed
          ? store.playLabel
          : store.playBetaLabel;
    return { ...base, kind: "store", href, label, comingSoon: false };
  });
  return (
    <SectionShell className="relative isolate" section={section}>
      {/* Brand tick rows behind the section head, fading out before the platform cards (the
          pricing page's treatment). */}
      <div
        aria-hidden
        className="brand-pattern-tick-rows brand-pattern-fade-down pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] opacity-60"
      />
      <AppDownloads
        actions={actions}
        copy={{
          leadTitle: section.leadTitle,
          leadFallback: section.leadFallback,
          leadFallbackBody: section.leadFallbackBody,
          comingSoon: section.comingSoon,
          requirementsLabel: section.requirementsLabel,
          allHref: "#all-downloads",
          allLabel: section.eyebrow ?? section.title,
        }}
      />
      <div className="mt-12 grid gap-10 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <h3 className="type-title">{section.benefitsTitle}</h3>
          <ul className="flex flex-col gap-3">
            {section.benefits.map((b) => (
              <li key={b} className="flex gap-3">
                <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-mark" />
                <span className="type-body">{b}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-4">
          <h3 className="type-title">{section.firstLaunchTitle}</h3>
          {section.firstLaunch.map((line) => (
            <p key={line} className="type-body text-muted">
              {line}
            </p>
          ))}
        </div>
      </div>
    </SectionShell>
  );
}

/**
 * `/download`: the store buttons, then the sign-up form: the phone betas (TestFlight / Google
 * Play testing) and, until a desktop installer is public, "email me when it's ready" for it.
 */
async function AppBeta({ section, site }: SectionProps<AppBetaSection>) {
  const id = section.anchor ?? section._key;
  const links = await getDownloadLinks();
  // A desktop app you can already download needs no "email me" option.
  const hide = (["mac", "windows"] as const).filter((p) => links[p]);
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-20 px-4 py-14 sm:px-6 md:py-20 lg:px-10"
      id={id}
    >
      <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[1fr_1.35fr]">
        <div className="flex flex-col gap-6">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Display id={`${id}-heading`}>
            <MarkedTitle mark={section.titleMark} title={section.title} />
          </Display>
          <p className="type-body-lg text-muted">{section.body}</p>
          <ul className="flex flex-col gap-3">
            {section.points.map((p) => (
              <li key={p} className="flex gap-3">
                <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-mark" />
                <span className="type-body">{p}</span>
              </li>
            ))}
          </ul>
          <StoreBadges listedOnly labels={site.settings.labels.store} locale={site.locale} />
        </div>
        <BetaForm copy={site.settings.forms} hide={hide} />
      </div>
    </section>
  );
}

const DESKTOP_OS = [
  ["macos", "macOS", LogoMacos],
  ["windows", "Windows", LogoWindows],
  ["linux", "Linux", LogoLinux],
] as const;

/** `/download`: the desktop console's installers from the newest production release, with SHA-256. */
async function DesktopDownloads({ section }: SectionProps<DesktopDownloadsSection>) {
  const release = await getDesktopRelease();
  return (
    <SectionShell section={section}>
      <p className="type-body-lg mb-8 max-w-[72ch] text-muted">
        {release ? section.body : section.unavailable}
      </p>
      {release ? (
        <div className={cn("grid gap-4", COLS[3])}>
          {DESKTOP_OS.map(([os, label, Logo]) => {
            const files = release.installers.filter((i) => i.os === os);
            if (!files.length) return null;
            return (
              <div key={os} className={cn(cardCls, "flex flex-col gap-4 p-6")}>
                <h3 className="type-title flex items-center gap-3">
                  <Logo aria-hidden className="size-6" />
                  {label}
                </h3>
                <ul className="flex flex-col gap-4">
                  {files.map((f) => (
                    <li key={f.name} className="flex min-w-0 flex-col gap-1">
                      <a className={cn(textLinkCls, "break-all")} download href={f.url}>
                        <ArrowDownToLine aria-hidden className="size-4 shrink-0" />
                        {f.name}
                      </a>
                      {f.sha256 ? (
                        <p className="type-caption break-all text-muted">
                          {section.checksumLabel}{" "}
                          <code className="font-mono select-all" dir="ltr">
                            {f.sha256}
                          </code>
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      ) : null}
    </SectionShell>
  );
}

export const CORE_SECTIONS: SectionRenderers<CoreSection> = {
  appBeta: AppBeta,
  appDownloads: AppDownloadsBlock,
  desktopDownloads: DesktopDownloads,
  hero: Hero,
  anchorNav: AnchorNav,
  demoBooking: DemoBooking,
  facts: Facts,
  featureGrid: FeatureGrid,
  audienceGrid: AudienceGrid,
  faq: FaqBlock,
  cta: CtaBand,
  prose: Prose,
  linkGrid: LinkGrid,
  table: Table,
  stats: Stats,
  comparison: Comparison,
  testimonials: Testimonials,
  pricingTeaser: PricingTeaser,
  appShowcase: AppShowcase,
};
