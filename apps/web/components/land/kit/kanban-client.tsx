"use client";

/**
 * The kanban's small island (kit/kanban.tsx): the glide of the cards that moved, and the column
 * tabs of the phone. Nothing else on the board needs a script.
 *
 * The glide (calm, once per visit): the server draws the SETTLED board (every card in its column,
 * the gaps closed). With a script and without `prefers-reduced-motion`, once the board is wide
 * enough to show two columns, the island arms it: it opens the dashed gap each moved card left in
 * its old column, moves the card back there (a transform only: lifted, 1.5 degrees) and shows the
 * old counts. When the board is mostly in view it lets the card glide to its place, closes the gap
 * and counts on. Only transform and opacity move (the cards under a closed gap glide up from their old place); the board has a fixed
 * height, so nothing shifts. A board plays once: a played board is never armed again.
 */
import { Tabs } from "@heroui/react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { SliderLocale } from "../util/slider-locale";

const PLAYED = new Set<string>();
const WIDE = "(min-width: 768px)";
const IN_VIEW = 0.5;
const START_DELAY = 700;
const TRAVEL_MS = 1100;
const BETWEEN_MS = 450;

export interface KanbanTab {
  id: string;
  title: string;
  count: number;
}

/**
 * Closes the gap a card left. The cards below it do not jump: they start where they were and glide
 * up (a transform from their old place, the FLIP way), so no layout property is animated.
 */
function closeGap(gap: HTMLElement) {
  const list = gap.parentElement;
  if (!list) return;
  const after = [...list.children].filter(
    (n): n is HTMLElement =>
      n !== gap && Boolean(gap.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING),
  );
  const before = after.map((n) => n.getBoundingClientRect().top);
  gap.classList.remove("is-open");
  const moved = after.map((n, i) => before[i] - n.getBoundingClientRect().top);
  after.forEach((n, i) => {
    n.style.transition = "none";
    n.style.transform = `translateY(${moved[i]}px)`;
  });
  void list.offsetHeight;
  after.forEach((n) => {
    n.style.transition = "transform 0.6s cubic-bezier(0.2, 0.7, 0.2, 1)";
    n.style.transform = "";
  });
  window.setTimeout(() => after.forEach((n) => (n.style.transition = "")), 700);
}

export function KanbanFlow({
  tabs,
  label,
  playKey,
  children,
}: {
  tabs: KanbanTab[];
  /** Names the phone's column tabs: the board's own label. */
  label: string;
  playKey: string;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const cols = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  // which column is at the start of the swipe (phone tabs)
  useEffect(() => {
    const strip = cols.current;
    if (!strip) return;
    const items = [...strip.querySelectorAll<HTMLElement>("[data-kb-col]")];
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting && e.intersectionRatio >= 0.6)
            setActive(Number((e.target as HTMLElement).dataset.kbCol));
      },
      { root: strip, threshold: [0.6] },
    );
    items.forEach((i) => io.observe(i));
    return () => io.disconnect();
  }, []);

  // the glide
  useEffect(() => {
    const el = root.current;
    if (!el || PLAYED.has(playKey)) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!matchMedia(WIDE).matches) return;
    const movers = [...el.querySelectorAll<HTMLElement>("[data-kb-mv]")];
    if (!movers.length) return;

    type Move = { li: HTMLElement; card: HTMLElement; gap: HTMLElement };
    const moves: Move[] = [];
    // the counts of the two columns of every move: the old numbers while armed, the new ones after
    const counts = new Map<HTMLElement, { before: string; after: string }>();
    for (const li of movers) {
      const card = li.firstElementChild as HTMLElement | null;
      // the gap a card left behind is in its OLD column and carries the card's own key
      const gap = el.querySelector<HTMLElement>(`[data-kb-gap="${li.dataset.kbMv}"]`);
      if (!card || !gap) continue;
      moves.push({ li, card, gap });
      for (const col of [li.closest("[data-kb-col]"), gap.closest("[data-kb-col]")]) {
        const n = col?.querySelector<HTMLElement>("[data-kb-n]");
        if (n && !counts.has(n))
          counts.set(n, { before: n.dataset.kbN0 ?? "", after: n.dataset.kbN ?? "" });
      }
    }
    if (!moves.length) return;

    let started = false;
    let timers: number[] = [];
    let io: IntersectionObserver | null = null;
    let cancelled = false;

    const arm = () => {
      el.dataset.kb = "armed";
      for (const m of moves) {
        const h = m.li.offsetHeight;
        m.gap.style.setProperty("--kb-gh", `${h}px`);
        m.gap.classList.add("is-open");
      }
      void el.offsetHeight; // the gaps are open: measure where each card started
      for (const m of moves) {
        const a = m.gap.getBoundingClientRect();
        const b = m.li.getBoundingClientRect();
        m.card.style.setProperty("--kb-dx", `${a.left - b.left}px`);
        m.card.style.setProperty("--kb-dy", `${a.top - b.top}px`);
        m.card.classList.add("is-lifted");
        m.li.classList.add("is-reserved");
      }
      counts.forEach((c, n) => {
        n.textContent = c.before;
      });
    };
    const settle = () => {
      el.dataset.kb = "settled";
      counts.forEach((c, n) => {
        n.textContent = c.after;
      });
    };
    const play = () => {
      if (started || cancelled) return;
      started = true;
      PLAYED.add(playKey);
      el.dataset.kb = "playing";
      moves.forEach((m, i) => {
        timers.push(
          window.setTimeout(
            () => {
              m.card.classList.remove("is-lifted");
              m.li.classList.remove("is-reserved");
              m.card.classList.add("is-landing");
              closeGap(m.gap);
            },
            START_DELAY + i * (TRAVEL_MS + BETWEEN_MS),
          ),
        );
      });
      timers.push(
        window.setTimeout(
          () => {
            moves.forEach((m) => {
              m.card.classList.remove("is-landing");
              m.card.style.removeProperty("--kb-dx");
              m.card.style.removeProperty("--kb-dy");
              m.gap.style.removeProperty("--kb-gh");
            });
            settle();
          },
          START_DELAY + moves.length * (TRAVEL_MS + BETWEEN_MS) + 600,
        ),
      );
      // the counts follow the first card home
      timers.push(
        window.setTimeout(
          () => {
            counts.forEach((c, n) => {
              n.textContent = c.after;
            });
          },
          START_DELAY + TRAVEL_MS * 0.6,
        ),
      );
    };

    const fontsReady = document.fonts?.ready ?? Promise.resolve();
    void fontsReady.then(() => {
      if (cancelled) return;
      arm();
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            io?.disconnect();
            play();
          }
        },
        { threshold: IN_VIEW },
      );
      io.observe(el);
    });

    return () => {
      cancelled = true;
      io?.disconnect();
      timers.forEach(clearTimeout);
      timers = [];
      if (!started) {
        // unmounted before playing: leave the DOM settled (React reuses nothing of it)
        el.dataset.kb = "settled";
      }
    };
  }, [playKey]);

  const go = (id: string) => {
    document
      .getElementById(id)
      ?.scrollIntoView({ block: "nearest", inline: "start", behavior: "smooth" });
  };

  return (
    <div className="kb-flow" data-kb="settled" ref={root}>
      {tabs.length > 1 ? (
        <SliderLocale>
          <Tabs
            className="md:hidden"
            selectedKey={tabs[active]?.id}
            onSelectionChange={(k) => go(String(k))}
          >
            <Tabs.ListContainer>
              <Tabs.List aria-label={label}>
                {tabs.map((t) => (
                  <Tabs.Tab key={t.id} id={t.id}>
                    {t.title}
                    <span className="ms-1.5 text-[11px] tabular-nums">{t.count}</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs.ListContainer>
            {/* The lit tab names its panel (aria-controls); the columns scroll, so each is an empty one. */}
            {tabs.map((t) => (
              <Tabs.Panel key={t.id} className="hidden" id={t.id}>
                {null}
              </Tabs.Panel>
            ))}
          </Tabs>
        </SliderLocale>
      ) : null}
      <div className="kb-cols" ref={cols}>
        {children}
      </div>
    </div>
  );
}
