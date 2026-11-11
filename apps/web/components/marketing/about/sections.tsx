/**
 * `_type → component` map for the About page: the story beside a brand-kit spot illustration,
 * three beliefs on a brand pattern, and the company / regions / contact cards. Server
 * components; every word is content.
 */
import { cn } from "@heroui/styles";

import type {
  AboutBeliefsSection,
  AboutCompanySection,
  AboutSection,
  AboutStorySection,
} from "@/lib/marketing/content";

import { SpotIllustration } from "../../site/spot-illustration";
import { Pictogram } from "../pictogram";
import { SectionShell, cardCls } from "../sections/shell";
import type { SectionProps, SectionRenderers } from "../sections/types";

function Story({ section }: SectionProps<AboutStorySection>) {
  return (
    <SectionShell section={section}>
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-16">
        <div className="flex max-w-[65ch] flex-col gap-5">
          {section.paragraphs.map((p) => (
            <p key={p} className="type-body-lg text-muted first:text-foreground">
              {p}
            </p>
          ))}
        </div>
        <figure className={cn(cardCls, "relative isolate overflow-hidden p-6 sm:p-8")}>
          <div
            aria-hidden
            className="brand-pattern-tick-rows brand-pattern-fade-down absolute inset-0 -z-[1] opacity-60"
          />
          <SpotIllustration className="mx-auto w-full max-w-[360px]" name={section.illustration} />
          {section.quote ? (
            <figcaption className="mt-6 flex gap-3 border-t border-separator pt-5">
              <span
                aria-hidden
                className="mt-1 h-5 w-1.5 shrink-0 bg-mark [transform:skewX(var(--lean))]"
              />
              <span className="font-display text-[22px] leading-tight font-black uppercase italic">
                {section.quote}
              </span>
            </figcaption>
          ) : null}
        </figure>
      </div>
    </SectionShell>
  );
}

function Beliefs({ section }: SectionProps<AboutBeliefsSection>) {
  return (
    <SectionShell
      className="relative isolate"
      section={{ ...section, tone: section.tone ?? "night" }}
    >
      <div
        aria-hidden
        className="brand-pattern-slash-field brand-pattern-fade-up pointer-events-none absolute inset-x-0 bottom-0 -z-[1] h-2/3 opacity-60"
      />
      <ol className="grid gap-4 md:grid-cols-3">
        {section.items.map((b, i) => (
          <li key={b.title} className={cn(cardCls, "flex flex-col gap-4 p-6 md:p-7")}>
            <div className="flex items-center justify-between gap-3">
              <span
                aria-hidden
                className="font-display text-[44px] leading-none font-black text-mark italic tabular-nums"
              >
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="flex size-11 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
                <Pictogram name={b.pictogram} size={22} />
              </span>
            </div>
            <h3 className="type-h3">{b.title}</h3>
            <p className="text-muted">{b.body}</p>
          </li>
        ))}
      </ol>
    </SectionShell>
  );
}

const chip =
  "inline-flex h-8 items-center rounded-full border border-separator bg-background px-3 text-sm font-medium";

function Company({ section }: SectionProps<AboutCompanySection>) {
  const { company, regions, contact } = section;
  return (
    <SectionShell section={section}>
      <div className="grid gap-4 lg:grid-cols-3">
        <article
          className={cn(cardCls, "relative isolate flex flex-col gap-4 overflow-hidden p-6 md:p-7")}
        >
          <div
            aria-hidden
            className="brand-pattern-programme-field brand-pattern-fade-end pointer-events-none absolute inset-y-0 end-0 -z-[1] w-1/2 opacity-60"
          />
          <h3 className="type-h3">{company.heading}</h3>
          {company.paragraphs.map((p) => (
            <p key={p} className="text-muted">
              {p}
            </p>
          ))}
          <dl className="mt-auto grid gap-3 border-t border-separator pt-4 text-sm">
            {company.details.map((d) => (
              <div key={d.label} className="flex flex-col gap-0.5">
                <dt className="type-label text-[11px] text-muted">{d.label}</dt>
                <dd className="font-semibold">{d.value}</dd>
              </div>
            ))}
          </dl>
        </article>
        <article
          className={cn(cardCls, "relative isolate flex flex-col gap-4 overflow-hidden p-6 md:p-7")}
        >
          <div
            aria-hidden
            className="brand-pattern-lanes brand-pattern-fade-down pointer-events-none absolute inset-x-0 top-0 -z-[1] h-1/2 opacity-60"
          />
          <h3 className="type-h3">{regions.heading}</h3>
          <p className="text-muted">{regions.body}</p>
          <ul className="flex flex-wrap gap-2">
            {regions.places.map((p) => (
              <li key={p} className={chip}>
                {p}
              </li>
            ))}
          </ul>
          <ul className="mt-auto flex flex-wrap gap-2 border-t border-separator pt-4">
            {regions.languages.map((l) => (
              <li key={l} className={cn(chip, "border-mark/40")}>
                {l}
              </li>
            ))}
          </ul>
        </article>
        <article className={cn(cardCls, "flex flex-col gap-4 p-6 md:p-7")}>
          <h3 className="type-h3">{contact.heading}</h3>
          <p className="text-muted">{contact.body}</p>
          <ul className="mt-auto flex flex-col gap-3 border-t border-separator pt-4">
            {contact.items.map((c) => (
              <li key={c.email} className="flex flex-col gap-0.5">
                <span className="type-label text-[11px] text-muted">{c.label}</span>
                <a
                  className="w-fit rounded-(--radius) font-semibold text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  dir="ltr"
                  href={`mailto:${c.email}`}
                >
                  {c.email}
                </a>
              </li>
            ))}
          </ul>
        </article>
      </div>
    </SectionShell>
  );
}

export const ABOUT_SECTIONS: SectionRenderers<AboutSection> = {
  aboutStory: Story,
  aboutBeliefs: Beliefs,
  aboutCompany: Company,
};
