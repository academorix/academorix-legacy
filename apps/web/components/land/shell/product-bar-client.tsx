"use client";

import { ArrowRight, ArrowUpRight, ChevronDown } from "@gravity-ui/icons";
import { Drawer } from "@heroui/react";
import { cn } from "@heroui/styles";
import Link from "@/components/land/kit/page-link";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";

import type { LandCopy, NavBarTopic, NavProductBar } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";
import { barOf } from "@/lib/marketing/product-bar";

import { Status } from "../kit/base";
import { Cta } from "../kit/cta";
import { ExternalMark } from "../kit/link";
import { FamilyLockup } from "../kit/family";
import { OversightPictogram } from "../kit/oversight";
import { usePagePath } from "../util/page-path";
import { useSiteCopy } from "../util/site-copy";
import { NAV_SCROLL_END, navScrolling, onSectionLink } from "./section-scroll";
import { useStageTone } from "./stage-tone";
import { useOtherVolt } from "./volt";

/** What the bar needs of the site copy (three languages). */
export interface ProductBarCopy {
  pbar: LandCopy["pbar"];
  coming: string;
}

const PHONE = "(max-width: 767px)";
/** The useLayoutEffect of the browser, a no-op on the server (no warning). */
const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * On a page under `/resources/` (an index, an article, the changelog) the Resources bar's topics
 * are the hub's anchors: the topic that holds the page is lit. Key: the first path segment after
 * `/resources/`; value: the topic's anchor id.
 */
const RESOURCE_HUB_TOPIC: Readonly<Record<string, string>> = {
  blog: "articles",
  guides: "playbooks",
  templates: "templates",
  changelog: "whats-new",
};

/** One topic: an anchor on this page, or another page (with the outward arrow). */
function TopicLink({
  topic,
  current,
  coming,
  onPick,
  menu,
  base,
  onSection,
}: {
  topic: NavBarTopic;
  current: boolean;
  coming: string;
  onPick?: () => void;
  menu?: boolean;
  /** The bar's own page, when the visitor is on a page under it: anchors then lead there. */
  base?: string;
  /** A press on an anchor of this page: scroll to it (section-scroll.ts). */
  onSection?: (e: MouseEvent<HTMLAnchorElement>, id: string) => void;
}) {
  const cls = cn(menu ? "lk-pbar-mi" : "lk-pbar-t", topic.coming && "is-coming");
  const inside = (
    <>
      <span className="lk-pbar-tl">{topic.label}</span>
      {topic.coming ? <Status kind="coming">{coming}</Status> : null}
    </>
  );
  if (topic.href) {
    return (
      // states: styled by `.lk-pbar-t` / `.lk-pbar-mi` in land.css
      <Link className={cls} href={topic.href} onClick={onPick}>
        {inside}
        {/* rtl-physical: mirrored with rtl:-scale-x-100 */}
        <ArrowUpRight aria-hidden="true" className="lk-pbar-out rtl:-scale-x-100" />
      </Link>
    );
  }
  if (base) {
    return (
      // states: styled by `.lk-pbar-t` / `.lk-pbar-mi` in land.css
      <Link
        aria-current={current ? "page" : undefined}
        className={cls}
        href={`${base}#${topic.id}`}
        onClick={onPick}
      >
        {inside}
      </Link>
    );
  }
  return (
    // states: styled by `.lk-pbar-t` / `.lk-pbar-mi` in land.css
    <a
      aria-current={current ? "location" : undefined}
      className={cls}
      href={`#${topic.id}`}
      onClick={(e) => {
        onPick?.();
        if (topic.id) onSection?.(e, topic.id);
      }}
    >
      {inside}
    </a>
  );
}

/**
 * The product bar (board LandProductBar): the page's name, which switches to its siblings, then
 * Overview and the page's topics (anchors on this page), then Help. At rest it sits under the
 * header over the hero's top padding and scrolls with it; once the header has gone it pins to the
 * top and shows the page's lime action (stepped down while another lime action is in view).
 *
 * Nothing moves after the first paint: the bar takes no height of its own (the hero's top padding
 * holds it), topics that do not fit wrap onto a hidden second line and are offered under More, the
 * button's place is kept while it is hidden. A topic whose section has no anchor yet never lights.
 */
export function ProductBarClient({
  bars,
  copy,
}: {
  bars: readonly NavProductBar[];
  copy: ProductBarCopy;
}) {
  const pathname = usePagePath();
  const bar = barOf(bars, pathname);
  if (!bar) return null;
  // Keyed by page: state (menus, the current topic) starts afresh on every page.
  return <Bar key={bar.href} bar={bar} copy={copy} pathname={pathname} />;
}

/** The sibling pages under the bar's name: the menu (desktop) and the bottom sheet (phone). */
function SiblingLinks({
  bar,
  copy,
  onPick,
  label = true,
}: {
  bar: NavProductBar;
  copy: ProductBarCopy;
  onPick?: () => void;
  label?: boolean;
}) {
  return (
    <>
      {label ? (
        <span aria-hidden="true" className="lk-pbar-ml">
          {bar.groupLabel}
        </span>
      ) : null}
      <ul className="lk-pbar-mlist">
        {bar.siblings.map((s) => (
          <li key={s.href}>
            {/* states: styled by `.lk-pbar-mi` in land.css (hover, pressed, focus, current) */}
            <Link
              aria-current={s.href === bar.href ? "page" : undefined}
              className="lk-pbar-mi"
              href={s.href}
              onClick={onPick}
            >
              <span className="lk-pbar-tl">{s.name}</span>
              {s.coming ? <Status kind="coming">{copy.coming}</Status> : null}
            </Link>
          </li>
        ))}
      </ul>
      {/* states: styled by `.lk-pbar-mall` in land.css */}
      <Link className="lk-pbar-mall" href={bar.seeAll.href} onClick={onPick}>
        {bar.seeAll.name}
        {/* rtl-physical: mirrored with rtl:-scale-x-100 */}
        <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
      </Link>
    </>
  );
}

function Bar({
  bar,
  copy,
  pathname,
}: {
  bar: NavProductBar;
  copy: ProductBarCopy;
  pathname: string;
}) {
  const { pbar } = copy;
  const { locale } = useSiteCopy();
  const id = useId();
  const sentinel = useRef<HTMLSpanElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const nameRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  /** The phone sibling sheet (a bottom Drawer). */
  const [sheetOpen, setSheetOpen] = useState(false);
  const [stuck, setStuck] = useState(false);
  // Read at rest too: resting over the hero's top padding, the bar lies on the hero's own stage (a
  // Night hero on /safety), so it takes that ground, never a light film over a dark stage (ACA-2301).
  const tone = useStageTone(navRef, true);
  const [open, setOpen] = useState<"siblings" | "more" | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [folded, setFolded] = useState<string[]>([]);
  const others = useOtherVolt(pathname, 56);

  // A page under the bar's own (a resource article): topics lead to the bar's page, and the topic
  // that holds this page is lit.
  const clean = pathname.split(/[?#]/)[0]?.replace(/(.)\/+$/, "$1") ?? pathname;
  const under = clean !== bar.href;
  const base = under ? bar.href : undefined;
  const hubTopic = under
    ? RESOURCE_HUB_TOPIC[clean.slice(bar.href.length + 1).split("/")[0] ?? ""]
    : undefined;

  const anchors = under ? [] : bar.topics.filter((t) => t.id && !t.href).map((t) => t.id!);
  const anchorKey = anchors.join(" ");

  // Stuck: the line where the bar rests has scrolled up under the header (the header is sticky and
  // headroom: the bar pins at its foot while it shows and rides up to the top while it is hidden,
  // see land.css `.lk-pbar.is-stuck`). Pinned under a shown header it is where it rested, so
  // becoming stuck moves nothing. The header's height is a token that changes at the phone width.
  const [headH, setHeadH] = useState(72);
  useEffect(() => {
    const read = () => {
      const main = document.getElementById("main");
      const h = parseFloat(
        getComputedStyle(main ?? document.documentElement).getPropertyValue("--ld-header-h"),
      );
      setHeadH((p) => (h && h !== p ? h : p));
    };
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e) setStuck(!e.isIntersecting && e.boundingClientRect.top < headH);
      },
      { rootMargin: `-${headH}px 0px 0px 0px` },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [headH]);
  // A page change puts the new page at its top before its first paint (page-nav.tsx): read the
  // bar's place again in that commit, so it is at rest on that paint, never pinned and then let go.
  useLayoutEffect(() => {
    const el = sentinel.current;
    if (el) setStuck(el.getBoundingClientRect().top < headH - 0.5);
  }, [pathname, headH]);
  // A pinned bar tells the header (html[data-pbar-stuck]): while it is pinned the header comes back
  // only near the top of the page, and the bar's own action shows only while the header is hidden
  // (header.tsx useHeadroom, land.css `.lk-pbar-cta`).
  useEffect(() => {
    if (!stuck) return;
    const html = document.documentElement;
    html.setAttribute("data-pbar-stuck", "");
    return () => html.removeAttribute("data-pbar-stuck");
  }, [stuck]);
  // The slide between "under the header" and "at the top" animates only once the bar has settled
  // in its pinned place, so the move into it is never a transition.
  const [settled, setSettled] = useState(false);
  // Letting go clears it while rendering, so a second pin never starts in its slid place.
  if (!stuck && settled) setSettled(false);
  useEffect(() => {
    if (!stuck) return;
    const f = requestAnimationFrame(() => requestAnimationFrame(() => setSettled(true)));
    return () => cancelAnimationFrame(f);
  }, [stuck]);

  // Scroll-spy: the current topic is the last section whose top has passed under the bar.
  useEffect(() => {
    if (!anchorKey) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      // A sub-nav press has lit its topic already; the sections it passes on the way never light.
      if (navScrolling()) return;
      // A section lands just under the bar (under the bar and the header where the header shows,
      // section-scroll.ts and the scroll margin): the line sits just below the bar's own foot,
      // wherever the bar is, so the topic pressed lights at once and only one topic is lit.
      const main = document.getElementById("main");
      const barH = navRef.current?.offsetHeight ?? 56;
      const line = (navRef.current?.getBoundingClientRect().bottom ?? barH) + 8;
      // A section that already starts under the bar at the top of the page (the hero) never
      // lights: Overview is current there.
      const floor = (main ? main.getBoundingClientRect().top + window.scrollY : 0) + 64;
      let hit: string | null = null;
      // A pinned journey (`/ai`): its chapters share one tall pin, so the sections' positions say
      // nothing about the chapter on the stage. The journey names it (`data-chapter`); while the pin
      // is in view that chapter is current (none during its intro), and outside the pin none of its
      // chapters is. A plain article (no sticky pin) falls through to the headings below.
      const journey = document.querySelector<HTMLElement>("[data-chapters]");
      const chapters = journey?.dataset.chapters?.split(" ") ?? [];
      const pinned =
        journey !== null &&
        journey.querySelector(".sj-pin") !== null &&
        getComputedStyle(journey.querySelector(".sj-pin")!).position === "sticky";
      for (const a of anchorKey.split(" ")) {
        if (pinned && chapters.includes(a)) continue;
        // On a plain article a chapter's own heading is its address (the section has no box of its own).
        const el = document.getElementById(a);
        const at = el && el.getClientRects().length ? el : document.getElementById(`${a}-title`);
        if (!at) continue;
        const top = at.getBoundingClientRect().top;
        if (top + window.scrollY > floor && top <= line) hit = a;
      }
      if (pinned && journey) {
        const box = journey.getBoundingClientRect();
        const chapter = journey.dataset.chapter;
        if (
          box.top <= line &&
          box.bottom > line &&
          chapter &&
          anchorKey.split(" ").includes(chapter)
        )
          hit = chapter;
      }
      setCurrent(hit);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    // The pinned journey says when its chapter changes (the scroll alone cannot: see above).
    window.addEventListener("land:journey-chapter", onScroll);
    // A sub-nav scroll has ended: read where it arrived (the visitor may have taken over).
    window.addEventListener(NAV_SCROLL_END, onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("land:journey-chapter", onScroll);
      window.removeEventListener(NAV_SCROLL_END, onScroll);
    };
    // Read again when the bar pins or lets go: its own position moves the line.
  }, [anchorKey, stuck]);

  // More: topics that wrapped onto the (hidden) second line of the desktop list.
  useClientLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      if (window.matchMedia(PHONE).matches) {
        setFolded((f) => (f.length ? [] : f));
        return;
      }
      const items = Array.from(list.querySelectorAll<HTMLElement>(":scope > li[data-topic]"));
      // the list's own first line (Overview's): on a narrow bar even the first topic wraps under it
      const first = list.querySelector<HTMLElement>(":scope > li")?.offsetTop ?? 0;
      const out = items.filter((li) => li.offsetTop > first).map((li) => li.dataset.topic ?? "");
      setFolded((f) => (f.join("|") === out.join("|") ? f : out));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => ro.disconnect();
  }, []);

  const close = useCallback((focus?: "name" | "more") => {
    setOpen(null);
    setSheetOpen(false);
    if (focus === "name") nameRef.current?.focus();
    if (focus === "more") moreRef.current?.focus();
  }, []);

  // A press outside and Escape close a menu; Escape returns focus to its button.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!navRef.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close(open === "more" ? "more" : "name");
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  const toggleSiblings = () => {
    if (window.matchMedia(PHONE).matches) {
      // At phone width nothing floats: the siblings open as a bottom sheet.
      setSheetOpen(true);
      return;
    }
    setOpen((o) => (o === "siblings" ? null : "siblings"));
  };

  // A press on a topic of this page scrolls to its section and lights that topic at once (one lit
  // topic, never the sections passed on the way; section-scroll.ts).
  const onSection = (e: MouseEvent<HTMLAnchorElement>, topicId: string) => {
    if (onSectionLink(e, topicId, navRef.current?.offsetHeight ?? 56))
      setCurrent(topicId === "main" ? null : topicId);
  };

  const switchLabel = fill(pbar.switchLabel, { name: bar.name, group: bar.groupLabel });
  const menuId = `${id}-siblings`;
  const moreId = `${id}-more`;
  const foldedTopics = bar.topics.filter((t) => folded.includes(t.id ?? t.href ?? t.label));
  const help = bar.help?.href;
  const cta = bar.barCta;

  return (
    <>
      <span ref={sentinel} aria-hidden="true" className="lk-pbar-sentinel" />
      <nav
        ref={navRef}
        aria-label={fill(pbar.label, { name: bar.name })}
        className={cn(
          "lk-pbar",
          // stuck: the stage under the bar decides Paper or Night; at rest the page's own tone
          (tone ? tone === "dark" : bar.dark) && "dark",
          tone === "light" && "light",
          stuck && "is-stuck",
          stuck && settled && "is-settled",
        )}
        data-pbar=""
      >
        <div className="lk-pbar-in">
          <span className="lk-pbar-id">
            <button
              ref={nameRef}
              aria-controls={menuId}
              aria-expanded={open === "siblings"}
              aria-label={switchLabel}
              className="lk-pbar-name"
              type="button"
              onClick={toggleSiblings}
            >
              {bar.lockup === "oversight" ? (
                <OversightPictogram size={24} />
              ) : bar.lockup ? null : (
                <span aria-hidden="true" className="lk-pbar-slash" />
              )}
              {bar.lockup && bar.lockup !== "oversight" ? (
                // The page's name is the product's lockup (glyph, word, by Academorix); the name
                // is the button's accessible name.
                <FamilyLockup
                  className="lk-pbar-lockup"
                  form="horizontal"
                  locale={locale}
                  product={bar.lockup}
                  size={16}
                />
              ) : null}
              <span
                className={cn(
                  "lk-pbar-label",
                  bar.lockup && bar.lockup !== "oversight" && "sr-only",
                )}
              >
                {bar.name}
              </span>
              <ChevronDown aria-hidden="true" className="lk-pbar-chev" />
            </button>
            {bar.status ? (
              <Status className="lk-pbar-st" kind="invitation">
                {bar.status}
              </Status>
            ) : bar.coming ? (
              <Status className="lk-pbar-st" kind="coming">
                {copy.coming}
              </Status>
            ) : null}
            <div className="lk-pbar-menu" hidden={open !== "siblings"} id={menuId}>
              <SiblingLinks bar={bar} copy={copy} onPick={() => close()} />
            </div>
          </span>

          <ul ref={listRef} className="lk-pbar-topics">
            <li>
              {/* states: styled by `.lk-pbar-t` in land.css (hover, pressed, focus, current) */}
              {under ? (
                <Link className="lk-pbar-t" href={bar.href}>
                  {pbar.overview}
                </Link>
              ) : (
                <a
                  aria-current={current === null ? "location" : undefined}
                  className="lk-pbar-t"
                  href="#main"
                  onClick={(e) => onSection(e, "main")}
                >
                  {pbar.overview}
                </a>
              )}
            </li>
            {bar.topics.map((t) => (
              <li key={t.id ?? t.href ?? t.label} data-topic={t.id ?? t.href ?? t.label}>
                <TopicLink
                  base={base}
                  coming={copy.coming}
                  current={under ? hubTopic === t.id : current === t.id}
                  topic={t}
                  onSection={onSection}
                />
              </li>
            ))}
            {help ? (
              <li className="lk-pbar-help-in">
                <a
                  aria-label={fill(pbar.helpLabel, { name: bar.name })}
                  className="lk-pbar-t"
                  href={help}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {pbar.help}
                  <ExternalMark />
                </a>
              </li>
            ) : null}
          </ul>

          {/* Its place is kept while empty (no layout shift when topics fold into it). */}
          <span
            aria-hidden={foldedTopics.length ? undefined : true}
            className={cn("lk-pbar-more-wrap", !foldedTopics.length && "is-empty")}
            inert={!foldedTopics.length}
          >
            <button
              ref={moreRef}
              aria-controls={moreId}
              aria-expanded={open === "more"}
              // The current topic folded under More: the button carries the highlight, so a bar that
              // is too narrow never shows nothing lit.
              aria-current={
                !under && foldedTopics.some((t) => t.id === current) ? "true" : undefined
              }
              className="lk-pbar-t"
              type="button"
              onClick={() => setOpen((o) => (o === "more" ? null : "more"))}
            >
              {pbar.more}
              <ChevronDown aria-hidden="true" className="lk-pbar-chev" />
            </button>
            <div className="lk-pbar-menu end" hidden={open !== "more"} id={moreId}>
              <ul className="lk-pbar-mlist">
                {foldedTopics.map((t) => (
                  <li key={t.id ?? t.href ?? t.label}>
                    <TopicLink
                      base={base}
                      menu
                      coming={copy.coming}
                      current={under ? hubTopic === t.id : current === t.id}
                      topic={t}
                      onPick={() => close()}
                      onSection={onSection}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </span>

          {help ? (
            // states: styled by `.lk-pbar-t` in land.css
            <a
              aria-label={fill(pbar.helpLabel, { name: bar.name })}
              className="lk-pbar-t lk-pbar-help"
              href={help}
              rel="noopener noreferrer"
              target="_blank"
            >
              {pbar.help}
              <ExternalMark />
            </a>
          ) : null}

          {cta ? (
            // Kept in place while hidden (visibility), so showing it moves nothing.
            <span className="lk-pbar-cta">
              <Cta
                href={cta.href}
                size="sm"
                track="cta.pbar.primary"
                variant={others ? "secondary" : "primary"}
                volt={false}
              >
                {cta.label}
              </Cta>
            </span>
          ) : null}
        </div>
      </nav>

      <Drawer.Backdrop isOpen={sheetOpen} onOpenChange={setSheetOpen}>
        <Drawer.Content placement="bottom">
          <Drawer.Dialog className="lk-pbar-sheet">
            <Drawer.Handle />
            <Drawer.CloseTrigger aria-label={pbar.close} />
            <Drawer.Header>
              <Drawer.Heading className="lk-pbar-ml">{bar.groupLabel}</Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body className="lk-pbar-sheet-in">
              <SiblingLinks bar={bar} copy={copy} label={false} onPick={() => close()} />
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </>
  );
}
