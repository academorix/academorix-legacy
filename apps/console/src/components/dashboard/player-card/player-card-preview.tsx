import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { holoCardDress } from "@academorix/brand/card-frames";
import type { PictogramName } from "@academorix/brand/pictograms";
import { PICTOGRAMS } from "@academorix/brand/pictograms";
import type { CardPortrait, PlayerCardView } from "@academorix/domain";
import { HoloPlayerCard } from "@academorix/web-ui";

import { Pictogram } from "../pictogram";
import { RoleAvatar } from "../role-avatar";
import { CardBody } from "./card-bodies";
import { portraitUri } from "./card-dress";
import { CARD_BLEED, CARD_H, CARD_RADIUS, CARD_W } from "./card-size";
import { SPECIAL_PICTOGRAM, specialLine, tierName } from "./card-words";

/**
 * The player card preview (front face): the shared holo player card (`HoloPlayerCard`,
 * `@academorix/web-ui`: HeroUI Pro `HoloCard` with the one face, the same component the website's
 * cards draw) dressed by the brand's one holo dressing (`holoCardDress`,
 * `@academorix/brand/card-frames`: the tier's frame and the sport's surface pattern as its texture)
 * — no rainbow foil, the palette never changes with the sport, and no sheen or glare on any tier
 * (owner, round 5). Layout comes from `buildPlayerCard()` (`SportConfig.card`); the middle switches
 * on `card.layout` (`CardBody`). Reduced motion: HoloCard stays flat on its own.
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
  // Literal colours for the texture (a data URI can't resolve CSS variables): the theme's own.
  const dress = holoCardDress(
    card.tier,
    card.pattern,
    resolvedTheme === "dark" ? "dark" : "light",
    {
      width: CARD_W,
      height: CARD_H,
      radius: CARD_RADIUS,
      bleed: CARD_BLEED,
    },
  );
  const { frame } = dress;
  const pictogram = (
    card.pictogram in PICTOGRAMS ? card.pictogram : "sport-other"
  ) as PictogramName;
  const uri = portrait ? portraitUri(portrait) : (photoUrl ?? null);
  const showPortrait = portrait !== undefined || Boolean(uri) || seed !== undefined;

  return (
    <HoloPlayerCard
      dress={dress}
      face={{
        pictogram: <Pictogram name={pictogram} size={20} />,
        sport: card.season ? `${card.sportName} · ${card.season}` : card.sportName,
        notches: frame.notches,
        tier: card.tier ? tierName(t, card.tier) : undefined,
        body: <CardBody card={card} edge={frame.token.edge} />,
        lines: (
          <>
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
                <Pictogram name={SPECIAL_PICTOGRAM[card.special.kind] ?? "schedule"} size={16} />
                <span className="min-w-0 truncate" title={specialLine(t, card.special)}>
                  <bdi dir="auto">{specialLine(t, card.special)}</bdi>
                </span>
              </div>
            ) : null}
          </>
        ),
        portrait: showPortrait ? (
          <Portrait
            character={character}
            edge={frame.token.edge}
            name={card.athleteName}
            seed={seed}
            sportKey={card.sportKey}
            uri={uri}
          />
        ) : null,
        name: card.athleteName,
        group: card.group,
      }}
      label={label ?? card.summary}
      patternSrc={dress.patternSrc}
      summary={card.summary}
    />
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
