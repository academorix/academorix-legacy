"use client";

/**
 * The hero's sport carousel: one session photo per sport, each dissolving into the brand's bars,
 * with one thing Academorix AI prepared for that sport on a card over the photo. Tabs name the
 * sports (arrow keys move between them) and carry the progress bar; it moves on every 6 s and pauses
 * on hover, focus, off screen, a hidden tab or the Pause button; under reduced motion it stays on
 * the first sport with manual tabs (docs/standards/ui.md, Carousels). The box never changes size.
 *
 * Only the slide shown and the next one are loaded; the first is the page's largest paint.
 *
 * Each card reads as a message from Academorix AI (ACA-2319), in the brand's AI look only
 * (docs/standards/ui.md, "Academorix AI"): the one AI edge around it, the mark on a volt tile beside
 * the sender's name with the moment under it, the message, and the AI label under a hairline with
 * the small mark, as under any text AI wrote.
 */
import { Pause, Play } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";
import { useRef, useState, type ReactNode } from "react";
import { Button, Tab, TabList, TabPanel, Tabs, type Key } from "react-aria-components";

import { AiMark } from "../../brand/ai-mark";
import { useAutoplay } from "./autoplay";
import { HeroField, type SubjectBox } from "./hero-field";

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

const SLIDE_MS = 6000;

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

  const show = (i: number) => {
    const n = (i + slides.length) % slides.length;
    setIndex(n);
    setLoaded((prev) => new Set([...prev, n, (n + 1) % slides.length]));
  };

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
          <HeroField focus={crop(slide.focus)} index={index} subject={slide.subject} />
        </div>
        <div className="ld-wrap aj-hero-in">
          <div className="aj-hero-text">
            {children}
            <div className="aj-sports">
              <TabList aria-label={label} className="aj-sports-list">
                {slides.map((s, i) => (
                  <Tab key={s.key} className="aj-sport" id={s.key}>
                    <span>{s.name}</span>
                    <span aria-hidden="true" className="aj-prog">
                      {i === index && !auto.reduced ? (
                        <i
                          key={`${s.key}-${index}`}
                          data-run={auto.running ? "" : undefined}
                          style={{ animationDuration: `${SLIDE_MS}ms` }}
                          onAnimationEnd={() => show(index + 1)}
                        />
                      ) : i < index || (i === index && auto.reduced) ? (
                        <i className="aj-prog-done" />
                      ) : null}
                    </span>
                  </Tab>
                ))}
              </TabList>
              {auto.reduced ? null : (
                <Button
                  aria-label={auto.playing ? pauseLabel : playLabel}
                  className={cn("aj-play")}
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
            <TabPanel key={s.key} shouldForceMount className="aj-hero-card ai-edge" id={s.key}>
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
            </TabPanel>
          ))}
        </div>
      </Tabs>
    </section>
  );
}
