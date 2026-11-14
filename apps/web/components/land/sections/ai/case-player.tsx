"use client";

/**
 * Academorix AI at work, as cases: a tab per case, one large stage, and the case's steps beside it.
 * The steps play one after another (a progress bar fills under the current one), then the next case
 * starts; it pauses on hover, focus, off screen, a hidden tab or the Pause button, and under reduced
 * motion it stays put with manual tabs and steps (docs/standards/ui.md, Carousels). Every case's
 * words are in the page (inactive panels are mounted and hidden), so nothing depends on playing.
 *
 * `/ai#vision` (or any case's anchor, and the older `/ai` anchors) opens that case.
 */
import type { IllustrationShape } from "@academorix/brand/illustrations";
import { Pause, Play } from "@gravity-ui/icons";
import { useEffect, useRef, useState } from "react";
import { Button, Tab, TabList, TabPanel, Tabs, type Key } from "react-aria-components";

import type { AiSceneKey } from "@/lib/marketing/content/schema/land/ai";

import { useAutoplay } from "./autoplay";
import { Stage } from "./stage";

export interface CaseStep {
  label: string;
  title: string;
  body: string;
  specs: string[];
  scene: AiSceneKey;
}

export interface CaseData {
  anchor: string;
  number: string;
  label: string;
  time: string;
  title: string;
  titleMark?: string;
  lede: string;
  steps: CaseStep[];
}

/** Older anchors of `/ai` and the case they open now. */
const LEGACY: Record<string, string> = {
  engine: "how-it-works",
  "data-out": "assistant",
  "coach-assistant": "assistant",
  "academy-assistant": "assistant",
  "athlete-assistant": "assistant",
  "parent-summaries": "assistant",
  "ai-coach": "assistant",
  "ai-owner": "assistant",
  "ai-athlete": "assistant",
  "ai-parent": "assistant",
  "video-analysis": "vision",
  "ai-video": "vision",
  principles: "safety",
  "ai-principles": "safety",
};

const STEP_MS = 6500;
/** The first step of a case also carries the bars' swarm and shape. */
const FIRST_STEP_MS = 8500;

function Marked({ title, mark }: { title: string; mark?: string }) {
  const i = mark ? title.indexOf(mark) : -1;
  if (!mark || i < 0) return title;
  return (
    <>
      {title.slice(0, i)}
      <span className="ld-hl">{mark}</span>
      {title.slice(i + mark.length)}
    </>
  );
}

export function CasePlayer({
  cases,
  shapes,
  stageText,
  credits,
  photoSrc,
  tabsLabel,
  pauseLabel,
  playLabel,
  stepLabel,
  specsLabel,
}: {
  cases: CaseData[];
  /** The brand illustration each case's bars take the shape of. */
  shapes: (readonly IllustrationShape[])[];
  stageText: Readonly<Record<string, string>>;
  credits: number[];
  photoSrc: string;
  tabsLabel: string;
  pauseLabel: string;
  playLabel: string;
  stepLabel: string;
  specsLabel: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ c: 0, s: 0 });
  const auto = useAutoplay(root);
  const current = cases[at.c] ?? cases[0]!;
  const step = current.steps[at.s] ?? current.steps[0]!;

  const go = (c: number, s = 0) => setAt({ c: (c + cases.length) % cases.length, s });
  const next = () =>
    at.s + 1 < current.steps.length ? setAt({ c: at.c, s: at.s + 1 }) : go(at.c + 1, 0);

  // `/ai#vision` and the older anchors open their case.
  useEffect(() => {
    const open = () => {
      let hash = "";
      try {
        hash = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        return;
      }
      const target = LEGACY[hash] ?? hash;
      const c = cases.findIndex((x) => x.anchor === target);
      if (c >= 0) setAt({ c, s: 0 });
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [cases]);

  const choose = (k: Key) => {
    const c = cases.findIndex((x) => x.anchor === k);
    if (c < 0 || c === at.c) return;
    go(c, 0);
    window.history.replaceState(window.history.state, "", `#${cases[c]!.anchor}`);
  };

  const caption = `${current.number} ${current.label} · ${Number(current.number)}.${at.s + 1} ${step.label}`;

  return (
    <div ref={root} className="aj-player">
      <Tabs selectedKey={current.anchor} onSelectionChange={choose}>
        <div className="aj-player-top">
          <TabList aria-label={tabsLabel} className="aj-cases">
            {cases.map((c) => (
              <Tab key={c.anchor} className="aj-case" id={c.anchor}>
                <span aria-hidden="true" className="aj-case-n">
                  {c.number}
                </span>
                {c.label}
              </Tab>
            ))}
          </TabList>
          {auto.reduced ? null : (
            <Button
              aria-label={auto.playing ? pauseLabel : playLabel}
              className="aj-play"
              onPress={() => auto.setPlaying(!auto.playing)}
            >
              {auto.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            </Button>
          )}
        </div>
        <div className="aj-player-body">
          <div className="aj-player-stage">
            <Stage
              caption={caption}
              credits={credits}
              intro={shapes[at.c]}
              introKey={at.c}
              moving={auto.running}
              photoSrc={photoSrc}
              scene={step.scene}
              text={stageText}
            />
          </div>
          <div className="aj-player-panels">
            {cases.map((c, ci) => (
              <TabPanel key={c.anchor} shouldForceMount className="aj-case-panel" id={c.anchor}>
                <p className="aj-meta">
                  <span dir="ltr">{c.number}</span>
                  <span aria-hidden="true" className="aj-meta-sep" />
                  {c.time}
                </p>
                <h3 className="ld-h2 aj-case-title">
                  <Marked mark={c.titleMark} title={c.title} />
                </h3>
                <p className="aj-case-lede">{c.lede}</p>
                <ol className="aj-steps">
                  {c.steps.map((st, si) => {
                    const on = ci === at.c && si === at.s;
                    const done = ci === at.c && si < at.s;
                    return (
                      <li key={st.scene} className="aj-step-item" data-on={on ? "" : undefined}>
                        <Button
                          aria-controls={`${c.anchor}-step-${si + 1}`}
                          aria-current={on ? "step" : undefined}
                          className="aj-step-btn"
                          onPress={() => setAt({ c: ci, s: si })}
                        >
                          <span className="aj-step-n" dir="ltr">
                            <span className="sr-only">{stepLabel} </span>
                            {`${Number(c.number)}.${si + 1}`}
                          </span>
                          <span className="aj-step-label" data-text={st.title}>
                            <span>{st.title}</span>
                          </span>
                          <span aria-hidden="true" className="aj-prog">
                            {on && !auto.reduced ? (
                              <i
                                key={`${ci}-${si}`}
                                data-run={auto.running ? "" : undefined}
                                style={{
                                  animationDuration: `${si === 0 ? FIRST_STEP_MS : STEP_MS}ms`,
                                }}
                                onAnimationEnd={next}
                              />
                            ) : done || (on && auto.reduced) ? (
                              <i className="aj-prog-done" />
                            ) : null}
                          </span>
                        </Button>
                      </li>
                    );
                  })}
                </ol>
                {/* Every step's words, stacked in one place: the box keeps the size of the longest,
                    so the page never moves as the steps play. */}
                <div className="aj-step-details">
                  {c.steps.map((st, si) => {
                    const on = ci === at.c && si === at.s;
                    return (
                      <div
                        key={st.scene}
                        aria-hidden={on ? undefined : true}
                        className="aj-step-more"
                        data-on={on ? "" : undefined}
                        id={`${c.anchor}-step-${si + 1}`}
                        inert={!on}
                      >
                        <p>{st.body}</p>
                        {st.specs.length ? (
                          <>
                            <p className="aj-specs-h">{specsLabel}</p>
                            <ul className="aj-specs-list">
                              {st.specs.map((sp) => (
                                <li key={sp}>{sp}</li>
                              ))}
                            </ul>
                          </>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </TabPanel>
            ))}
          </div>
        </div>
      </Tabs>
    </div>
  );
}
