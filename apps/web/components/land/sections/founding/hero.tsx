/**
 * `foundingHero` — the offer at the top of `/founding`: title, points and two links on the
 * reading-start side, the offer card (price, terms, the apply action) on the far side (no slab:
 * canvas v43), then a strip of academies like the visitor's, each with its short caption. Once the places are taken or the closing
 * date has passed the same section says why and Book a demo becomes the lime action.
 */
import { Clock, Persons } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import { fillNodes } from "@/lib/marketing/copy";
import type { FoundingHeroSection } from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { Checks, Eyebrow, More, Status, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Photo } from "../../kit/photo";
import type { SectionProps } from "../types";
import { OfferGate } from "./gate";
import {
  CLOSES_AT,
  foundingPlacesLeft,
  offerPriceParts,
  offerState,
  offerText,
  offerValuesNow,
  type OfferState,
} from "./offer";

type Values = Record<string, string>;

/** A neutral chip beside the eyebrow ("10 places", "Closed"): an icon and words. */
function Chip({ icon: I, children }: { icon: typeof Clock; children: string }) {
  return (
    <span className="ld-st">
      <I aria-hidden="true" />
      {children}
    </span>
  );
}

/** The offer card: plan, founding price, terms, places (only a server count) and the apply action. */
function OfferCard({
  section,
  values,
  left,
  id,
}: {
  section: FoundingHeroSection;
  values: Values;
  left: number | null;
  id: string;
}) {
  const { card } = section;
  const parts = offerPriceParts(values);
  const places = Number(values.places?.replace(/\D/g, "") || 0);
  return (
    <aside aria-labelledby={`${id}-card`} className="fd-offer">
      <div className="flex items-center justify-between gap-3">
        <h2 className="ld-plan-n" id={`${id}-card`}>
          {values.plan}
        </h2>
        <Status kind="new">{card.badge}</Status>
      </div>
      <p className="fd-price">
        <span className="fd-cur">{parts.currency}</span>
        <b>{parts.amount}</b>
        <span className="fd-per">
          <span>{offerText(card.perMonth, values)}</span>
          <span>
            {fillNodes(offerText(card.listPrice, { ...values, list: "{list}" }), {
              list: <s>{values.list}</s>,
            })}
          </span>
        </span>
      </p>
      <dl className="fd-terms">
        {card.terms.map((t) => (
          <div key={t.label} className="contents">
            <dt>
              {t.icon ? <Icon className="fd-ic" name={t.icon} /> : null}
              {t.label}
            </dt>
            <dd>{offerText(t.value, values)}</dd>
          </div>
        ))}
      </dl>
      {left != null && places > 0 ? (
        <div className="fd-places">
          <p className="flex flex-wrap items-center justify-between gap-2">
            <b>{offerText(card.placesLeft, values, left)}</b>
            <span className="ld-fine">{card.placesSource}</span>
          </p>
          <span aria-hidden="true" className="fd-meter">
            {Array.from({ length: places }, (_, i) => (
              <i key={i} className={cn(i < places - left && "on")} />
            ))}
          </span>
        </div>
      ) : null}
      <Cta block href={card.apply.href} size="lg" track="founding.card.apply">
        {card.apply.label}
      </Cta>
      <p className="ld-fine text-center">{offerText(card.note, values)}</p>
    </aside>
  );
}

/** The open offer: title, points, links and the card. */
function OpenHero({
  section,
  values,
  left,
  id,
}: {
  section: FoundingHeroSection;
  values: Values;
  left: number | null;
  id: string;
}) {
  return (
    <div className="ld-wrap grid items-center gap-(--ld-col-gap) min-[1000px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div className="flex min-w-0 flex-col items-start gap-6">
        <div className="flex flex-wrap items-center gap-3">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Chip icon={Persons}>{offerText(section.placesChip, values)}</Chip>
        </div>
        <Title
          as="h1"
          id={`${id}-heading`}
          mark={section.titleMark ? offerText(section.titleMark, values) : undefined}
          size="h1"
        >
          {offerText(section.title, values)}
        </Title>
        <p className="ld-lead max-w-[36ch] text-muted">{offerText(section.body, values)}</p>
        <Checks items={section.points.map((p) => offerText(p, values))} />
        {section.links?.length ? (
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {section.links.map((l) => (
              <More key={l.href} href={l.href}>
                {l.label}
              </More>
            ))}
          </div>
        ) : null}
      </div>
      <OfferCard id={id} left={left} section={section} values={values} />
    </div>
  );
}

/** Places taken or the date passed: why the offer is closed, and the demo instead. */
function ClosedHero({
  section,
  values,
  kind,
  id,
}: {
  section: FoundingHeroSection;
  values: Values;
  kind: Exclude<OfferState, "open">;
  id: string;
}) {
  const { closed } = section;
  const words = kind === "full" ? closed.full : closed.ended;
  return (
    <div
      className={cn(
        "ld-wrap grid items-center gap-(--ld-col-gap)",
        kind === "full" && "min-[1000px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]",
      )}
    >
      <div className="flex min-w-0 flex-col items-start gap-6">
        <div className="flex flex-wrap items-center gap-3">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Chip icon={Clock}>{closed.chip}</Chip>
        </div>
        <Title
          as="h1"
          id={`${id}-heading`}
          mark={words.titleMark ? offerText(words.titleMark, values) : undefined}
          size="h1"
        >
          {offerText(words.title, values)}
        </Title>
        <p className="ld-lead max-w-[40ch] text-muted">{offerText(words.body, values)}</p>
        <Actions>
          {closed.actions.map((a, i) =>
            a.variant === "tertiary" || i > 0 ? (
              <More key={a.href} href={a.href}>
                {a.label}
              </More>
            ) : (
              <Cta key={a.href} href={a.href} size="lg">
                {a.label}
              </Cta>
            ),
          )}
        </Actions>
      </div>
      {kind === "full" ? (
        <div className="dark ld-band flex flex-col gap-3 rounded-(--radius-lg) p-8 max-md:p-6">
          <p className="ld-h3">{closed.full.invitedTitle}</p>
          <p className="ld-small">{offerText(closed.full.invitedBody, values)}</p>
          <p className="ld-small text-muted">{offerText(closed.full.invitedNote, values)}</p>
        </div>
      ) : null}
    </div>
  );
}

export async function FoundingHero({ section, site }: SectionProps<FoundingHeroSection>) {
  const id = section.anchor ?? section._key;
  const values = await offerValuesNow(site.locale);
  const left = await foundingPlacesLeft();
  const state = offerState(section.placesTaken, left);
  const ended = <ClosedHero id={id} kind="ended" section={section} values={values} />;
  return (
    <>
      <section aria-labelledby={`${id}-heading`} className="ld-hero fd-hero" id={id}>
        {state === "open" ? (
          <OfferGate
            closesAt={CLOSES_AT}
            ended={ended}
            open={<OpenHero id={id} left={left} section={section} values={values} />}
          />
        ) : state === "full" ? (
          <ClosedHero id={id} kind="full" section={section} values={values} />
        ) : (
          ended
        )}
      </section>
      {section.photos?.length ? (
        <section aria-label={section.photosLabel} className="ld-sec tight flush-top">
          <ul className="ld-wrap fd-pics">
            {section.photos.map((p) => (
              <li key={p.photo} className="fd-pic">
                <Photo
                  fill
                  locale={site.locale}
                  photo={{ ...p, caption: undefined }}
                  sizes="(max-width: 767px) 92vw, 480px"
                />
                {p.caption ? <span className="fd-pic-cap">{p.caption}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
