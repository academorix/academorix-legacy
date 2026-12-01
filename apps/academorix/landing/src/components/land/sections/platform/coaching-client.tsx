"use client";

/**
 * The coaching band's island (`platformCoaching`, ACA-2306): the sport picker (HeroUI
 * `ToggleButtonGroup`, one choice) and the card's turn button. Everything a sport changes (the card's
 * line and stats, the board's surface, the sport's words) was worked out on the server from the sport
 * registry and handed in, one view per sport; this only chooses which one shows.
 *
 * The card turns over on its button (a visible control, for keyboard and touch), never on hover; under
 * reduced motion the faces crossfade instead (src/styles/land/platform.css). The two moving tokens on the
 * board drift into place once on view (`RunOnView`); changing sport swaps the words and the surface.
 */
import { ToggleButton, ToggleButtonGroup } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useState, type ReactNode } from "react";

import { RunOnView } from "./run-client";

/** One sport, as the card and the board show it (all words in the page's language). */
export interface CoachingView {
  key: string;
  label: string;
  /** "Football · Position: Midfield". */
  meta: string;
  stats: { abbr: string; value: string }[];
  /** "Training: Training · Event: Match …", each pair. */
  terms: { label: string; value: string }[];
  /** The sport's surface, drawn on the server (`SportPattern`). */
  surface: ReactNode;
}

/** Where the board's tokens stand (percent), and which two drift in. Decorative. */
const TOKENS = [
  { x: 22, y: 50, n: "1" },
  { x: 40, y: 30, n: "4", mv: true },
  { x: 40, y: 70, n: "6", mv: true },
  { x: 58, y: 50, n: "8" },
  { x: 72, y: 36, n: "2", other: true },
  { x: 76, y: 64, n: "5", other: true },
] as const;

export function CoachingStage({
  sportsLabel,
  views,
  card,
  turnLabel,
  boardLabel,
  boardLink,
}: {
  sportsLabel: string;
  views: readonly CoachingView[];
  card: {
    label: string;
    level: string;
    percent: number;
    skill: string;
    backTitle: string;
    backBody: string;
    backStats: { value: string; label: string }[];
  };
  turnLabel: string;
  boardLabel: string;
  /** The link under the board (drawn on the server). */
  boardLink: ReactNode;
}) {
  const [key, setKey] = useState(views[0]?.key ?? "");
  const [back, setBack] = useState(false);
  const view = views.find((v) => v.key === key) ?? views[0];
  if (!view) return null;
  return (
    <>
      {views.length > 1 ? (
        <ToggleButtonGroup
          disallowEmptySelection
          aria-label={sportsLabel}
          className="pf-co-sports"
          selectedKeys={[view.key]}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const [next] = [...keys];
            if (typeof next === "string") setKey(next);
          }}
        >
          {views.map((v, i) => (
            <ToggleButton key={v.key} id={v.key}>
              {i ? <ToggleButtonGroup.Separator /> : null}
              {v.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      ) : null}
      <div className="pf-co">
        <div className="pf-co-card-col">
          <div aria-label={card.label} className={cn("pf-flip", back && "is-back")} role="group">
            <div className="pf-flip-in">
              <div aria-hidden={back || undefined} className="pf-cf is-front">
                <span className="pf-cf-meta">{view.meta}</span>
                <span className="pf-cf-lv">{card.level}</span>
                <span aria-hidden="true" className="pf-cf-bar">
                  <i style={{ inlineSize: `${Math.min(100, Math.max(0, card.percent))}%` }} />
                </span>
                <span className="pf-cf-skill">{card.skill}</span>
                <span className="pf-cf-stats">
                  {view.stats.map((s) => (
                    <span key={s.abbr}>
                      <b>{s.value}</b>
                      <small>{s.abbr}</small>
                    </span>
                  ))}
                </span>
              </div>
              <div aria-hidden={!back || undefined} className="pf-cf is-back">
                <b className="pf-cf-bt">{card.backTitle}</b>
                <span className="pf-cf-bb">{card.backBody}</span>
                <span className="pf-cf-stats">
                  {card.backStats.map((s) => (
                    <span key={s.label}>
                      <b>{s.value}</b>
                      <small>{s.label}</small>
                    </span>
                  ))}
                </span>
              </div>
            </div>
          </div>
          <ToggleButton className="pf-flip-btn" isSelected={back} onChange={setBack}>
            {turnLabel}
          </ToggleButton>
        </div>
        <div className="pf-co-board-col">
          <RunOnView className="pf-co-board" label={boardLabel} role="img">
            {view.surface}
            {TOKENS.map((t) => (
              <span
                key={t.n}
                aria-hidden="true"
                className={cn(
                  "pf-tok",
                  "other" in t && t.other && "is-other",
                  "mv" in t && t.mv && "is-mv",
                )}
                style={{ insetInlineStart: `${t.x}%`, insetBlockStart: `${t.y}%` }}
              >
                {t.n}
              </span>
            ))}
          </RunOnView>
          <p className="pf-co-terms">
            {view.terms.map((t, i) => (
              <span key={t.label}>
                {i ? <i aria-hidden="true">·</i> : null}
                {t.label}: <b>{t.value}</b>
              </span>
            ))}
          </p>
          {boardLink}
        </div>
      </div>
    </>
  );
}
