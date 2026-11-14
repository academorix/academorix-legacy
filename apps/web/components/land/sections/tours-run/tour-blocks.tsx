import { Xmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { TourGridSection, TourIntroSection, TourSplitSection } from "@/lib/marketing/content";

import { Checks, Eyebrow, Picto, Section, Title } from "../../kit/base";
import { ShipChip } from "../land-core";
import type { SectionProps } from "../types";

const COLS: Record<2 | 3 | 4, string> = { 2: "c2", 3: "", 4: "c4" };

/**
 * `tourIntro` — words without a picture. With a `body` it is a statement band ("The problem": an
 * eyebrow and one large sentence); with only a title it is the head of the rows that follow
 * ("What you can do"), with no space of its own below.
 */
export function TourIntro({ section }: SectionProps<TourIntroSection>) {
  const id = section.anchor ?? section._key;
  if (!section.body) {
    return (
      <Section className="pb-0 [&_.ld-head]:mb-0" section={section} tight tone={section.tone} />
    );
  }
  return (
    <Section head={false} id={id} tight tone={section.tone}>
      <div
        className={cn(
          "ld-narrow flex flex-col gap-4",
          section.center ? "items-center text-center" : "items-start",
        )}
      >
        {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
        {section.title ? (
          <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
            {section.title}
          </Title>
        ) : null}
        <p className="ld-h3 max-w-[48rem] text-balance">{section.body}</p>
      </div>
    </Section>
  );
}

/**
 * `tourSplit` — a band with its title on the reading-start side and its words on the other:
 * points with the lime tick, or rules the product never breaks, each behind a cross.
 */
export function TourSplit({ section }: SectionProps<TourSplitSection>) {
  const id = section.anchor ?? section._key;
  const never = section.kind === "never";
  const two = (section.columns ?? (never ? 2 : 1)) === 2;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn(
        "ld-sec tight",
        section.tone === "night" && "dark ld-band",
        section.tone === "muted" && "alt",
      )}
      id={id}
    >
      <div className="ld-wrap grid items-start gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col items-start gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
        </div>
        <div className="flex min-w-0 flex-col gap-5 min-[900px]:pt-2">
          {section.body ? <p className="ld-lead">{section.body}</p> : null}
          {never ? (
            <ul className={cn("grid gap-x-8 gap-y-5", two && "sm:grid-cols-2")}>
              {section.points.map((p) => (
                <li key={p} className="ld-small flex items-start gap-3">
                  <Xmark aria-hidden="true" className="mt-0.5 size-4 flex-none text-muted" />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Checks
              className={cn(two && "sm:grid sm:grid-cols-2 sm:gap-x-8")}
              items={section.points}
            />
          )}
        </div>
      </div>
    </section>
  );
}

/** `tourGrid` — cards: a pictogram on its tile, a title, a sentence, and a chip on a card not shipped. */
export function TourGrid({ section, site }: SectionProps<TourGridSection>) {
  return (
    <Section section={section} tight>
      <ul className={cn("ld-fgrid", COLS[section.columns ?? 3])}>
        {section.items.map((f) => (
          <li key={f.title} className="contents">
            <div className="ld-feat">
              <span className="flex w-full items-center gap-3">
                <Picto icon={f.icon} pictogram={f.pictogram} />
                <ShipChip settings={site.settings} status={f.status} />
              </span>
              <h3 className="ld-h3">{f.title}</h3>
              <p className="ld-small">{f.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
