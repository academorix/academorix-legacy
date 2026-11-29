"use client";

/**
 * The kanban's small island (kit/kanban.tsx): the glide of the cards that moved, and the column
 * tabs of the phone. Nothing else on the board needs a script.
 *
 * The glide (calm, once per visit): the server draws the SETTLED board (every card in its column,
 * the gaps closed). With a script and without `prefers-reduced-motion`, once the board is wide
 * enough to show two columns, the island arms it: it opens the dashed gap each moved card left in
 * its old column, moves the card back there (a transform only: lifted, 1.5 degrees) and shows the
 * old counts. When the board comes into view (the kit's in-view rule, `useDemoInView`: 25 % of it or
 * 200 px, ui.md 5g.11 "In view", ACA-2385) it lets the card glide to its place 0.7 s later, closes
 * the gap and counts on. Only transform and opacity move (the cards under a closed gap glide up from
 * their old place); the board has a fixed height, so nothing shifts. A board plays once (a one-time
 * reveal, not a loop): a played board is never armed again, and leaving the view does not stop it.
 *
 * The column tabs of the phone follow which column is scrolled to the start (an observer rooted on
 * the strip): scroll position, not motion, so not the in-view rule.
 *
 * A card is a button (`KanbanCardPress`): a press opens its detail in the board's drawer
 * (kit/example-picture, ui.md "Frames"). It is still the list item's first child with `kb-card`, so
 * the glide moves it as before.
 */
import { PersonAvatar } from "@academorix/ui/web";
import { Tabs } from "@heroui/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "react-aria-components";

import { SliderLocale } from "../util/slider-locale";
import { usePicture } from "./example-picture";
import { useExampleWords } from "./example-press";
import { useDemoInView } from "./in-view";
import { DURATION } from "./motion-tokens";

const PLAYED = new Set<string>();
const WIDE = "(min-width: 768px)";
/** The first card lifts off this soon after the board comes into view (within 1.5 s). */
const START_DELAY = 700;
/** A card's glide (`.kb-card.is-landing` in src/styles/land/kanban.css: sweep × 2.5). */
const TRAVEL_MS = DURATION.sweep * 2.5;
const BETWEEN_MS = 450;
/** The cards under a closed gap glide up (sweep × 1.5, with burst). */
const CLOSE_MS = DURATION.sweep * 1.5;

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
    n.style.transition = `transform ${CLOSE_MS}ms var(--ease-burst)`;
    n.style.transform = "";
  });
  window.setTimeout(() => after.forEach((n) => (n.style.transition = "")), CLOSE_MS + 100);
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
  const { entered, reduced, markChange } = useDemoInView(root, { hold: false });
  /** The armed board's start, once the fonts are in; and whether the board has come into view. */
  const playRef = useRef<(() => void) | null>(null);
  const enteredRef = useRef(false);
  useEffect(() => {
    enteredRef.current = entered;
    if (entered) playRef.current?.();
  }, [entered]);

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
    if (!el || PLAYED.has(playKey) || reduced) return;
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
    let done = false;
    let timers: number[] = [];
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
    /** Every card home, every gap closed: the end of the glide, or a glide cut short. */
    const finish = () => {
      done = true;
      moves.forEach((m) => {
        m.card.classList.remove("is-lifted", "is-landing");
        m.li.classList.remove("is-reserved");
        m.gap.classList.remove("is-open");
        m.card.style.removeProperty("--kb-dx");
        m.card.style.removeProperty("--kb-dy");
        m.gap.style.removeProperty("--kb-gh");
      });
      settle();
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
              if (i === 0) markChange();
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
        window.setTimeout(finish, START_DELAY + moves.length * (TRAVEL_MS + BETWEEN_MS) + 600),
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
      playRef.current = play;
      if (enteredRef.current) play();
    });

    return () => {
      cancelled = true;
      playRef.current = null;
      timers.forEach(clearTimeout);
      timers = [];
      // cut short (unmounted, or reduced motion turned on): leave the board settled
      if (!done) finish();
    };
  }, [playKey, reduced, markChange]);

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

/** What a card's drawer shows besides its title (kit/example-picture `PictureDetail`). */
export interface KanbanCardDetail {
  stage?: ReactNode;
  meta?: ReactNode;
  body: ReactNode;
  actions?: ReactNode;
}

/** A card of the board as a button: a press opens its detail (`detail`, drawn on the server). */
export function KanbanCardPress({
  title,
  detail,
  children,
}: {
  title: string;
  detail: KanbanCardDetail;
  children: ReactNode;
}) {
  const words = useExampleWords();
  const picture = usePicture();
  return (
    <Button
      aria-haspopup="dialog"
      aria-label={`${words.details}: ${title}`}
      className="kb-card kb-press"
      onPress={() =>
        picture.detail({
          title,
          stage: detail.stage,
          meta: detail.meta,
          body: <div className="kb-detail">{detail.body}</div>,
          actions: detail.actions,
        })
      }
    >
      {children}
    </Button>
  );
}

/**
 * A person on the board (the card's owner, the session's coach): `PersonAvatar`, their cast
 * character from the board's demo id (`kanban.tsx` `boardPeople`), never initials. Named by the
 * person unless the name is already beside it.
 */
export function KanbanFace({
  name,
  demoId,
  decorative = false,
}: {
  name: string;
  demoId: string;
  decorative?: boolean;
}) {
  return (
    <PersonAvatar
      className="kb-av"
      decorative={decorative}
      kind="staff"
      name={name}
      publicId={demoId}
      size="xs"
    />
  );
}
