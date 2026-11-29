import { Button } from "@heroui/react";
import { ArrowRotateRight } from "@gravity-ui/icons";
import { tierFrame } from "@academorix/brand/card-frames";
import type { PlayerCardView } from "@academorix/domain";
import { useId, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { cardBackFacts, cardBackRows } from "./card-back-model";
import { PlayerCardPreview } from "./player-card-preview";

/**
 * The player card with a back. The button turns it over: a 3D turn of the whole card, which
 * under reduced motion is an instant swap (`motion-reduce:transition-none`). The face that is
 * turned away is `inert` and hidden from assistive tech, so only one face is ever read or
 * focused. The back shows the same card data in full (every stat, the chips, the age group the
 * overall is rated against); no photo of a child is ever drawn, the front uses the avatar.
 */
export function FlipCard({
  card,
  photoUrl,
  defaultFlipped = false,
}: {
  card: PlayerCardView;
  photoUrl?: string | null;
  defaultFlipped?: boolean;
}) {
  const t = useT();
  const id = useId();
  const [flipped, setFlipped] = useState(defaultFlipped);
  const frame = tierFrame(card.tier);
  const rows = cardBackRows(card);
  const facts = cardBackFacts(card);
  const face = "absolute inset-0 [backface-visibility:hidden]";

  return (
    <div className="flex w-[260px] flex-col items-center gap-2">
      <div className="h-[380px] w-[260px] [perspective:1200px]">
        <div
          className={`relative h-full w-full transition-transform duration-500 ease-out [transform-style:preserve-3d] motion-reduce:transition-none ${
            flipped ? "[transform:rotateY(180deg)]" : ""
          }`}
        >
          <div aria-hidden={flipped} className={face} id={`${id}-front`} inert={flipped}>
            <PlayerCardPreview card={card} photoUrl={photoUrl} />
          </div>
          <div
            aria-hidden={!flipped}
            aria-label={t("console.playerCard.backOf", { name: card.athleteName })}
            className={`${face} flex flex-col gap-3 overflow-hidden rounded-surface p-5 [transform:rotateY(180deg)]`}
            id={`${id}-back`}
            inert={!flipped}
            role="group"
            style={{
              background: frame.gradient,
              color: frame.token.ink,
              outline: `${frame.edgeWidth}px solid ${frame.token.edge}`,
              outlineOffset: -frame.edgeWidth,
            }}
          >
            <div className="truncate type-caption font-semibold uppercase tracking-wider opacity-75">
              {card.athleteName} · {card.sportName}
              {card.season ? ` · ${card.season}` : ""}
            </div>
            {card.ratedAgainst ? (
              <div className="type-caption opacity-75">
                {t("console.playerCard.ratedAgainst", { group: card.ratedAgainst })}
              </div>
            ) : null}
            {rows.length > 0 ? (
              <dl className="m-0 flex-1 overflow-auto type-small">
                {rows.map((r) => (
                  <div
                    key={r.key}
                    className="flex items-baseline justify-between border-t border-current/15 py-1 first:border-t-0"
                  >
                    <dt className="opacity-80">{r.label}</dt>
                    <dd className="m-0 font-semibold tabular-nums">{r.value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="m-0 flex-1 type-small opacity-75">
                {card.numbersHidden
                  ? t("console.playerCard.numbersHidden")
                  : t("console.playerCard.noStats")}
              </p>
            )}
            {facts.length > 0 ? (
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0 type-caption">
                {facts.map((f) => (
                  <li
                    key={f.key}
                    className="rounded-full border border-current/30 px-2 py-0.5"
                    title={f.label}
                  >
                    {f.value}
                  </li>
                ))}
              </ul>
            ) : null}
            {card.group ? <div className="truncate type-small opacity-70">{card.group}</div> : null}
          </div>
        </div>
      </div>
      <Button
        aria-controls={`${id}-front ${id}-back`}
        aria-label={
          flipped
            ? t("console.playerCard.flipToFront", { name: card.athleteName })
            : t("console.playerCard.flipToBack", { name: card.athleteName })
        }
        size="sm"
        variant="secondary"
        onPress={() => setFlipped((f) => !f)}
      >
        <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
        {flipped ? t("console.playerCard.showFront") : t("console.playerCard.showBack")}
      </Button>
    </div>
  );
}
