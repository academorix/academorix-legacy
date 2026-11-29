import { useT } from "@/components/i18n/i18n";
import { beltSwatch } from "@academorix/brand/card-frames";
import type { CardStat, PlayerCardView } from "@academorix/domain";
import type { ReactNode } from "react";

import { tierName } from "./card-words";

/*
 * The card face's bodies, one per `card.layout` (the player-card-preview shell switches on the
 * layout only, never on a sport's name). Every word is a key; every number arrives already
 * formatted by the domain's view model. A card whose numbers are hidden (`card.numbersHidden`)
 * has had them removed from the view model itself, so the bodies show the tier only.
 */

const DASH = "—";

/** The little notches cut in a tier's frame: one for Bronze … four for Elite. */
export function Notches({ count, color }: { count: number; color: string }) {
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

function Big({ children }: { children: ReactNode }) {
  return (
    <div className="font-[family-name:var(--font-display)] type-display-xl font-black italic leading-none tabular-nums">
      {children}
    </div>
  );
}

function Grid({ stats }: { stats: readonly CardStat[] }) {
  return (
    <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-1">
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
  rows: readonly { key: string; label: string; value: string; note?: ReactNode }[];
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

/** Numbers hidden for this age: the tier word and what is not a number (position, belt). */
function TierOnly({ card }: { card: PlayerCardView }) {
  const t = useT();
  const position = "position" in card ? card.position : null;
  return (
    <div className="flex flex-col gap-2">
      <div className="font-[family-name:var(--font-display)] type-display font-black uppercase italic leading-none">
        {card.tier ? tierName(t, card.tier) : t("console.playerCard.face.tierOnly")}
      </div>
      {position ? <div className="type-small font-bold">{position}</div> : null}
      {card.tier ? (
        <div className="type-caption opacity-75">{t("console.playerCard.face.tierOnly")}</div>
      ) : null}
    </div>
  );
}

export function CardBody({ card, edge }: { card: PlayerCardView; edge: string }) {
  const t = useT();
  if (
    card.numbersHidden &&
    card.layout !== "belt" // a belt is not a number: it stays, only its techniques go
  )
    return <TierOnly card={card} />;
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
                  {t("mobile.playerCard.card.ladder", {
                    rank: card.ladder.rank,
                    of: card.ladder.of,
                  })}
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
                {card.headline.deltaDisplay
                  ? ` · ${t("console.playerCard.deltaSeconds", { delta: card.headline.deltaDisplay })}`
                  : ""}
              </div>
            </div>
          ) : (
            <div className="type-small opacity-75">{t("mobile.playerCard.card.noTimes")}</div>
          )}
          <Rows
            rows={card.events.map((e) => ({
              key: e.key,
              label: t("console.playerCard.laneEvent", { distance: e.distance, stroke: e.stroke }),
              value: e.display,
              note: e.isNewPb ? t("mobile.playerCard.card.pb") : e.deltaDisplay,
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
            <span className="pb-2 type-small font-bold">
              {t("mobile.playerCard.card.levelOf", { of: card.of })}
            </span>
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
          ) : (
            <div className="type-small opacity-75">{t("mobile.playerCard.card.noPbs")}</div>
          )}
          <Rows
            rows={card.events.map((e) => ({
              key: e.key,
              label: e.label,
              value: e.display,
              note: e.improved ? (
                <>
                  <span aria-hidden>▲ </span>
                  {t("mobile.playerCard.card.pb")}
                  <span className="sr-only"> {t("console.playerCard.improved")}</span>
                </>
              ) : null,
            }))}
          />
        </div>
      );
  }
}
