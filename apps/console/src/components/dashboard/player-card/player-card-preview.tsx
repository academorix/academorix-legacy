import { useT } from "@/lib/i18n";
import { beltSwatch, tierFrame } from "@academorix/brand/card-frames";
import type { PictogramName } from "@academorix/brand/pictograms";
import { PICTOGRAMS } from "@academorix/brand/pictograms";
import type { CardStat, PlayerCardView } from "@academorix/domain";
import { HoloCard } from "@heroui-pro/react/holo-card";
import type { ReactNode } from "react";

import { Pictogram } from "../pictogram";
import { sportPatternDataUri } from "./sport-surface";

/**
 * The player card preview on the athlete profile: HeroUI Pro `HoloCard` (tilt + light on
 * pointer) dressed in the brand's tier frame and the sport's surface pattern as its texture —
 * no rainbow foil, the palette never changes with the sport. Layout comes from
 * `buildPlayerCard()` (`SportConfig.card`); this only switches on `card.layout`.
 * Reduced motion: HoloCard stays flat on its own (it reads `prefers-reduced-motion`).
 */
export function PlayerCardPreview({
  card,
  photoUrl,
}: {
  card: PlayerCardView;
  /** The athlete's photo, shown on the card beside the name. */
  photoUrl?: string | null;
}) {
  const frame = tierFrame(card.tier);
  // Literal colours for the texture (a data URI can't resolve CSS variables).
  const texture = sportPatternDataUri(card.pattern, frame.light.pattern);
  const pictogram = (
    card.pictogram in PICTOGRAMS ? card.pictogram : "sport-other"
  ) as PictogramName;

  return (
    <figure aria-label={card.summary} className="m-0">
      <HoloCard
        gradient={frame.gradient}
        patternSize="240px 120px"
        patternSrc={texture}
        style={
          {
            "--holo-card-width": "260px",
            "--holo-card-height": "380px",
            "--holo-card-radius": "12px",
            "--holo-card-bleed": "16px",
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
                    {card.tierLabel ? (
                      <span className="type-caption font-bold uppercase">{card.tierLabel}</span>
                    ) : null}
                  </div>
                  <div className="flex-1">
                    <Body card={card} edge={frame.token.edge} />
                  </div>
                  <div className="flex items-end gap-3">
                    {photoUrl ? (
                      <img
                        alt=""
                        className="size-14 shrink-0 rounded-surface object-cover"
                        style={{ outline: `2px solid ${frame.token.edge}` }}
                        src={photoUrl}
                      />
                    ) : null}
                    <div className="min-w-0">
                      <div className="truncate font-[family-name:var(--font-display)] type-h2 font-extrabold uppercase">
                        {card.athleteName}
                      </div>
                      {card.group ? (
                        <div className="truncate type-small opacity-70">{card.group}</div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </HoloCard.Content>
              <HoloCard.Shine />
            </HoloCard.Surface>
          </HoloCard.Frame>
        </HoloCard.Rotator>
      </HoloCard>
      <figcaption className="sr-only">{card.summary}</figcaption>
    </figure>
  );
}

function Notches({ count, color }: { count: number; color: string }) {
  return (
    <svg aria-hidden height={10} width={count * 9}>
      {Array.from({ length: count }, (_, i) => {
        const x = i * 9;
        return (
          <polygon key={i} fill={color} points={`${x + 2.1},0 ${x + 7},0 ${x + 4.9},10 ${x},10`} />
        );
      })}
    </svg>
  );
}

const DASH = "—";

function Big({ children }: { children: ReactNode }) {
  return (
    <div className="font-[family-name:var(--font-display)] type-display-xl font-black italic leading-none tabular-nums">
      {children}
    </div>
  );
}

function Grid({ stats }: { stats: readonly CardStat[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
      {stats.map((s) => (
        <div key={s.key} className="flex items-baseline gap-1.5" title={s.label}>
          <dd className="m-0 font-[family-name:var(--font-display)] type-h2 font-extrabold tabular-nums">
            {s.display}
          </dd>
          <dt className="type-caption opacity-75">
            {s.abbr}
            {s.delta ? <span className="ms-1">{s.delta > 0 ? `+${s.delta}` : s.delta}</span> : null}
          </dt>
        </div>
      ))}
    </dl>
  );
}

function Rows({
  rows,
}: {
  rows: readonly { key: string; label: string; value: string; note?: string | null }[];
}) {
  return (
    <ul className="m-0 list-none p-0 type-small">
      {rows.map((r) => (
        <li
          key={r.key}
          className="flex items-baseline justify-between border-t border-current/15 py-1 first:border-t-0"
        >
          <span className="opacity-80">{r.label}</span>
          <span className="tabular-nums">
            {r.note ? <span className="me-2 type-caption font-semibold">{r.note}</span> : null}
            <span className="font-semibold">{r.value}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Body({ card, edge }: { card: PlayerCardView; edge: string }) {
  const t = useT();
  switch (card.layout) {
    case "rating":
      return (
        <div className="flex items-center gap-4">
          <div className="text-center">
            <Big>{card.overall ?? DASH}</Big>
            {card.position ? <div className="type-small font-bold">{card.position}</div> : null}
          </div>
          <Grid stats={card.stats} />
        </div>
      );
    case "ladder":
      return (
        <div className="flex flex-col gap-2">
          <div className="flex items-end gap-3">
            <Big>{card.overall ?? DASH}</Big>
            <div className="pb-2 type-small">
              {card.ladder ? (
                <div className="font-bold">
                  Ladder #{card.ladder.rank} of {card.ladder.of}
                </div>
              ) : null}
              {card.plays ? <div className="opacity-75">{card.plays}</div> : null}
            </div>
          </div>
          <Grid stats={card.stats} />
        </div>
      );
    case "statLine":
      return (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <Big>{card.overall ?? DASH}</Big>
            {card.position ? <div className="type-small font-bold">{card.position}</div> : null}
          </div>
          <dl className="m-0 flex justify-between border-y py-1" style={{ borderColor: edge }}>
            {card.line.map((l) => (
              <div key={l.key} className="text-center" title={l.label}>
                <dd className="m-0 type-body-lg font-bold tabular-nums">{l.display}</dd>
                <dt className="type-caption opacity-75">{l.abbr}</dt>
              </div>
            ))}
          </dl>
          <Grid stats={card.skills} />
        </div>
      );
    case "lane":
      return (
        <div className="flex flex-col gap-2">
          {card.headline ? (
            <div>
              <Big>{card.headline.display}</Big>
              <div className="type-small font-bold">
                {card.headline.label}
                {card.headline.deltaDisplay ? ` · ${card.headline.deltaDisplay}s` : ""}
              </div>
            </div>
          ) : (
            <div className="type-small opacity-75">{t("mobile.playerCard.card.noTimes")}</div>
          )}
          <Rows
            rows={card.events.map((e) => ({
              key: e.key,
              label: `${e.distance}m ${e.stroke}`,
              value: e.display,
              note: e.isNewPb ? "PB" : e.deltaDisplay,
            }))}
          />
        </div>
      );
    case "belt": {
      const p = card.progress;
      const swatch = beltSwatch(p.belt);
      return (
        <div className="flex flex-col gap-2">
          <div
            className="flex h-8 items-center justify-end gap-1 rounded-control pe-3"
            style={{
              background: swatch ?? "transparent",
              border: `1px ${swatch ? "solid" : "dashed"} ${edge}`,
            }}
          >
            {Array.from({ length: p.maxStripes }, (_, i) => (
              <span
                key={i}
                className="h-full w-1.5"
                style={{ background: i < p.stripes ? "currentColor" : "transparent" }}
              />
            ))}
          </div>
          <div className="flex items-baseline justify-between">
            <span className="type-body-lg font-bold">
              {t("console.playerCard.belt", { belt: p.belt ?? DASH })}
            </span>
            <span className="type-data tabular-nums opacity-75">
              {t("console.playerCard.stripes", { count: p.stripes, max: p.maxStripes })}
            </span>
          </div>
          <div className="type-small font-semibold">
            {p.isTop
              ? t("console.playerCard.topBelt")
              : p.readyToGrade
                ? t("console.playerCard.readyToGrade", { next: p.next ?? DASH })
                : t("console.playerCard.nextBelt", { next: p.next ?? DASH })}
            {card.nextGrading ? ` · ${card.nextGrading}` : ""}
          </div>
          <Grid stats={card.techniques} />
        </div>
      );
    }
    case "level":
      return (
        <div className="flex flex-col gap-2">
          <div className="flex items-end gap-2">
            <Big>{card.level ?? DASH}</Big>
            <span className="pb-2 type-small font-bold">Level · of {card.of}</span>
          </div>
          <Rows
            rows={card.apparatus.map((s) => ({ key: s.key, label: s.label, value: s.display }))}
          />
        </div>
      );
    case "pbBoard":
      return (
        <div className="flex flex-col gap-2">
          {card.best ? (
            <div>
              <Big>{card.best.display}</Big>
              <div className="type-small font-bold">{card.best.label}</div>
            </div>
          ) : null}
          <Rows
            rows={card.events.map((e) => ({
              key: e.key,
              label: e.label,
              value: e.display,
              note: e.improved ? "▲ PB" : null,
            }))}
          />
        </div>
      );
  }
}
