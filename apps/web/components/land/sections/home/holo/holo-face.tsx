import { ArrowUp, Check, Thunderbolt } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";

import { PHOTOS, type PhotoId } from "@/lib/marketing/photos";

import { Pictogram } from "../../../brand/pictogram";
import { SportPattern } from "../../../brand/sport-pattern";
import type { HoloCardView } from "./card-model";

/** The slanted plate in the corner: a tier with its bars, or an outlined "Personal bests". */
function Plate({ plate }: { plate: HoloCardView["plate"] }) {
  return (
    <span className={cn("hc-plate", plate.outline && "pb")}>
      {plate.bars ? (
        <span className="n">
          {Array.from({ length: plate.bars }, (_, i) => (
            <i key={i} />
          ))}
        </span>
      ) : null}
      {plate.text}
    </span>
  );
}

/** The academy's crest on the card: the brand symbol on a night shield. Decorative. */
function Crest() {
  return (
    <span className="hc-crest">
      <Pictogram name="symbol" size={14} />
    </span>
  );
}

/** A staff member's official photo, small and round, with the verified mark. */
export function StaffFace({ id, size }: { id?: string; size: number }) {
  const meta = id && id in PHOTOS ? PHOTOS[id as PhotoId] : null;
  if (!meta) return null;
  return (
    <span className="hc-staff" style={{ width: size, height: size }}>
      <Image
        alt=""
        height={size * 2}
        sizes={`${size}px`}
        src={meta.src}
        style={{ objectPosition: meta.focus ?? "50% 30%" }}
        width={size * 2}
      />
      <span aria-hidden="true" className="hc-vf">
        <Check />
      </span>
    </span>
  );
}

/** The child on the front: a consented cut-out photo, or their own drawn character. */
function Portrait({ view }: { view: HoloCardView }) {
  const meta = view.photo && view.photo in PHOTOS ? PHOTOS[view.photo as PhotoId] : null;
  if (meta) {
    return (
      <Image
        alt=""
        className="hc-cut"
        height={544}
        sizes="250px"
        src={meta.src}
        style={{ objectPosition: "50% 0" }}
        width={500}
      />
    );
  }
  return (
    <span className="hc-avw">
      <Image unoptimized alt="" height={184} src={view.avatar} width={184} />
    </span>
  );
}

/** The light, the foil (Elite only), the one sweep (Elite only) and the edges over a face. */
function Finish({ view, back }: { view: HoloCardView; back?: boolean }) {
  return (
    <>
      {!back && view.foil ? <span className="hc-foil" /> : null}
      {!back && view.foil ? <span className="hc-sweep" /> : null}
      <span className="hc-sheen" />
      <span className="hc-in" />
      <span className="hc-edge" />
    </>
  );
}

/** The card's front: tier, sport, the big figure, the child, the stats and the foot. */
export function HoloFront({ view }: { view: HoloCardView }) {
  return (
    <span aria-hidden="true" className="hc-face hc-front">
      <SportPattern className="hc-pat" kind={view.pattern} strokeWidth={1.5} />
      <span className="hc-bars">
        <i />
        <i />
        <i />
      </span>
      <Portrait view={view} />
      <span className="hc-top">
        <Plate plate={view.plate} />
        <span className="hc-sport">
          <Pictogram name={view.pictogram} size={16} />
          {view.sportName}
        </span>
        <Crest />
      </span>
      <span className="hc-ovr">
        <b className={cn(view.bigWide && "w")}>{view.big}</b>
        <small>{view.bigSub}</small>
        {view.chips.length ? (
          <span className="hc-chips">
            {view.chips.map((c) => (
              <span key={c} className="hc-chip">
                {c}
              </span>
            ))}
          </span>
        ) : null}
      </span>
      <span className="hc-name">
        <span className="hc-acc">
          <i />
          <i />
          <i />
        </span>
        <b>{view.name}</b>
      </span>
      <span className={cn("hc-st", view.twoColumns && "c2")}>
        {view.stats.map((s) => (
          <span key={s.abbr}>
            <b>{s.value}</b>
            <small>{s.abbr}</small>
          </span>
        ))}
      </span>
      <span className="hc-ft">
        <span className="grow">{view.foot[0]}</span>
        <span>{view.foot[1]}</span>
      </span>
      <Finish view={view} />
    </span>
  );
}

/** The card's back: the season, every value as a bar, what was measured and the coach's note. */
export function HoloBack({ view, pbLabel }: { view: HoloCardView; pbLabel: string }) {
  const b = view.back;
  return (
    <span aria-hidden="true" className="hc-face hc-back">
      <SportPattern className="hc-pat" kind={view.pattern} strokeWidth={1.5} />
      <span className="hc-bk">
        <span className="hc-bh">
          <Plate plate={view.plate} />
          <span className="hc-sport">
            <Pictogram name={view.pictogram} size={16} />
            {b.sportLine}
          </span>
          <Crest />
        </span>
        <span className="hc-who">
          <Image unoptimized alt="" className="hc-av" height={40} src={view.avatar} width={40} />
          <span>
            <b>{view.name}</b>
            <small>{b.whoLine}</small>
          </span>
        </span>
        <span className="hc-lb">{b.period}</span>
        <span className="hc-kv">
          {b.totals.map((t) => (
            <span key={t.label}>
              <b>{t.value}</b>
              <small>{t.label}</small>
            </span>
          ))}
        </span>
        <span className="hc-lb">{b.rowsTitle}</span>
        <span className="hc-rows">
          {b.rows.map((r) => (
            <span key={r.label} className="hc-row">
              <span>{r.label}</span>
              <i>
                <u style={{ width: `${Math.min(100, Math.max(0, r.pct))}%` }} />
              </i>
              <b>
                {r.improved ? <ArrowUp /> : null}
                {r.pb ? <span className="hc-pbtag">{pbLabel}</span> : null}
                {r.value}
              </b>
            </span>
          ))}
        </span>
        {b.measured ? (
          <span className="hc-meas">
            <span>
              <Thunderbolt />
            </span>
            {b.measured}
          </span>
        ) : null}
        <span className="hc-q">
          <q>{b.quote}</q>
          <span>
            <StaffFace id={b.approvedBy.photo} size={24} />
            {b.approvedBy.line}
          </span>
        </span>
      </span>
      <Finish back view={view} />
    </span>
  );
}
