/** `_type → component` map for the solution-page sections (roles and organisation types). */
import { ArrowRight, CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";

import { localePath } from "@/lib/i18n/locale";
import { getAll, pathOf } from "@/lib/marketing/content";
import type {
  JobsSection,
  PainOutcomeSection,
  ProcurementSection,
  SolutionHeroSection,
  SolutionIndexSection,
  SolutionIntegrationsSection,
  SolutionSection,
  SolutionStepsSection,
} from "@/lib/marketing/content";

import { Badge, Status } from "../badge";
import { CtaLink } from "../cta-link";
import { Display, Eyebrow } from "../display";
import { Icon } from "../icon";
import { Pictogram } from "../pictogram";
import { SpeedBar } from "../speed-bar";
import { MarkedTitle, SectionShell, cardCls } from "../sections/shell";
import type { SectionProps, SectionRenderers } from "../sections/types";
import { SOLUTION_MOCKUPS } from "./mockups";

/** Skewed brand bullet. */
function Tick() {
  return (
    <span aria-hidden className="mt-2 h-1 w-2.5 shrink-0 bg-mark [transform:skewX(var(--lean))]" />
  );
}

function SolutionHero({ section }: SectionProps<SolutionHeroSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn(
        "relative overflow-hidden px-4 pt-14 pb-16 sm:px-6 md:pt-20 md:pb-24 lg:px-10",
        section.tone === "default" ? "" : "dark bg-background text-foreground",
      )}
      id={id}
    >
      <div className="relative mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[1.3fr_1fr]">
        <div className="flex flex-col gap-7">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <div className="flex gap-4 sm:gap-6">
            <SpeedBar className="w-3 sm:w-5" />
            <Display as="h1" id={`${id}-heading`} size="xl">
              <MarkedTitle mark={section.titleMark} title={section.title} />
            </Display>
          </div>
          <p className="type-body-lg max-w-[60ch] text-muted">{section.body}</p>
          <div className="flex flex-wrap gap-3">
            {section.ctas.map((c) => (
              <CtaLink
                key={c.href + c.label}
                href={c.href}
                size="lg"
                variant={c.variant ?? "secondary"}
              >
                {c.label}
              </CtaLink>
            ))}
          </div>
          {section.note ? <p className="type-caption text-muted">{section.note}</p> : null}
        </div>
        <div className="relative mx-auto w-full max-w-[420px]">
          <span
            aria-hidden
            className="absolute -inset-y-6 end-6 w-16 bg-volt/15 [transform:skewX(var(--lean))]"
          />
          <div className={cn(cardCls, "relative flex flex-col gap-6 p-6 sm:p-8")}>
            <div className="flex items-center gap-4">
              <span className="flex size-20 shrink-0 items-center justify-center rounded-[6px] bg-night text-volt shadow-[0_0_0_1px_var(--separator)]">
                <Pictogram name={section.pictogram} size={48} />
              </span>
              <p className="type-title italic">{section.cardLabel}</p>
            </div>
            <ul className="flex flex-col gap-3">
              {section.highlights.map((h) => (
                <li key={h.text} className="flex items-start gap-3 text-sm">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
                    <Icon className="size-4" name={h.icon} />
                  </span>
                  <span className="pt-1.5">{h.text}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

function PainOutcome({ section }: SectionProps<PainOutcomeSection>) {
  return (
    <SectionShell section={section}>
      <div aria-hidden className="mb-3 hidden grid-cols-[1fr_40px_1fr] gap-3 md:grid">
        <p className="type-label text-muted">{section.beforeLabel}</p>
        <span />
        <p className="type-label text-mark">{section.afterLabel}</p>
      </div>
      <ol className="flex flex-col gap-3">
        {section.pairs.map((p) => (
          <li
            key={p.pain}
            className="grid gap-2 md:grid-cols-[1fr_40px_1fr] md:items-stretch md:gap-3"
          >
            <div className="flex items-start gap-3 rounded-[6px] border border-dashed border-separator p-4 text-muted">
              <CircleXmark aria-hidden className="mt-0.5 size-4 shrink-0" />
              <p className="text-sm">
                <span className="sr-only">{section.beforeLabel}: </span>
                {p.pain}
              </p>
            </div>
            <span
              aria-hidden
              className="flex items-center justify-center text-mark max-md:h-4 max-md:rotate-90 rtl:md:-scale-x-100"
            >
              {/* rtl-mirrored: the span flips it (and turns it down on mobile) */}
              <ArrowRight className="size-5" />
            </span>
            <div className={cn(cardCls, "flex items-start gap-3 p-4")}>
              <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
              <p className="text-sm font-medium">
                <span className="sr-only">{section.afterLabel}: </span>
                {p.outcome}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </SectionShell>
  );
}

function Jobs({ section }: SectionProps<JobsSection>) {
  return (
    <SectionShell section={section}>
      <ol className="flex flex-col gap-16 md:gap-20">
        {section.items.map((job, i) => {
          const Mock = SOLUTION_MOCKUPS[job.mockup];
          return (
            <li key={job.title} className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
              <div className={cn("flex flex-col gap-4", i % 2 === 1 && "lg:order-2")}>
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden
                    className="font-display text-[56px] leading-[0.85] font-black text-mark italic tabular-nums"
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {job.badge ? <Badge>{job.badge}</Badge> : null}
                </div>
                <h3 className="type-h1">{job.title}</h3>
                <p className="type-body-lg max-w-[56ch] text-muted">{job.body}</p>
                <ul className="flex flex-col gap-2 text-sm">
                  {job.bullets.map((b) => (
                    <li key={b} className="flex gap-2">
                      <Tick />
                      {b}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex min-w-0 justify-center rounded-[6px] bg-surface-secondary/70 px-4 py-8 sm:px-8">
                <Mock label={job.mockupLabel} />
              </div>
            </li>
          );
        })}
      </ol>
    </SectionShell>
  );
}

function SolutionSteps({ section }: SectionProps<SolutionStepsSection>) {
  return (
    <SectionShell section={section}>
      <ol className="grid gap-4 md:grid-cols-3">
        {section.items.map((s, i) => (
          <li key={s.title} className={cn(cardCls, "flex flex-col gap-3 p-6")}>
            <span
              aria-hidden
              className="font-display text-[56px] leading-[0.85] font-black text-mark italic tabular-nums"
            >
              {i + 1}
            </span>
            <h3 className="type-h2">{s.title}</h3>
            <p className="type-body text-muted">{s.body}</p>
          </li>
        ))}
      </ol>
      {section.note ? <p className="type-caption mt-4 text-muted">{section.note}</p> : null}
    </SectionShell>
  );
}

function Procurement({ section }: SectionProps<ProcurementSection>) {
  return (
    <SectionShell section={section}>
      <div className={cn("grid gap-4", section.checklist && "lg:grid-cols-[2fr_1fr]")}>
        <ul className="grid gap-4 sm:grid-cols-2">
          {section.items.map((p) => (
            <li key={p.title} className={cn(cardCls, "flex flex-col gap-3 p-6")}>
              <span className="flex size-10 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
                <Icon className="size-5" name={p.icon} />
              </span>
              <h3 className="type-h3">{p.title}</h3>
              <p className="text-sm text-muted">{p.body}</p>
            </li>
          ))}
        </ul>
        {section.checklist ? (
          <aside
            aria-label={section.checklist.heading}
            className="dark flex flex-col gap-4 self-start rounded-[6px] bg-background p-6 text-foreground"
          >
            <p className="type-h3">{section.checklist.heading}</p>
            <ul className="flex flex-col gap-3 text-sm">
              {section.checklist.items.map((c) => (
                <li key={c} className="flex gap-2">
                  <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-mark" />
                  {c}
                </li>
              ))}
            </ul>
          </aside>
        ) : null}
      </div>
    </SectionShell>
  );
}

function SolutionIntegrations({ section, site }: SectionProps<SolutionIntegrationsSection>) {
  const t = site.settings.labels.common;
  return (
    <SectionShell section={section}>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {section.items.map((it) => (
          <li key={it.name} className={cn(cardCls, "flex flex-col gap-3 p-5")}>
            <div className="flex items-start justify-between gap-3">
              <span className="flex size-10 items-center justify-center rounded-(--radius) bg-surface-secondary">
                <Icon className="size-5" name={it.icon} />
              </span>
              {it.status === "live" ? (
                <Status kind="ok">{t.live}</Status>
              ) : (
                <Badge>{t.planned}</Badge>
              )}
            </div>
            <h3 className="type-h3">{it.name}</h3>
            <p className="text-sm text-muted">{it.body}</p>
          </li>
        ))}
      </ul>
      {section.note ? <p className="type-caption mt-4 text-muted">{section.note}</p> : null}
    </SectionShell>
  );
}

/** `/solutions` index grid: every solution document of one kind, from the loader. */
async function SolutionIndex({ section, site }: SectionProps<SolutionIndexSection>) {
  const docs = (await getAll("solution", site.locale)).filter((d) => d.kind === section.kind);
  const large = section.large === true;
  return (
    <SectionShell section={section}>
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
                href={localePath(pathOf(d), site.locale)}
              >
                {d.title}
              </Link>
            </h3>
            <p className="text-sm text-muted">{d.summary}</p>
            <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-link">
              <span aria-hidden>{section.exploreLabel}</span>
              <ArrowRight
                aria-hidden
                className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none rtl:-scale-x-100 rtl:group-hover:-translate-x-1"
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
    </SectionShell>
  );
}

export const SOLUTION_SECTIONS: SectionRenderers<SolutionSection> = {
  solutionIndex: SolutionIndex,
  solutionHero: SolutionHero,
  painOutcome: PainOutcome,
  jobs: Jobs,
  solutionSteps: SolutionSteps,
  procurement: Procurement,
  solutionIntegrations: SolutionIntegrations,
};
