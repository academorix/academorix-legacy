"use client";

import { ArrowsRotateRight, Check } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useId, useState, type ReactNode } from "react";

import type { HoloCardView, HoloLabels, HoloTone } from "./card-model";
import { HoloCard } from "./holo-card";
import { HoloFront } from "./holo-face";

/**
 * The interactive part of `playerCardHolo`: the large card on its stage with the turn toggle, and
 * the radio cards that choose which child's card is shown. Choosing a card shows its front (and
 * plays the Elite card's one sweep of light again, the card being drawn anew).
 */
export function HoloStage({
  views,
  labels,
  ladder,
}: {
  views: readonly HoloCardView[];
  labels: HoloLabels;
  ladder: readonly { tone: HoloTone; name: string; bars: number; rule: string }[];
}) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const base = useId();
  const view = views[index] ?? views[0];
  if (!view) return null;
  const turnLabel = flipped ? labels.showFront : labels.showBack;

  return (
    <>
      <div className="hc-stage">
        <span aria-hidden="true" className="hc-slash">
          <i />
          <i />
          <i />
        </span>
        <p className="sr-only" id={`${base}-sr`}>
          {view.sr}
        </p>
        <HoloCard
          key={view.key}
          descriptionId={`${base}-sr`}
          flipped={flipped}
          label={turnLabel}
          pbLabel={labels.pb}
          view={view}
          onFlip={() => setFlipped((f) => !f)}
        />
        <div className="hc-ctrl">
          <Button
            aria-pressed={flipped}
            className="rounded-(--radius) whitespace-nowrap"
            size="sm"
            variant="outline"
            onPress={() => setFlipped((f) => !f)}
          >
            <ArrowsRotateRight aria-hidden="true" className="size-4" />
            {turnLabel}
          </Button>
          <p className="ld-small hc-hint text-muted">
            <span className="hc-hint-hover">{labels.hint}</span>
            <span className="hc-hint-touch">{labels.hintTouch ?? labels.hint}</span>
          </p>
        </div>
      </div>
      <Pickers
        ladder={ladder}
        labels={labels}
        picks={views.map((v, i) => (
          <label key={v.key} className="hc-pick">
            <input
              checked={i === index}
              className="sr-only"
              name={`${base}-pick`}
              type="radio"
              value={v.key}
              onChange={() => {
                setIndex(i);
                setFlipped(false);
              }}
            />
            <span aria-hidden="true" className="hc-ck">
              <Check />
            </span>
            <span aria-hidden="true" className="hc-mini">
              <span className={cn("hc-card", `t-${v.tone}`)}>
                <HoloFront view={v} />
              </span>
            </span>
            <span className="hc-pn">
              <b>{v.name}</b>
              <small>{v.pickLine}</small>
            </span>
          </label>
        ))}
      />
    </>
  );
}

/** "Pick a card" with the radio cards, and "How a tier is earned" with the ladder. */
function Pickers({
  labels,
  picks,
  ladder,
}: {
  labels: HoloLabels;
  picks: ReactNode[];
  ladder: readonly { tone: HoloTone; name: string; bars: number; rule: string }[];
}) {
  const id = useId();
  return (
    <div className="hc-row2">
      <div className="flex min-w-0 flex-col gap-1.5">
        <h3 className="ld-h4" id={`${id}-pick`}>
          {labels.pickTitle}
        </h3>
        {labels.pickBody ? <p className="ld-small text-muted">{labels.pickBody}</p> : null}
        <div aria-labelledby={`${id}-pick`} className="hc-picks" role="radiogroup">
          {picks}
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <h3 className="ld-h4">{labels.ladderTitle}</h3>
        {labels.ladderBody ? <p className="ld-small text-muted">{labels.ladderBody}</p> : null}
        <ul className="hc-ladder">
          {ladder.map((t) => (
            <li key={t.tone} className="hc-tier">
              <span aria-hidden="true" className={cn("hc-tsw", `t-${t.tone}`)}>
                <span className="n">
                  {Array.from({ length: t.bars }, (_, i) => (
                    <i key={i} />
                  ))}
                </span>
                <b>{t.name}</b>
                {t.tone === "elite" ? <span className="hc-foil" /> : null}
              </span>
              <span>{t.name}</span>
              <small>{t.rule}</small>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
