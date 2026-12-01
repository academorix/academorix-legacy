import { cn } from "@heroui/styles";

import { localePath } from "@/src/functions/i18n/locale.function";
import {
  getAll,
  pathOf,
  type SolutionDoc,
  type SolutionIndexSection,
} from "@/src/constants/marketing/content";

import { MoreLabel, Picto, Section, Status } from "#components/land/kit/base";
import { SmartLink } from "#components/land/util/smart-link";
import type { SectionProps } from "../types";

type Card = NonNullable<SolutionIndexSection["cards"]>[number];

/**
 * The solution pages of one kind in the section's order: the listed cards first (a slug with no
 * document is left out, so no link is dead), then any other page of that kind.
 */
function ordered(docs: readonly SolutionDoc[], cards: readonly Card[] = []) {
  const bySlug = new Map(docs.map((d) => [d.slug, d]));
  const listed = cards.flatMap((card) => {
    const doc = bySlug.get(card.slug);
    return doc ? [{ doc, card }] : [];
  });
  const rest = docs
    .filter((d) => !cards.some((c) => c.slug === d.slug))
    .map((doc) => ({ doc, card: undefined as Card | undefined }));
  return [...listed, ...rest];
}

/**
 * `solutionIndex` — every solution page of one kind (roles or organisations) as cards that are
 * links: the page's pictogram, its title, a short line and where it leads. Used on the home (two
 * grids under one head: the second is `compact`) and on `/solutions`.
 */
export async function SolutionIndex({ section, site }: SectionProps<SolutionIndexSection>) {
  const docs = (await getAll("solution", site.locale)).filter((d) => d.kind === section.kind);
  const items = ordered(docs, section.cards);
  if (!items.length) return null;
  const id = section.anchor ?? section._key;
  const grid = (
    <div className="flex flex-col gap-4">
      {section.label ? <h3 className="ld-label">{section.label}</h3> : null}
      <ul className={cn("ld-fgrid home-tiles", !section.large && "c4")}>
        {items.map(({ doc, card }) => (
          <li key={doc._id} className="contents">
            <SmartLink
              className="ld-feat home-tile"
              href={localePath(pathOf(doc), site.locale)}
              icon={false}
            >
              <span className="flex w-full items-start justify-between gap-3">
                {doc.pictogram ? <Picto pictogram={doc.pictogram} size="sm" /> : <span />}
                {card?.status ? (
                  <Status kind={card.status}>{site.settings.land.status[card.status]}</Status>
                ) : null}
              </span>
              <span className="flex flex-col gap-1">
                <span className="ld-h4">{doc.title}</span>
                <span className="ld-small text-muted">{card?.line ?? doc.summary}</span>
              </span>
              <MoreLabel className="mt-auto text-[14px]">
                {card?.linkLabel ?? section.exploreLabel}
              </MoreLabel>
            </SmartLink>
          </li>
        ))}
      </ul>
    </div>
  );
  if (section.compact) {
    return (
      <Section flushTop head={false} id={id} tight tone={section.tone}>
        <div className="flex flex-col gap-4">
          <h2 className="ld-label" id={`${id}-heading`}>
            {section.title}
          </h2>
          {grid}
        </div>
      </Section>
    );
  }
  return (
    <Section section={section} tight>
      {grid}
    </Section>
  );
}
