"use client";

/**
 * The hero's sport carousel: one session photo per sport, each dissolving into the brand's bars,
 * with one thing Academorix AI prepared for that sport on a card over the photo. The library Tabs
 * name the sports (arrow keys move between them); it moves on every 6 s (a progress line in each tab shows the wait) and pauses
 * on keyboard focus, a mouse resting over it, off screen, a hidden tab or the Pause button; under reduced motion it stays on the first sport with manual tabs
 * (apps/academorix/help/src/internal/standards/ui.md 5g.11, Carousels). The box never changes size.
 *
 * Only the slide shown and the next one are loaded; the first is the page's largest paint.
 *
 * Each card reads as a message from Academorix AI (ACA-2319), in the brand's AI look only
 * (apps/academorix/help/src/internal/standards/ui.md, "Academorix AI"): the one AI edge around it, the mark on a volt tile beside
 * the sender's name with the moment under it, the message, and the AI label under a hairline with
 * the small mark, as under any text AI wrote.
 */
import { Pause, Play } from "@gravity-ui/icons";
import { Button, Tabs } from "@heroui/react";
import Image from "next/image";
import { useCallback, useRef, useState, type ReactNode } from "react";
import type { Key } from "react-aria-components";

import { AiMark } from "#components/land/brand/ai-mark";
import { TabProgress, tabProgressState } from "#components/land/util/tab-progress";
import { useAutoplay } from "./autoplay";
import { HeroField, type SubjectBox } from "./hero-field";

/** How long a sport holds before the carousel moves on by itself. */
const HOLD_MS = 6000;

/**
 * The card's time stamp and scene, from the slide's moment ("Thursday, 07:10. Lina's morning session
 * at the pool."): the words are the document's, only split in two. A moment with no clock time in
 * its first sentence is shown whole as the scene.
 */
export function splitMoment(moment: string): { time?: string; scene: string } {
  const m = /^(.{0,40}?\d{1,2}:\d{2})[.。]\s+(.+)$/su.exec(moment.trim());
  return m ? { time: m[1]!, scene: m[2]! } : { scene: moment };
}

export interface HeroSlide {
  key: string;
  /** The sport's name in the page language. */
  name: string;
  src: string;
  alt: string;
  focus: string;
  /** Where the athlete stands in the photo: the tracking frame locks onto it. */
  subject?: SubjectBox;
  moment: string;
  aiTitle: string;
  aiBody: string;
  aiLabel: string;
}

export function HeroCarousel({
  slides,
  label,
  pauseLabel,
  playLabel,
  rtl,
  id,
  labelledBy,
  aiName,
  children,
}: {
  id: string;
  /** The sender named on each card ("Academorix AI"). */
  aiName: string;
  labelledBy: string;
  /** Right to left: the dissolve sits on the photo's other side, so the crop mirrors. */
  rtl: boolean;
  slides: HeroSlide[];
  label: string;
  pauseLabel: string;
  playLabel: string;
  /** The words of the hero (eyebrow, title, body, actions), rendered on the server. */
  children: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(() => new Set([0, 1]));
  const auto = useAutoplay(root);
  const slide = slides[index] ?? slides[0]!;
  /** The crop, mirrored in right to left so the people stay clear of the dissolve. */
  const crop = (focus: string) => {
    if (!rtl) return focus;
    const [x = "50%", y = "35%"] = focus.split(" ");
    return `${100 - parseFloat(x)}% ${y}`;
  };

  const count = slides.length;
  const show = useCallback(
    (i: number) => {
      const n = (i + count) % count;
      setIndex(n);
      setLoaded((prev) => new Set([...prev, n, (n + 1) % count]));
    },
    [count],
  );

  // On its own: each tab carries a progress line that fills over HOLD_MS while the carousel may move
  // (`auto.running`) and moves on to the next sport when it ends; a press on a tab restarts it.
  const running = auto.running && count > 1;

  return (
    <section ref={root} aria-labelledby={labelledBy} className="aj-hero" id={id}>
      <Tabs
        className="aj-hero-tabs"
        selectedKey={slide.key}
        onSelectionChange={(k: Key) => show(slides.findIndex((s) => s.key === k))}
      >
        <div className="aj-hero-media">
          {slides.map((s, i) =>
            loaded.has(i) ? (
              <div
                key={s.key}
                aria-hidden={i === index ? undefined : true}
                className="aj-hero-photo"
                data-current={i === index ? "" : undefined}
                data-slide={i}
              >
                <Image
                  fill
                  alt={s.alt}
                  priority={i === 0}
                  sizes="(max-width: 1099px) 100vw, 66vw"
                  src={s.src}
                  style={{ objectFit: "cover", objectPosition: crop(s.focus) }}
                />
              </div>
            ) : null,
          )}
          <HeroField
            focus={crop(slide.focus)}
            index={index}
            live={auto.live}
            reduced={auto.reduced}
            round={auto.round}
            subject={slide.subject}
            onPlay={auto.markChange}
          />
        </div>
        <div className="ld-wrap aj-hero-in">
          <div className="aj-hero-text">
            {children}
            <div className="aj-sports">
              <Tabs.ListContainer className="min-w-0 flex-1">
                <Tabs.List aria-label={label}>
                  {slides.map((s, i) => (
                    <Tabs.Tab key={s.key} id={s.key}>
                      {s.name}
                      {auto.reduced || count < 2 ? null : (
                        <TabProgress
                          key={auto.round}
                          holdMs={HOLD_MS}
                          run={running}
                          state={tabProgressState(i, index)}
                          onDone={() => show(index + 1)}
                        />
                      )}
                      <Tabs.Indicator />
                    </Tabs.Tab>
                  ))}
                </Tabs.List>
              </Tabs.ListContainer>
              {auto.reduced ? null : (
                <Button
                  isIconOnly
                  aria-label={auto.playing ? pauseLabel : playLabel}
                  variant="ghost"
                  onPress={() => auto.setPlaying(!auto.playing)}
                >
                  {auto.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                </Button>
              )}
            </div>
          </div>
        </div>
        {/* After the tabs in the document (React Aria's order); placed over the photo. */}
        <div className="aj-hero-cards">
          {slides.map((s) => (
            <Tabs.Panel key={s.key} shouldForceMount className="aj-hero-card ai-edge" id={s.key}>
              <div className="aj-hero-card-in">
                <div className="aj-hero-card-head">
                  <span aria-hidden="true" className="aj-hero-card-avatar">
                    <AiMark className="aj-hero-card-avatar-mark" />
                  </span>
                  <div className="aj-hero-card-from">
                    <p className="aj-hero-card-name">{aiName}</p>
                    <p className="aj-hero-card-moment">{s.moment}</p>
                  </div>
                </div>
                <div className="aj-hero-card-msg">
                  <p className="aj-hero-card-title">{s.aiTitle}</p>
                  <p className="aj-hero-card-body">{s.aiBody}</p>
                </div>
                <p className="aj-hero-card-label">
                  <AiMark className="aj-hero-card-label-mark" />
                  {s.aiLabel}
                </p>
              </div>
            </Tabs.Panel>
          ))}
        </div>
      </Tabs>
    </section>
  );
}
