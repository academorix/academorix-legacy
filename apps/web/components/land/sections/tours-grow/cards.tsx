import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  GrowCard,
  GrowCardsSection,
  GrowPairsSection,
  GrowStepsSection,
} from "@/lib/marketing/content";

import { Checks, Eyebrow, More, Picto, Section, Status } from "../../kit/base";
import { ShipChip } from "../land-core";
import type { SectionProps, SiteContext } from "../types";
import { Footnote } from "./parts";

const COLS: Record<2 | 3 | 4, string> = { 2: "c2", 3: "", 4: "c4" };

/** The top line of a card: the icon tile or the phase number, and who it is for. */
function CardTop({ card }: { card: GrowCard }) {
  const lead = card.step ? (
    <span className="flex items-center gap-2.5">
      <span aria-hidden="true" className="ld-stat-v text-[34px]! leading-none text-mark">
        {card.step}
      </span>
      {card.kicker ? <Eyebrow>{card.kicker}</Eyebrow> : null}
    </span>
  ) : card.icon || card.pictogram ? (
    <Picto icon={card.icon} pictogram={card.pictogram} />
  ) : null;
  if (!lead && !card.tag) return null;
  return (
    <span className="flex w-full items-start justify-between gap-3">
      {lead ?? <span />}
      {card.tag ? <span className="ld-chip h-6! px-2! text-[12px]!">{card.tag}</span> : null}
    </span>
  );
}

function Card({ card, site }: { card: GrowCard; site: SiteContext }) {
  return (
    <li className="ld-feat">
      <CardTop card={card} />
      <h3 className="ld-h3">
        {card.step ? <span className="sr-only">{`${card.step}. `}</span> : null}
        {card.title}
      </h3>
      <p className="ld-small">{card.body}</p>
      {card.checks?.length ? <Checks className="ld-small" items={card.checks} /> : null}
      {card.specs?.length ? (
        <dl className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 border-t border-separator pt-3 text-[13px] leading-snug">
          {card.specs.map((s) => (
            <div key={s.key} className="contents">
              <dt className="font-mono text-muted tabular-nums" dir="ltr">
                {s.key}
              </dt>
              <dd className="text-muted">{s.text}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {card.note ? <p className="ld-fine font-semibold text-foreground!">{card.note}</p> : null}
      {card.status && card.status !== "shipped" ? (
        <ShipChip settings={site.settings} status={card.status} />
      ) : null}
      {card.chip ? <Status kind="ok">{card.chip}</Status> : null}
      {card.link ? (
        <More className="mt-auto" href={card.link.href}>
          {card.link.label}
        </More>
      ) : null}
    </li>
  );
}

/** `growCards` — a grid of cards (icons or numbered phases), with a footnote under it. */
export function GrowCards({ section, site }: SectionProps<GrowCardsSection>) {
  const night = section.tone === "night";
  return (
    <Section section={section} tight={night}>
      <ul className={cn("ld-fgrid", COLS[section.columns ?? 3])}>
        {section.items.map((c) => (
          <Card key={c.title} card={c} site={site} />
        ))}
      </ul>
      <Footnote className="mt-8" icon={section.noteIcon}>
        {section.note}
      </Footnote>
      {section.link ? (
        <More className="mt-6" href={section.link.href}>
          {section.link.label}
        </More>
      ) : null}
    </Section>
  );
}

/**
 * `growPairs` — today beside "with Academorix", line by line. On a wide screen the two labels head
 * the columns; on a phone each line carries its own label.
 */
export function GrowPairs({ section }: SectionProps<GrowPairsSection>) {
  return (
    <Section narrow section={section}>
      <div aria-hidden="true" className="ld-label hidden grid-cols-2 gap-8 pb-3 text-muted md:grid">
        <span>{section.beforeLabel}</span>
        <span>{section.afterLabel}</span>
      </div>
      <ul className="flex flex-col">
        {section.pairs.map((p) => (
          <li
            key={p.after}
            className="grid gap-3 border-t border-separator py-5 md:grid-cols-2 md:gap-8"
          >
            <p className="ld-body flex flex-col gap-1 text-muted">
              <span className="ld-label md:sr-only">{section.beforeLabel}</span>
              <span>{p.before}</span>
            </p>
            <p className="ld-body flex flex-col gap-1">
              <span className="ld-label text-muted md:sr-only">{section.afterLabel}</span>
              <span className="flex items-start gap-3">
                <Check aria-hidden="true" className="mt-1 size-4 shrink-0 text-mark" />
                <span>{p.after}</span>
              </span>
            </p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** `growSteps` — numbered steps to get started, three across on a wide screen. */
export function GrowSteps({ section }: SectionProps<GrowStepsSection>) {
  return (
    <Section section={section} tight>
      <ol className="ld-next md:grid! md:grid-cols-3 md:gap-6!">
        {section.items.map((s) => (
          <li key={s.title}>
            <span className="flex flex-col gap-1">
              <span className="ld-h4 font-semibold">{s.title}</span>
              <span className="text-muted">{s.body}</span>
            </span>
          </li>
        ))}
      </ol>
      {section.note ? <p className="ld-fine mt-8">{section.note}</p> : null}
    </Section>
  );
}
