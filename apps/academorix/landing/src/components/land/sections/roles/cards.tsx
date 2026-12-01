import { cn } from "@heroui/styles";

import { localePath } from "@/src/functions/i18n/locale.function";
import { getAll, pathOf, type SolutionCardsSection } from "@/src/constants/marketing/content";

import { MoreLabel, Picto, Section } from "#components/land/kit/base";
import { SmartLink } from "#components/land/util/smart-link";
import type { SectionProps } from "../types";

/**
 * `solutionCards` — the `/solutions` index grids (board LandSolutions P1): every listed solution
 * page of one kind as a card that is the link (`a.ld-feat` carries hover, pressed and focus in
 * land.css). Roles: the large pictogram with where the person works ("Console", "App") as a chip,
 * the role, one line and "Explore". Organisations: the pictogram beside the words. Three across on
 * a wide screen, one on a phone. A slug with no document is left out, so no link is dead.
 */
export async function SolutionCards({ section, site }: SectionProps<SolutionCardsSection>) {
  const docs = await getAll("solution", site.locale);
  const bySlug = new Map(docs.filter((d) => d.kind === section.kind).map((d) => [d.slug, d]));
  const items = section.cards.flatMap((card) => {
    const doc = bySlug.get(card.slug);
    return doc ? [{ doc, card }] : [];
  });
  if (!items.length) return null;
  const role = section.kind === "role";
  return (
    <Section section={section} tight>
      <ul className="ld-fgrid c3">
        {items.map(({ doc, card }) => (
          <li key={doc._id} className="flex">
            <SmartLink
              className={cn("ld-feat ro-card", role ? "is-role" : "is-org")}
              href={localePath(pathOf(doc), site.locale)}
              icon={false}
            >
              {role ? (
                <span className="flex w-full items-start justify-between gap-3">
                  {doc.pictogram ? <Picto pictogram={doc.pictogram} size="lg" /> : <span />}
                  {card.chip ? <span className="ld-chip sm">{card.chip}</span> : null}
                </span>
              ) : doc.pictogram ? (
                <Picto pictogram={doc.pictogram} />
              ) : null}
              <span className="flex min-w-0 flex-col gap-1.5">
                <span className="ld-h3">{doc.title}</span>
                <span className="ld-small text-muted">{card.line}</span>
                <MoreLabel className="mt-2">{section.exploreLabel}</MoreLabel>
              </span>
            </SmartLink>
          </li>
        ))}
      </ul>
    </Section>
  );
}
