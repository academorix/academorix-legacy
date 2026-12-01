import { useT } from "@/components/i18n/i18n";
import { useTheme } from "@/components/theme/theme";
import { tierFrame } from "@academorix/brand/card-frames";
import type { PictogramName } from "@academorix/brand/pictograms";
import { PICTOGRAMS } from "@academorix/brand/pictograms";
import { tierHasSheen, type CardPortrait, type PlayerCardView } from "@academorix/domain";
import { HoloCard } from "@heroui-pro/react/holo-card";

import { Pictogram } from "../pictogram";
import { RoleAvatar } from "../role-avatar";
import { CardBody, Notches } from "./card-bodies";
import { portraitUri } from "./card-dress";
import { CARD_BLEED, CARD_H, CARD_RADIUS, CARD_W } from "./card-size";
import { SPECIAL_PICTOGRAM, specialLine, tierName } from "./card-words";
import { sportPatternDataUri } from "./sport-surface";

/**
 * The player card preview (front face): HeroUI Pro `HoloCard` (tilt + light on pointer) dressed
 * in the brand's tier frame and the sport's surface pattern as its texture — no rainbow foil, the
 * palette never changes with the sport. Layout comes from `buildPlayerCard()`
 * (`SportConfig.card`); this only switches on `card.layout`. Only the Elite tier carries the
 * light sheen. Reduced motion: HoloCard stays flat on its own (it reads `prefers-reduced-motion`).
 *
 * The picture comes from `portrait` (the server's consent-checked portrait) or, for the assessment
 * preview, `photoUrl`. Where no photo may be shown it is the athlete's character (`RoleAvatar`,
 * from `seed` = the athlete's id, or the one they built), never a drawn silhouette. Hand it a card
 * already dressed by `dressCard()` so hidden numbers and a special card are applied.
 */
export function PlayerCardPreview({
  card,
  photoUrl,
  portrait,
  seed,
  character,
  label,
}: {
  card: PlayerCardView;
  /** The figure's accessible name where the default summary would repeat one beside it. */
  label?: string;
  /** A photo URL (the assessment preview). Ignored when `portrait` is given. */
  photoUrl?: string | null;
  /** The consent-checked portrait; a silhouette shows the athlete's character, never a photo. */
  portrait?: CardPortrait;
  /** The athlete's id (or, for a sample, a fixed fictional one): picks their default character. */
  seed?: string;
  /** The character the athlete built (`athlete.avatar`); the seeded one without it. */
  character?: unknown;
}) {
  const t = useT();
  const { resolvedTheme } = useTheme();
  const frame = tierFrame(card.tier);
  // Literal colours for the texture (a data URI can't resolve CSS variables): the theme's own.
  const texture = sportPatternDataUri(
    card.pattern,
    (resolvedTheme === "dark" ? frame.dark : frame.light).pattern,
  );
  const pictogram = (
    card.pictogram in PICTOGRAMS ? card.pictogram : "sport-other"
  ) as PictogramName;
  const uri = portrait ? portraitUri(portrait) : (photoUrl ?? null);
  const showPortrait = portrait !== undefined || Boolean(uri) || seed !== undefined;

  return (
    <figure aria-label={label ?? card.summary} className="m-0">
      <HoloCard
        gradient={frame.gradient}
        patternSize="240px 120px"
        patternSrc={texture}
        style={
          {
            "--holo-card-width": `${CARD_W}px`,
            "--holo-card-height": `${CARD_H}px`,
            "--holo-card-radius": `${CARD_RADIUS}px`,
            "--holo-card-bleed": `${CARD_BLEED}px`,
            "--holo-card-inset-color": frame.token.edge,
            "--holo-card-texture-opacity": "0.35",
            "--holo-card-pattern-opacity": "0.5",
          } as React.CSSProperties
        }
      >
        <HoloCard.Rotator>
          <HoloCard.Frame>
            <HoloCard.Surface
              style={{
                outline: `${frame.edgeWidth}px solid ${frame.token.edge}`,
                outlineOffset: -frame.edgeWidth,
              }}
            >
              <HoloCard.Pattern />
              <HoloCard.Inset />
              <HoloCard.Content>
                <div
                  className="flex h-full w-full flex-col gap-3 p-5"
                  style={{ color: frame.token.ink }}
                >
                  <div className="flex items-center gap-2">
                    <Pictogram name={pictogram} size={20} />
                    <span className="flex-1 truncate type-caption font-semibold uppercase tracking-wider opacity-75">
                      {card.sportName}
                      {card.season ? ` · ${card.season}` : ""}
                    </span>
                    <Notches count={frame.notches} color={frame.token.edge} />
                    {card.tier ? (
                      <span className="type-caption font-bold uppercase">
                        {tierName(t, card.tier)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex-1">
                    <CardBody card={card} edge={frame.token.edge} />
                  </div>
                  {card.ratedAgainst && !card.numbersHidden ? (
                    <div className="type-caption opacity-75">
                      {t("mobile.playerCard.card.ratedAgainst", { name: card.ratedAgainst })}
                    </div>
                  ) : null}
                  {card.special ? (
                    <div
                      className="flex min-w-0 items-center gap-1.5 rounded-control border px-2 py-1 type-caption font-bold"
                      style={{ borderColor: frame.token.edge }}
                    >
                      <Pictogram
                        name={SPECIAL_PICTOGRAM[card.special.kind] ?? "schedule"}
                        size={16}
                      />
                      <span className="min-w-0 truncate" title={specialLine(t, card.special)}>
                        <bdi dir="auto">{specialLine(t, card.special)}</bdi>
                      </span>
                    </div>
                  ) : null}
                  <div className="flex items-end gap-3">
                    {showPortrait ? (
                      <Portrait
                        character={character}
                        edge={frame.token.edge}
                        name={card.athleteName}
                        seed={seed}
                        sportKey={card.sportKey}
                        uri={uri}
                      />
                    ) : null}
                    <div className="min-w-0">
                      <div
                        className="truncate font-[family-name:var(--font-display)] type-h2 font-extrabold uppercase"
                        title={card.athleteName}
                      >
                        <bdi dir="auto">{card.athleteName}</bdi>
                      </div>
                      {card.group ? (
                        <div className="truncate type-small opacity-70" title={card.group}>
                          <bdi dir="auto">{card.group}</bdi>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </HoloCard.Content>
              {tierHasSheen(card.tier) ? <HoloCard.Shine /> : null}
            </HoloCard.Surface>
          </HoloCard.Frame>
        </HoloCard.Rotator>
      </HoloCard>
      <figcaption className="sr-only">{card.summary}</figcaption>
    </figure>
  );
}

/** The portrait tile: the picture, or the athlete's character when no photo may be shown. */
function Portrait({
  uri,
  edge,
  name,
  seed,
  sportKey,
  character,
}: {
  uri: string | null;
  edge: string;
  name: string;
  seed?: string;
  sportKey: string;
  character?: unknown;
}) {
  if (!uri)
    return (
      <RoleAvatar
        decorative
        avatar={character}
        className="size-14 shrink-0"
        name={name}
        role="athlete"
        seed={seed}
        sportKey={sportKey}
      />
    );
  return (
    <img
      alt=""
      className="size-14 shrink-0 rounded-surface object-cover"
      src={uri}
      style={{ outline: `2px solid ${edge}` }}
    />
  );
}
