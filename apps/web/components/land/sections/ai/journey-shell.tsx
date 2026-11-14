"use client";

/**
 * The scroll-linked part of the journey: it watches the server-rendered chapter and step blocks
 * (`[data-aj]`), works out which one the reader is on, and passes it to the chapter rail and the
 * stage. It also keeps the chapter in the address (`#how-it-works`, `#assistant` …) so a link, a
 * reload or a language switch lands on the same chapter, and sends older `/ai` anchors to their new
 * place.
 *
 * Without JavaScript the blocks are plain sections with headings and the rail is in-page links.
 */
import { cn } from "@heroui/styles";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, RouterProvider } from "react-aria-components";

import type { AiSceneKey } from "@/lib/marketing/content/schema/land/ai";

import { Stage } from "./stage";

export interface JourneyMeta {
  anchor: string;
  number: string;
  label: string;
  time: string;
  steps: { label: string; scene: AiSceneKey }[];
}

/** Older anchors of `/ai` and where they live now. */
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

const WIDE = "(min-width: 1100px)";

function prefersReduced() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Scrolls to an in-page target, moves focus there and keeps the address in step. */
function jump(href: string) {
  const id = decodeURIComponent(href.replace(/^#/, ""));
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: prefersReduced() ? "auto" : "smooth", block: "start" });
  window.history.replaceState(window.history.state, "", `#${id}`);
  el.focus({ preventScroll: true });
}

export function JourneyShell({
  chapters,
  stageText,
  credits,
  photoSrc,
  railLabel,
  chapterLabel,
  children,
}: {
  chapters: JourneyMeta[];
  stageText: Readonly<Record<string, string>>;
  credits: number[];
  photoSrc: string;
  railLabel: string;
  chapterLabel: string;
  /** The chapters and steps, rendered on the server. */
  children: ReactNode;
}) {
  const flow = useRef<HTMLDivElement>(null);
  /** Chapter index and step index (-1: the chapter's opening). */
  const [active, setActive] = useState<{ c: number; s: number }>({ c: 0, s: -1 });
  const inJourney = useRef(false);

  // Which block is on the reading line: a thin band near the middle of the screen (below the stage
  // on phones, where the stage holds the top of the screen).
  useEffect(() => {
    const root = flow.current;
    if (!root) return;
    const blocks = Array.from(root.querySelectorAll<HTMLElement>("[data-aj]"));
    let io: IntersectionObserver | null = null;
    const mq = window.matchMedia(WIDE);
    const watch = () => {
      io?.disconnect();
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            const [c, s] = (e.target as HTMLElement).dataset.aj!.split(":").map(Number);
            setActive({ c: c!, s: s! });
          }
        },
        { rootMargin: mq.matches ? "-46% 0px -50% 0px" : "-64% 0px -32% 0px" },
      );
      for (const b of blocks) io.observe(b);
    };
    watch();
    mq.addEventListener("change", watch);
    return () => {
      mq.removeEventListener("change", watch);
      io?.disconnect();
    };
  }, []);

  // Keep the chapter in the address while the journey is on screen.
  useEffect(() => {
    const root = flow.current;
    if (!root) return;
    const io = new IntersectionObserver(([e]) => {
      inJourney.current = Boolean(e?.isIntersecting);
    });
    io.observe(root);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!inJourney.current) return;
    const anchor = chapters[active.c]?.anchor;
    if (
      anchor &&
      window.location.hash !== `#${anchor}` &&
      !window.location.hash.startsWith(`#${anchor}-`)
    )
      window.history.replaceState(window.history.state, "", `#${anchor}`);
  }, [active.c, chapters]);

  // Older links: `/ai#principles` and friends land on their chapter.
  useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    const target = LEGACY[hash];
    if (target && !document.getElementById(hash)) document.getElementById(target)?.scrollIntoView();
  }, []);

  const chapter = chapters[active.c] ?? chapters[0]!;
  const step = chapter.steps[Math.max(0, active.s)] ?? chapter.steps[0]!;
  const caption =
    active.s < 0
      ? `${chapter.number} ${chapter.label}`
      : `${chapter.number} ${chapter.label} · ${Number(chapter.number)}.${active.s + 1} ${step.label}`;

  const nav = useMemo(
    () => (
      <RouterProvider navigate={jump}>
        <ol className="aj-rail-list">
          {chapters.map((ch, ci) => {
            const current = ci === active.c;
            return (
              <li key={ch.anchor} className="aj-rail-ch" data-current={current ? "" : undefined}>
                <Link
                  aria-current={current && active.s < 0 ? "location" : undefined}
                  className="aj-rail-link aj-rail-chapter"
                  data-current={current ? "" : undefined}
                  href={`#${ch.anchor}`}
                >
                  <span className="aj-rail-n">
                    <span className="sr-only">{chapterLabel} </span>
                    {ch.number}
                  </span>
                  <span className="aj-rail-name">{ch.label}</span>
                  <span className="aj-rail-time">{ch.time}</span>
                </Link>
                <ol className="aj-rail-steps" hidden={!current}>
                  {ch.steps.map((st, si) => (
                    <li key={st.scene}>
                      <Link
                        aria-current={current && si === active.s ? "step" : undefined}
                        className="aj-rail-link aj-rail-step"
                        data-current={current && si === active.s ? "" : undefined}
                        href={`#${ch.anchor}-${si + 1}`}
                      >
                        <span
                          className="aj-rail-n"
                          dir="ltr"
                        >{`${Number(ch.number)}.${si + 1}`}</span>
                        <span>{st.label}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </li>
            );
          })}
        </ol>
      </RouterProvider>
    ),
    [active, chapters, chapterLabel],
  );

  return (
    <div className="aj-grid">
      <nav aria-label={railLabel} className="aj-rail">
        {nav}
      </nav>
      <div className="aj-stage-col">
        <div className="aj-stage-sticky">
          <Stage
            caption={caption}
            credits={credits}
            photoSrc={photoSrc}
            scene={step.scene}
            text={stageText}
          />
        </div>
      </div>
      <div ref={flow} className={cn("aj-flow")}>
        {children}
      </div>
    </div>
  );
}
