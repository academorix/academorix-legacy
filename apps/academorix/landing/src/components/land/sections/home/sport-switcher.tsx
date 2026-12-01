import type { SportSwitcherSection } from "@/src/constants/marketing/content";
import { sportVisual } from "@/src/functions/marketing/sport-cards.function";

import { Eyebrow, More, Picto, Section, Title } from "#components/land/kit/base";
import { Shot } from "#components/land/kit/shot";
import type { SectionProps } from "../types";
import { SportChips } from "./sport-chips";

/**
 * `sportSwitcher` — one player card, driven by the sport registry: a chip per sport, and the chosen
 * sport's card beside the words on a night panel. The cards are shots of the real card (`cards`);
 * a sport with no shot (the universal profile) shows its pictogram and a line instead. Without
 * `cards`, the chips are the section's `sports` with the sport pages' names.
 */
export function SportSwitcher({ section, site }: SectionProps<SportSwitcherSection>) {
  const id = section.anchor ?? section._key;
  const labels = site.settings.labels;
  const cards =
    section.cards ??
    section.sports.map((slug) => ({
      sport: slug,
      label: slug === "generic" ? labels.sportsGrid.yourSport : (site.sportNames[slug] ?? slug),
      shot: undefined,
      note: undefined,
    }));
  return (
    <Section head={false} id={id} tone={section.tone}>
      <SportChips
        after={section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
        cards={cards.map((c) =>
          c.shot ? (
            <Shot
              key={c.sport}
              className="home-card"
              shot={c.shot}
              sizes="(max-width: 899px) 92vw, 460px"
              words={site.settings.land.status}
            />
          ) : (
            <figure key={c.sport} className="ld-shot home-card">
              <div className="ld-stage home-card-blank">
                <Picto pictogram={sportVisual(c.sport).pictogram} size="lg" />
                <p className="ld-h3">{c.label}</p>
                {c.note ? <p className="ld-small text-muted">{c.note}</p> : null}
              </div>
            </figure>
          ),
        )}
        chips={cards.map((c) => ({ key: c.sport, label: c.label }))}
        head={
          <>
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
              {section.title ?? ""}
            </Title>
            {section.lede ? <p className="ld-body text-muted">{section.lede}</p> : null}
          </>
        }
        label={labels.switcher.chooseSport}
      />
    </Section>
  );
}
