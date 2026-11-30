/**
 * Frames that work (owner, 19 Nov 2026: "why all widgets on the landing page not interactive, I can
 * switch the tabs and the toggles and so on ... even mobile app frames"). Started once per page by
 * `MotionRuntime` (./motion-client), also under `prefers-reduced-motion` (only the self-playing and
 * the fades are off then).
 *
 * A frame is `LiveShot`'s `[data-ld-frame]` box: a captured product screen, drawn inert. This layer
 * makes the frames of a page answer, at run time, without changing the captured markup (so a screen
 * that is re-captured keeps working). LOCAL STATE ONLY: nothing is saved or sent, nothing is
 * fetched but the next screen of a phone's own series (a static chunk of the site), the data is the
 * screen's own made-up data.
 *
 * - Segmented controls (`.seg`), tabs (`.tabs`) and chip rows with a chosen chip become real
 *   buttons; pressing one moves the choice (and fades the screen's longest list, turned one place
 *   per option, so the switch is seen); arrow keys move along tabs.
 * - A toggle (`.switch`) is a real `role="switch"` button and flips.
 * - A table row opens a drawer made of that row's own cells (made-up data); Esc and the close button
 *   shut it and give the focus back.
 * - A phone frame that is one of a numbered series (`<name>-1`, `-2`, `-3`; ./live-frame-flows)
 *   goes through its screens: a press on a control moves on, the dots under it jump to any screen
 *   (real buttons, the current one `aria-current`). A scrolling screen scrolls inside the frame.
 * - Anything else that looks pressable (a button, a link, an icon button, a chip) answers with a
 *   short note: "Example screen: nothing here is saved or sent." No frame looks clickable without
 *   doing something.
 * - A frame that plays on its own (registry only) moves on every 4 s while it is ON THE STAGE
 *   (L23, ./enter-band), stops when the visitor touches it, resumes after 8 s untouched, and never
 *   plays under reduced motion. One timer for the page.
 * - The frame is a labelled region ("Example of the console" / "Example of the app"); Tab moves
 *   through its real buttons. A frame inside a link, a menu or a dialog stays as it was (inert).
 *
 * The CSS is src/styles/land/live-frame.css. Behaviour is pinned by scripts/__tests__/live-frame.test.mjs.
 */
import type { CopyLocale } from "@/src/functions/i18n/locale.function";
import { fill } from "@/src/constants/marketing/copy.constant";
import {
  dropIndex,
  isAddLabel,
  nextCardPos,
} from "@/src/functions/marketing/live-frame-board.function";
import {
  frameScreens,
  LIVE_FRAME_FLOWS,
  swapRootClass,
} from "@/src/functions/marketing/live-frame-flows.function";
import { LIVE_FRAME_REELS } from "@/src/functions/marketing/live-frame-reels.function";
import { frameWords, type FrameWords } from "@/src/functions/marketing/live-frame-words.function";
import type { LiveShotData } from "@/src/constants/marketing/live-shots";

import { inEnterBand } from "./enter-band";
import { inertAnchors } from "./live-shot-html";

/** The index of the 602 captured screens: loaded only by a frame that may be a flow, never by a page. */
type ShotIndex = Readonly<Record<string, () => Promise<{ default: LiveShotData }>>>;
const loadShots = (): Promise<ShotIndex> =>
  import("@/src/constants/marketing/live-shots").then((m) => m.LIVE_SHOTS);

const FRAME = "[data-ld-frame]";
/** A frame inside one of these keeps its inert, decorative look: the host handles the press. */
const SKIP_HOST =
  "a, button, [role='link'], .ld-mega, dialog, [role='dialog'], header, nav, [role='button'], [data-href]";
/**
 * What looks pressable and has no behaviour of its own: it answers with the note (or goes on). The
 * captured CSS gives these a hover or a pointer, so a press must answer.
 */
const LOOSE =
  ".btn, .alink, .iconbtn, .chip, .fr-tab, .li, .cbx, .radio, .choice, .acard, .ev, .drop, .sel, .stepper > *, .tabbar > *, [data-a], button:not([data-ld-fc-i]):not(.ld-fc-open):not(.ld-fc-close):not([data-ld-fc-switch]):not([data-ld-fc-to])";
const AUTO_MS = 4000;
const IDLE_MS = 8000;
/** A demo frame a visitor changed returns to its first state after this long untouched. */
const IDLE_RESET_MS = 20_000;
/** A reel's dwell on a tab (R3): 4.5 s, 7 s when the screen holds more than about 25 words. */
const DWELL_MS = 4500;
const DWELL_LONG_MS = 7000;
const LONG_WORDS = 25;
/** At most six tabs play as a reel (R3). */
const REEL_MIN = 2;
const REEL_MAX = 6;
const HINT_MS = 2400;

interface Flow {
  names: string[];
  index: number;
  autoplay: boolean;
}

/** What a frame looked like when it began to answer: the state an idle reset returns it to. */
interface Initial {
  /** Each group of options and the option that was open. */
  groups: [HTMLElement, HTMLElement][];
  switches: [HTMLElement, boolean][];
  inputs: [HTMLElement, string][];
  /** The screen of a phone flow that was shown. */
  flowIndex: number;
  /** Each movable board card with its column and the card that followed it. */
  cards: [HTMLElement, Element, Element | null][];
}

/** A board card lifted with the keyboard: where it came from, to put it back on Escape. */
interface Lift {
  card: HTMLElement;
  parent: Element;
  next: Element | null;
}

/** A row of tabs playing as a reel (R3, R4): the line on the open tab is the clock. */
interface Reel {
  group: HTMLElement;
  /** A person touched it (tap, click, key): it never plays again (R4). */
  stopped: boolean;
  hover: boolean;
  inside: boolean;
  /** Enough of the frame is on screen. */
  visible: boolean;
}

interface FrameState {
  box: HTMLElement;
  screen: HTMLElement;
  words: FrameWords;
  phone: boolean;
  flow: Flow | null;
  /** The shot index, once a frame that may be a flow has loaded it. */
  shots: ShotIndex | null;
  nav: HTMLElement | null;
  hint: HTMLElement;
  hintTimer: number;
  drawer: HTMLElement | null;
  opener: HTMLElement | null;
  lift: Lift | null;
  /** The original order of each list the options turn, to turn from the same start. */
  orders: WeakMap<Element, Element[]>;
  /** The shot's name ("<area>/<name>"), as `LiveShot` writes it. */
  shot: string | undefined;
  /** The tab row that plays as a reel (ui.md R2 to R6), when this frame is registered as one. */
  reel: Reel | null;
  /** The tabpanel of each row of tabs. */
  panels: WeakMap<Element, HTMLElement>;
  /** A visitor changed something: after IDLE_RESET_MS untouched the frame goes back to `initial`. */
  dirty: boolean;
  initial: Initial | null;
  lastTouch: number;
  lastAdvance: number;
  busy: boolean;
  alive: boolean;
  off: () => void;
}

const text = (el: Element | null | undefined): string =>
  (el?.textContent ?? "").replace(/\s+/g, " ").trim();

/** The same element as a real `<button type="button">`: attributes and children carried over. */
function asButton(el: Element): HTMLButtonElement {
  const b = document.createElement("button");
  for (const a of el.attributes) b.setAttribute(a.name, a.value);
  b.type = "button";
  while (el.firstChild) b.append(el.firstChild);
  el.replaceWith(b);
  return b;
}

/** A name for a control that has none: the label of the row it sits in. */
function nameOf(el: Element): string {
  const own = el.getAttribute("aria-label");
  if (own) return own;
  const row = el.closest(".l7-pr, .setrow, label, .row, li, tr");
  const head = row?.querySelector("b, strong, .small");
  return (text(head && !head.contains(el) ? head : null) || text(row)).slice(0, 60);
}

/** A board card's title: its first heading or bold line, else the start of its text. */
function cardName(card: Element): string {
  const head = card.querySelector("b, strong, h3, h4, .small");
  return (text(head) || text(card)).slice(0, 60);
}

export function startLiveFrames(
  settingsWords?: Partial<FrameWords> | null,
  locale: CopyLocale = "en",
): () => void {
  const words = frameWords(settingsWords, locale);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const frames = new Set<FrameState>();
  const seen = new WeakSet<Element>();
  let timer = 0;
  let queued = 0;
  let stopped = false;
  let uid = 0;
  const byBox = new WeakMap<Element, FrameState>();
  /** One observer for every reel of the page: is enough of the frame on screen? */
  let reelIo: IntersectionObserver | null = null;

  /* ------------------------------------------------------------------------------- controls */

  /** A group of options (segments, tabs, chips) as real buttons. */
  const makeGroup = (st: FrameState, group: HTMLElement, kids: Element[], kind: string) => {
    group.dataset.ldFc = kind;
    const tabs = kind === "tabs";
    // the board's own label and a radiogroup role are kept (146 segments and 14 tab rows have a label)
    if (tabs) group.setAttribute("role", "tablist");
    else if (group.getAttribute("role") !== "radiogroup") group.setAttribute("role", "group");
    if (!group.getAttribute("aria-label")) group.setAttribute("aria-label", st.words.options);
    kids.forEach((kid, i) => {
      const b = asButton(kid);
      b.dataset.ldFcI = String(i);
      const on = b.classList.contains("on");
      if (tabs) {
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      } else if (b.getAttribute("role") === "radio") {
        // a radio is checked, not pressed
        b.setAttribute("aria-checked", String(on));
      } else {
        b.setAttribute("aria-pressed", String(on));
      }
    });
    if (tabs && !group.querySelector('[aria-selected="true"]')) {
      const first = group.querySelector<HTMLElement>("button");
      if (first) first.tabIndex = 0;
    }
    if (tabs) {
      // a tablist owns only tabs: a spacer child (no text, so not a tab) is presentational
      for (const child of group.children) {
        if (!child.hasAttribute("data-ld-fc-i")) child.setAttribute("role", "presentation");
      }
      linkPanel(st, group);
    }
  };

  /** The list the options turn: the screen's longest list (a table body or a `.list`). */
  const longestList = (st: FrameState): HTMLElement | undefined => {
    const lists = [...st.screen.querySelectorAll<HTMLElement>("tbody, .list")].filter(
      (c) => c.children.length >= 3 && !c.closest(".ld-fc-drawer"),
    );
    return lists.sort((a, b) => b.children.length - a.children.length)[0];
  };

  /**
   * Real tablist, tab and tabpanel (R6): every tab has an id and controls the panel, which is the
   * list the tabs turn (else the element after the row) and is labelled by the open tab.
   */
  const linkPanel = (st: FrameState, group: HTMLElement) => {
    const panel = longestList(st) ?? group.nextElementSibling;
    if (!(panel instanceof HTMLElement) || panel.contains(group)) return;
    const base = `ld-fc${++uid}`;
    panel.id ||= `${base}-panel`;
    panel.setAttribute("role", "tabpanel");
    st.panels.set(group, panel);
    for (const [i, tab] of [
      ...group.querySelectorAll<HTMLElement>(":scope > [role='tab']"),
    ].entries()) {
      tab.id ||= `${base}-tab${i}`;
      tab.setAttribute("aria-controls", panel.id);
      if (tab.getAttribute("aria-selected") === "true")
        panel.setAttribute("aria-labelledby", tab.id);
    }
  };

  /** Turns what a screen holds into controls; safe to run again after the screen is replaced. */
  const prepare = (st: FrameState): number => {
    const { screen } = st;
    let wired = 0;
    for (const group of screen.querySelectorAll<HTMLElement>(".seg, .tabs")) {
      if (group.dataset.ldFc) continue;
      const kids = [...group.children].filter((k) => text(k) !== "");
      if (kids.length < 2) continue;
      makeGroup(st, group, kids, group.classList.contains("tabs") ? "tabs" : "seg");
      wired += kids.length;
    }
    // a row of chips with a chosen one is a filter row: pick one
    const parents = new Set<HTMLElement>();
    for (const chip of screen.querySelectorAll<HTMLElement>(".chip")) {
      if (chip.parentElement && !chip.parentElement.dataset.ldFc) parents.add(chip.parentElement);
    }
    for (const parent of parents) {
      const kids = [...parent.children].filter((k) => k.classList.contains("chip"));
      if (kids.length >= 2 && kids.some((k) => k.classList.contains("on"))) {
        makeGroup(st, parent, kids, "chips");
        wired += kids.length;
      }
    }
    for (const sw of screen.querySelectorAll<HTMLElement>(".switch")) {
      if (sw.tagName === "BUTTON") continue;
      const b = asButton(sw);
      b.dataset.ldFcSwitch = "";
      b.setAttribute("role", "switch");
      b.setAttribute("aria-checked", String(b.classList.contains("on")));
      if (!b.getAttribute("aria-label")) b.setAttribute("aria-label", nameOf(b));
      wired++;
    }
    // a field that looks typeable takes typing, in place (its look stays the board's): local only,
    // nothing is kept or sent; a single-line one ignores Enter
    for (const field of screen.querySelectorAll<HTMLElement>(".input")) {
      if (
        field.dataset.ldFcInput !== undefined ||
        field.closest("[data-ld-fc], button, label > input")
      )
        continue;
      field.contentEditable = "plaintext-only";
      if (field.contentEditable !== "plaintext-only") field.contentEditable = "true";
      field.dataset.ldFcInput = "";
      field.setAttribute("role", "textbox");
      if (field.classList.contains("area")) field.setAttribute("aria-multiline", "true");
      if (!field.getAttribute("aria-label")) field.setAttribute("aria-label", nameOf(field));
      field.spellcheck = false;
      wired++;
    }
    for (const tr of screen.querySelectorAll<HTMLTableRowElement>("table.tbl tbody tr")) {
      const first = tr.cells[0];
      if (!first || tr.dataset.ldFcRow !== undefined) continue;
      tr.dataset.ldFcRow = "";
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ld-fc-open";
      b.setAttribute("aria-haspopup", "dialog");
      b.setAttribute("aria-label", `${st.words.details}: ${text(first).slice(0, 60)}`);
      first.prepend(b);
      wired++;
    }
    // board cards can be moved (drag, or Space and the arrow keys): a real role, a name, a tab stop
    for (const card of screen.querySelectorAll<HTMLElement>(".kan-card")) {
      if (card.dataset.ldFcCard !== undefined || !card.closest(".kan-col")) continue;
      card.dataset.ldFcCard = "";
      card.tabIndex = 0;
      card.setAttribute("role", "group");
      card.setAttribute("aria-roledescription", st.words.cardRole);
      card.setAttribute("aria-label", cardName(card));
      wired++;
    }
    // an "Add" button opens a small form that adds an example item (local only)
    for (const el of screen.querySelectorAll<HTMLElement>(".btn")) {
      if (el.dataset.ldFcAdd !== undefined || !isAddLabel(text(el))) continue;
      if (el.closest("[data-ld-fc], .ld-fc-drawer, form, label")) continue;
      const b = el.tagName === "BUTTON" ? (el as HTMLButtonElement) : asButton(el);
      b.dataset.ldFcAdd = "";
      b.setAttribute("aria-haspopup", "dialog");
      wired++;
    }
    for (const el of screen.querySelectorAll<HTMLElement>(LOOSE)) {
      if (el.dataset.ldFcLoose !== undefined || el.dataset.ldFcAdd !== undefined) continue;
      // (the frame's own box carries data-ld-fc too: it is not a group of options)
      if (
        el.closest(
          "[data-ld-fc]:not([data-ld-frame]), [data-ld-fc-switch], .ld-fc-drawer, .ld-fc-open",
        )
      )
        continue;
      el.dataset.ldFcLoose = "";
      wired++;
    }
    return wired;
  };

  /**
   * A phone's page that the board clipped scrolls inside its frame. Only inside the phone's screen,
   * never the screen root (the drawer would draw at its scroll offset) and never a console's cards.
   */
  const markScrollers = (st: FrameState): number => {
    if (!st.phone) return 0;
    const root = st.screen.querySelector<HTMLElement>(".fr-screen");
    if (!root) return 0;
    const found: HTMLElement[] = [];
    for (const el of [...root.querySelectorAll<HTMLElement>("*")].slice(0, 500)) {
      if (el.clientHeight < 120 || el.scrollHeight <= el.clientHeight + 8) continue;
      const oy = getComputedStyle(el).overflowY;
      if (oy === "hidden" || oy === "clip" || oy === "auto" || oy === "scroll") found.push(el);
    }
    // the innermost ones: a scroller that holds another is not the one the finger is on
    const inner = found.filter((el) => !found.some((o) => o !== el && el.contains(o)));
    for (const el of inner) {
      el.dataset.ldFcScroll = "";
      el.tabIndex = 0;
      el.setAttribute("role", "region");
      el.setAttribute("aria-label", st.words.scroll);
    }
    return inner.length;
  };

  /** Options move the choice; the longest list turns one place per option, so the switch is seen. */
  const vary = (st: FrameState, index: number) => {
    const list = longestList(st);
    if (!list) return;
    let order = st.orders.get(list);
    if (!order) {
      order = [...list.children];
      st.orders.set(list, order);
    }
    const k = index % order.length;
    for (const el of [...order.slice(k), ...order.slice(0, k)]) list.append(el);
    list.classList.remove("ld-fc-swap");
    void list.offsetWidth;
    list.classList.add("ld-fc-swap");
  };

  /** Marks the option open in its group (classes and aria); returns its index, or -1. */
  const select = (st: FrameState, btn: HTMLElement): number => {
    const group = btn.parentElement;
    if (!group) return -1;
    const tabs = group.dataset.ldFc === "tabs";
    const items = [...group.querySelectorAll<HTMLElement>(":scope > [data-ld-fc-i]")];
    items.forEach((b) => {
      const on = b === btn;
      b.classList.toggle("on", on);
      if (tabs) {
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      } else if (b.getAttribute("role") === "radio") {
        b.setAttribute("aria-checked", String(on));
      } else {
        b.setAttribute("aria-pressed", String(on));
      }
    });
    // the panel is labelled by the open tab (R6)
    if (tabs && btn.id) st.panels.get(group)?.setAttribute("aria-labelledby", btn.id);
    return items.indexOf(btn);
  };

  /** The visitor's change (the reel's own advance is not one): the list turns and the frame is dirty. */
  const choose = (st: FrameState, btn: HTMLElement, byPerson = true) => {
    if (byPerson) markDirty(st);
    const at = select(st, btn);
    if (at >= 0) vary(st, at);
  };

  /* ------------------------------------------------------------------------- the idle reset */

  /** Something a visitor changed: the page timer will return the frame to its first state when idle. */
  const markDirty = (st: FrameState) => {
    st.dirty = true;
    if (!timer) timer = window.setInterval(tick, 1000);
  };

  const captureInitial = (st: FrameState): Initial => ({
    groups: [...st.screen.querySelectorAll<HTMLElement>("[data-ld-fc]")].flatMap((g) => {
      const open = g.querySelector<HTMLElement>(":scope > [data-ld-fc-i].on");
      return open ? [[g, open] as [HTMLElement, HTMLElement]] : [];
    }),
    switches: [...st.screen.querySelectorAll<HTMLElement>("[data-ld-fc-switch]")].map((s) => [
      s,
      s.classList.contains("on"),
    ]),
    inputs: [...st.screen.querySelectorAll<HTMLElement>("[data-ld-fc-input]")].map((f) => [
      f,
      f.textContent ?? "",
    ]),
    flowIndex: st.flow?.index ?? 0,
    cards: [...st.screen.querySelectorAll<HTMLElement>("[data-ld-fc-card]")].flatMap((c) =>
      c.parentElement
        ? [[c, c.parentElement, c.nextElementSibling] as [HTMLElement, Element, Element | null]]
        : [],
    ),
  });

  /** Back to the first state: choices, lists, switches, fields, the drawer, the note, the first screen. */
  const resetFrame = async (st: FrameState) => {
    const first = st.initial;
    if (!first || !st.alive) return;
    st.dirty = false;
    closeDrawer(st, false);
    window.clearTimeout(st.hintTimer);
    st.hint.classList.remove("is-on");
    st.hint.textContent = "";
    if (st.flow && st.flow.index !== first.flowIndex) {
      // a fresh screen is the board's own markup: its controls are already in their first state
      await go(st, first.flowIndex, false);
      st.initial = captureInitial(st);
      return;
    }
    // added items go; every card goes back to its column and place (last first, so each next sibling is home)
    st.lift = null;
    for (const el of st.screen.querySelectorAll("[data-ld-fc-added]")) el.remove();
    for (const [card, parent, next] of [...first.cards].reverse()) {
      if (!card.isConnected && !parent.isConnected) continue;
      parent.insertBefore(card, next?.parentElement === parent ? next : null);
      card.classList.remove("ld-fc-lift");
      card.style.transform = "";
    }
    for (const col of st.screen.querySelectorAll(".ld-fc-over")) col.classList.remove("ld-fc-over");
    for (const [group, open] of first.groups) if (group.isConnected) select(st, open);
    for (const [sw, on] of first.switches) {
      sw.classList.toggle("on", on);
      sw.setAttribute("aria-checked", String(on));
    }
    for (const [field, value] of first.inputs) field.textContent = value;
    // every list an option turned goes back to the order the board drew
    for (const list of st.screen.querySelectorAll<HTMLElement>("tbody, .list")) {
      const order = st.orders.get(list);
      if (!order) continue;
      for (const el of order) list.append(el);
      list.classList.remove("ld-fc-swap");
    }
  };

  /* ------------------------------------------------------------------------------------ reels */

  /** Run only while it may (R4): not stopped, enough on screen, played in (L23), nobody on it. */
  const syncReel = (st: FrameState) => {
    const r = st.reel;
    if (!r) return;
    const started = !st.box.hasAttribute("data-ld-wait") || st.box.hasAttribute("data-ld-in");
    const run =
      !r.stopped &&
      r.visible &&
      started &&
      !r.hover &&
      !r.inside &&
      !document.hidden &&
      !reduce.matches;
    st.box.classList.toggle("ld-fc-reel-run", run);
  };

  /** The first tap, click or key by a person stops a reel for good (R4). */
  const stopReel = (st: FrameState) => {
    if (!st.reel || st.reel.stopped) return;
    st.reel.stopped = true;
    st.box.classList.add("ld-fc-reel-off");
    syncReel(st);
  };

  /** A registered frame's row of 2 to 6 tabs plays: the line on the open tab fills over its dwell. */
  const startReel = (st: FrameState): boolean => {
    if (reduce.matches || !st.shot || !LIVE_FRAME_REELS.has(st.shot)) return false;
    const group = st.screen.querySelector<HTMLElement>('[data-ld-fc="tabs"]');
    const tabs = group ? [...group.querySelectorAll<HTMLElement>(":scope > [role='tab']")] : [];
    if (!group || tabs.length < REEL_MIN || tabs.length > REEL_MAX) return false;
    const wordCount = (el: Element) => text(el).split(" ").filter(Boolean).length;
    const dwell = wordCount(st.screen) - wordCount(group) > LONG_WORDS ? DWELL_LONG_MS : DWELL_MS;
    group.style.setProperty("--ld-dwell", `${dwell}ms`);
    st.reel = { group, stopped: false, hover: false, inside: false, visible: false };
    st.box.classList.add("ld-fc-reel");
    // the line ends: the next tab opens, and it loops (no announcement: nothing is live)
    group.addEventListener("animationend", (e) => {
      if (e.animationName !== "ld-fc-line") return;
      const all = [...group.querySelectorAll<HTMLElement>(":scope > [role='tab']")];
      const at = all.findIndex((t) => t.getAttribute("aria-selected") === "true");
      const next = all[(at + 1) % all.length];
      if (next && st.reel && !st.reel.stopped) choose(st, next, false);
    });
    reelIo ??= new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const s = byBox.get(e.target);
          if (!s?.reel) continue;
          s.reel.visible =
            e.isIntersecting &&
            (e.intersectionRatio >= 0.4 || e.intersectionRect.height >= window.innerHeight * 0.4);
          syncReel(s);
        }
      },
      { threshold: [0, 0.2, 0.4, 0.6] },
    );
    reelIo.observe(st.box);
    return true;
  };

  /* ------------------------------------------------------------------------ note and drawer */

  const showHint = (st: FrameState, message = st.words.hint) => {
    st.hint.textContent = message;
    st.hint.classList.add("is-on");
    window.clearTimeout(st.hintTimer);
    st.hintTimer = window.setTimeout(() => {
      st.hint.classList.remove("is-on");
      st.hint.textContent = "";
    }, HINT_MS);
  };

  const closeDrawer = (st: FrameState, restoreFocus = true) => {
    if (!st.drawer) return;
    st.screen.querySelector(".ld-fc-scrim")?.remove();
    st.drawer.remove();
    st.drawer = null;
    if (restoreFocus && st.opener?.isConnected) st.opener.focus();
    st.opener = null;
  };

  const openDrawer = (st: FrameState, row: HTMLTableRowElement) => {
    closeDrawer(st, false);
    const cells = [...row.cells];
    const heads = [...(row.closest("table")?.tHead?.rows[0]?.cells ?? [])].map((c) => text(c));
    const title = text(cells[0]);
    const scrim = document.createElement("div");
    scrim.className = "ld-fc-scrim";
    const d = document.createElement("div");
    d.className = "ld-fc-drawer";
    d.setAttribute("role", "dialog");
    d.setAttribute("aria-label", `${st.words.details}: ${title}`);
    d.style.setProperty(
      "--ld-fc-dir",
      getComputedStyle(st.screen).direction === "rtl" ? "-1" : "1",
    );
    const head = document.createElement("div");
    head.className = "ld-fc-head";
    const h = document.createElement("strong");
    h.textContent = title;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "ld-fc-close";
    close.setAttribute("aria-label", st.words.close);
    close.textContent = "×";
    head.append(h, close);
    const list = document.createElement("dl");
    cells.slice(1).forEach((cell, i) => {
      const v = text(cell);
      if (!v) return;
      const dt = document.createElement("dt");
      dt.textContent = heads[i + 1] ?? "";
      const dd = document.createElement("dd");
      dd.textContent = v;
      list.append(dt, dd);
    });
    d.append(head, list);
    st.screen.append(scrim, d);
    st.drawer = d;
    st.opener = row.querySelector<HTMLElement>(".ld-fc-open");
    markDirty(st);
    close.focus();
  };

  /* --------------------------------------------------------------------------- add-forms */

  /** Where an "Add" button's item goes: a board column, a table body or a list near the button, else the screen's longest. */
  const addTarget = (st: FrameState, btn: HTMLElement): HTMLElement | undefined => {
    const okay = (c: HTMLElement) => !c.closest(".ld-fc-drawer");
    for (
      let el: HTMLElement | null = btn.parentElement;
      el && el !== st.screen;
      el = el.parentElement
    ) {
      const near = [...el.querySelectorAll<HTMLElement>(".kan-col, tbody, .list")].filter(okay);
      if (near.length) return near[0];
    }
    return longestList(st);
  };

  /** The new item: the last one cloned, its first text becomes the name, a table row's other cells a dash. */
  const addItem = (st: FrameState, btn: HTMLElement, name: string) => {
    const target = addTarget(st, btn);
    if (!target) return showHint(st);
    const rows = [...target.children].filter(
      (c) => !c.classList.contains("kan-h") && !c.hasAttribute("data-ld-fc-added"),
    );
    const model = rows[rows.length - 1];
    if (!model) return showHint(st);
    const item = model.cloneNode(true) as HTMLElement;
    item.dataset.ldFcAdded = "";
    for (const el of [item, ...item.querySelectorAll<HTMLElement>("[id]")])
      el.removeAttribute("id");
    if (item instanceof HTMLTableRowElement) {
      [...item.cells].forEach((cell, i) => {
        if (i === 0) return;
        cell.textContent = "—";
      });
    }
    // the first text of the item is the name; the other texts of a card are emptied
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    let first = true;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!(n.nodeValue ?? "").trim() || n.parentElement?.closest(".ld-fc-open")) continue;
      n.nodeValue = first ? name : "";
      first = false;
    }
    for (const el of item.querySelectorAll<HTMLElement>("[data-ld-fc-card], .ld-fc-open")) {
      el.setAttribute(
        "aria-label",
        el.classList.contains("ld-fc-open") ? `${st.words.details}: ${name}` : name,
      );
    }
    if (item.hasAttribute("data-ld-fc-card")) item.setAttribute("aria-label", name);
    target.append(item);
    markDirty(st);
    prepare(st);
  };

  const openAdd = (st: FrameState, btn: HTMLElement) => {
    closeDrawer(st, false);
    const scrim = document.createElement("div");
    scrim.className = "ld-fc-scrim";
    const d = document.createElement("form");
    d.className = "ld-fc-drawer ld-fc-add";
    d.setAttribute("role", "dialog");
    d.setAttribute("aria-label", st.words.addForm);
    d.style.setProperty(
      "--ld-fc-dir",
      getComputedStyle(st.screen).direction === "rtl" ? "-1" : "1",
    );
    const head = document.createElement("div");
    head.className = "ld-fc-head";
    const h = document.createElement("strong");
    h.textContent = st.words.addForm;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "ld-fc-close";
    close.setAttribute("aria-label", st.words.close);
    close.textContent = "×";
    head.append(h, close);
    const label = document.createElement("label");
    label.className = "ld-fc-field";
    const cap = document.createElement("span");
    cap.textContent = st.words.addName;
    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = 40;
    input.autocomplete = "off";
    input.spellcheck = false;
    label.append(cap, input);
    const row = document.createElement("div");
    row.className = "ld-fc-actions";
    const ok = document.createElement("button");
    ok.type = "submit";
    ok.className = "ld-fc-ok";
    ok.textContent = st.words.addSubmit;
    const no = document.createElement("button");
    no.type = "button";
    no.className = "ld-fc-close";
    no.textContent = st.words.addCancel;
    row.append(ok, no);
    d.append(head, label, row);
    d.addEventListener("submit", (e) => {
      e.preventDefault();
      addItem(st, btn, input.value.trim() || st.words.addEmpty);
      closeDrawer(st);
    });
    st.screen.append(scrim, d);
    st.drawer = d;
    st.opener = btn;
    markDirty(st);
    input.focus();
  };

  /* -------------------------------------------------------------------------- board cards */

  /** The columns of the board a card is on, with the cards each holds (the lifted one taken out). */
  const boardOf = (card: HTMLElement) => {
    const cols = [...(card.closest(".kan")?.querySelectorAll<HTMLElement>(".kan-col") ?? [])];
    const cards = (col: Element) =>
      [...col.querySelectorAll<HTMLElement>(":scope > .kan-card")].filter((c) => c !== card);
    return { cols, cards };
  };

  const placeCard = (card: HTMLElement, col: HTMLElement, at: number, others: HTMLElement[]) => {
    col.insertBefore(card, others[at] ?? null);
  };

  /** Space lifts or drops the focused card; the arrows move it (left and right: column, up and down: place). */
  const cardKey = (st: FrameState, card: HTMLElement, e: KeyboardEvent): boolean => {
    const lifted = st.lift?.card === card;
    if (e.key === " " || e.key === "Enter") {
      if (!lifted && card.parentElement) {
        st.lift = { card, parent: card.parentElement, next: card.nextElementSibling };
        card.classList.add("ld-fc-lift-key");
        card.setAttribute("aria-pressed", "true");
        showHint(st, fill(st.words.cardLift, { name: cardName(card) }));
        markDirty(st);
      } else if (lifted) {
        st.lift = null;
        card.classList.remove("ld-fc-lift-key");
        card.removeAttribute("aria-pressed");
        const { cols } = boardOf(card);
        showHint(
          st,
          fill(st.words.cardDrop, {
            n: cols.indexOf(card.parentElement as HTMLElement) + 1,
            m: cols.length,
          }),
        );
      }
      return true;
    }
    if (!lifted || !st.lift) return false;
    if (e.key === "Escape") {
      st.lift.parent.insertBefore(
        card,
        st.lift.next?.parentElement === st.lift.parent ? st.lift.next : null,
      );
      st.lift = null;
      card.classList.remove("ld-fc-lift-key");
      card.removeAttribute("aria-pressed");
      showHint(st, st.words.cardBack);
      card.focus();
      return true;
    }
    if (!e.key.startsWith("Arrow")) return false;
    const { cols, cards } = boardOf(card);
    const here = cols.indexOf(card.parentElement as HTMLElement);
    if (here < 0) return false;
    const at = [...(card.parentElement?.querySelectorAll(":scope > .kan-card") ?? [])].indexOf(
      card,
    );
    const rtl = getComputedStyle(st.screen).direction === "rtl";
    const to = nextCardPos(
      { col: here, at },
      e.key,
      cols.map((c) => cards(c).length),
      rtl,
    );
    const col = cols[to.col];
    if (col && (to.col !== here || to.at !== at)) {
      placeCard(card, col, to.at, cards(col));
      card.focus();
      showHint(st, fill(st.words.cardMoved, { n: to.col + 1, m: cols.length }));
      markDirty(st);
    }
    return true;
  };

  /** Pointer drag (mouse, touch, pen): the card follows the pointer, the column under it lights, a drop places it. */
  const startDrag = (st: FrameState, card: HTMLElement, down: PointerEvent) => {
    const scale = st.screen.getBoundingClientRect().width / (st.screen.offsetWidth || 1) || 1;
    let moved = false;
    const over = (x: number, y: number) => {
      card.style.pointerEvents = "none";
      const col = document.elementFromPoint(x, y)?.closest<HTMLElement>(".kan-col");
      card.style.pointerEvents = "";
      return col && st.screen.contains(col) && col.closest(".kan") === card.closest(".kan")
        ? col
        : null;
    };
    const mark = (col: HTMLElement | null) => {
      for (const c of st.screen.querySelectorAll(".ld-fc-over"))
        if (c !== col) c.classList.remove("ld-fc-over");
      col?.classList.add("ld-fc-over");
    };
    const move = (e: PointerEvent) => {
      const dx = e.clientX - down.clientX;
      const dy = e.clientY - down.clientY;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) {
        moved = true;
        card.classList.add("ld-fc-lift");
        markDirty(st);
      }
      st.lastTouch = performance.now();
      card.style.transform = `translate(${dx / scale}px, ${dy / scale}px)`;
      mark(over(e.clientX, e.clientY));
    };
    const finish = (e: PointerEvent, drop: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      if (!moved) return;
      const col = drop ? over(e.clientX, e.clientY) : null;
      mark(null);
      card.classList.remove("ld-fc-lift");
      card.style.transform = "";
      if (col) {
        const others = [...col.querySelectorAll<HTMLElement>(":scope > .kan-card")].filter(
          (c) => c !== card,
        );
        const at = dropIndex(
          others.map((c) => c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2),
          e.clientY,
        );
        placeCard(card, col, at, others);
        const { cols } = boardOf(card);
        showHint(st, fill(st.words.cardDrop, { n: cols.indexOf(col) + 1, m: cols.length }));
      }
      // the click that follows a drag is not a press on the card
      const swallow = (ev: Event) => ev.stopPropagation();
      card.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => card.removeEventListener("click", swallow, true), 0);
    };
    const up = (e: PointerEvent) => finish(e, true);
    const cancel = (e: PointerEvent) => finish(e, false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  /* ------------------------------------------------------------------------- phone screens */

  const updateNav = (st: FrameState) => {
    const flow = st.flow;
    if (!st.nav || !flow) return;
    st.nav.querySelectorAll<HTMLElement>("[data-ld-fc-to]").forEach((b, i) => {
      if (i === flow.index) b.setAttribute("aria-current", "true");
      else b.removeAttribute("aria-current");
    });
  };

  const go = async (st: FrameState, to: number, focus = true) => {
    const flow = st.flow;
    if (!flow || st.busy || to === flow.index || to < 0 || to >= flow.names.length) return;
    const load = st.shots?.[flow.names[to] ?? ""];
    if (!load) return;
    st.busy = true;
    try {
      const next = (await load()).default;
      if (!st.alive) return;
      // a swap removes the focused element: remember it, and give the focus to the current dot
      const hadFocus = st.screen.contains(document.activeElement);
      closeDrawer(st, false);
      st.screen.innerHTML = inertAnchors(next.html);
      st.screen.className = swapRootClass(st.screen.className, next);
      for (const [k, v] of Object.entries(next.rootStyle ?? {})) st.screen.style.setProperty(k, v);
      // the size of the screen and its box follow the new board (the same as `LiveShot` draws it)
      st.screen.lang = next.lang;
      st.screen.style.width = `${next.viewW}px`;
      st.screen.style.height = `${next.viewH}px`;
      st.screen.style.transform = `scale(tan(atan2(100cqw, ${next.viewW}px)))`;
      st.box.style.aspectRatio = `${next.viewW} / ${next.viewH}`;
      flow.index = to;
      if (focus) markDirty(st);
      prepare(st);
      markScrollers(st);
      updateNav(st);
      st.lastAdvance = performance.now();
      if (focus || hadFocus) {
        st.nav?.querySelector<HTMLElement>("[aria-current]")?.focus({ preventScroll: true });
      }
    } catch {
      // the next screen could not be loaded (offline): the frame stays on the one it shows
    } finally {
      st.busy = false;
    }
  };

  const buildNav = (st: FrameState) => {
    const flow = st.flow;
    if (!flow) return;
    const nav = document.createElement("div");
    nav.className = "ld-fc-nav";
    nav.setAttribute("role", "group");
    nav.setAttribute("aria-label", st.words.screens);
    flow.names.forEach((_, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ld-fc-dot";
      b.dataset.ldFcTo = String(i);
      b.setAttribute("aria-label", fill(st.words.screenN, { n: i + 1, m: flow.names.length }));
      nav.append(b);
    });
    st.box.append(nav);
    st.nav = nav;
    updateNav(st);
  };

  /* ------------------------------------------------------------------------------- a frame */

  /** Makes a frame answer, once its screens are known (see `enhance`). */
  const activate = (st: FrameState) => {
    const { box, screen, hint, phone } = st;
    if (box.dataset.ldFc !== undefined) return;
    const wired = prepare(st);
    const scrolls = markScrollers(st);
    if (!wired && !scrolls && !st.flow) return;

    // the screen is no longer decoration: it can be reached, and says what it is
    screen.removeAttribute("aria-hidden");
    screen.removeAttribute("inert");
    screen.inert = false;
    box.setAttribute("role", "region");
    const alt = box.getAttribute("aria-label");
    const label = phone ? words.app : words.console;
    box.setAttribute("aria-label", alt ? `${label}: ${alt}` : label);
    box.dataset.ldFc = "";
    box.append(hint);
    buildNav(st);
    byBox.set(box, st);
    startReel(st);
    st.initial = captureInitial(st);

    const touch = () => {
      st.lastTouch = performance.now();
    };
    const onClick = (e: MouseEvent) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      touch();
      const dot = t.closest<HTMLElement>("[data-ld-fc-to]");
      if (dot) {
        void go(st, Number(dot.dataset.ldFcTo));
        return;
      }
      if (t.closest(".ld-fc-drawer, .ld-fc-scrim")) {
        if (t.closest(".ld-fc-close, .ld-fc-scrim")) closeDrawer(st);
        return;
      }
      const add = t.closest<HTMLElement>("[data-ld-fc-add]");
      if (add) {
        openAdd(st, add);
        return;
      }
      const option = t.closest<HTMLElement>("[data-ld-fc-i]");
      if (option) {
        choose(st, option);
        return;
      }
      const sw = t.closest<HTMLElement>("[data-ld-fc-switch]");
      if (sw) {
        const on = sw.getAttribute("aria-checked") !== "true";
        sw.classList.toggle("on", on);
        sw.setAttribute("aria-checked", String(on));
        markDirty(st);
        return;
      }
      // a button inside a row answers for itself; the rest of the row opens its drawer
      if (t.closest("[data-ld-fc-loose]") && !t.closest(".ld-fc-open")) {
        if (st.flow) void go(st, (st.flow.index + 1) % st.flow.names.length);
        else showHint(st);
        return;
      }
      const row = t.closest<HTMLTableRowElement>("tr[data-ld-fc-row]");
      if (row) openDrawer(st, row);
    };
    const onKey = (e: KeyboardEvent) => {
      touch();
      stopReel(st);
      if (e.key === "Escape" && st.drawer) {
        e.stopPropagation();
        closeDrawer(st);
        return;
      }
      // a board card: Space lifts and drops it, the arrows move it (only while the card itself has the focus)
      const onCard =
        e.target instanceof HTMLElement && e.target.hasAttribute("data-ld-fc-card")
          ? e.target
          : null;
      if (onCard && cardKey(st, onCard, e)) {
        e.preventDefault();
        return;
      }
      // a single-line field: Enter does not break the line (and no key of a field moves a tab)
      const typing =
        e.target instanceof Element ? e.target.closest<HTMLElement>("[data-ld-fc-input]") : null;
      if (typing) {
        if (e.key === "Enter" && !typing.classList.contains("area")) e.preventDefault();
        return;
      }
      const tab =
        e.target instanceof Element ? e.target.closest<HTMLElement>('[role="tab"]') : null;
      if (!tab?.parentElement) return;
      const items = [...tab.parentElement.querySelectorAll<HTMLElement>(':scope > [role="tab"]')];
      const rtl = getComputedStyle(tab.parentElement).direction === "rtl";
      const i = items.indexOf(tab);
      const next =
        e.key === (rtl ? "ArrowLeft" : "ArrowRight")
          ? items[(i + 1) % items.length]
          : e.key === (rtl ? "ArrowRight" : "ArrowLeft")
            ? items[(i - 1 + items.length) % items.length]
            : e.key === "Home"
              ? items[0]
              : e.key === "End"
                ? items[items.length - 1]
                : undefined;
      if (!next) return;
      e.preventDefault();
      choose(st, next);
      next.focus();
    };
    box.addEventListener("click", onClick);
    box.addEventListener("keydown", onKey);
    // typing in a field is a change too (the idle reset restores the text)
    const onInput = (e: Event) => {
      if (e.target instanceof Element && e.target.closest("[data-ld-fc-input]")) markDirty(st);
    };
    box.addEventListener("input", onInput);
    box.addEventListener("pointerdown", touch, { passive: true });
    const onDown = (e: PointerEvent) => {
      const card =
        e.target instanceof Element ? e.target.closest<HTMLElement>("[data-ld-fc-card]") : null;
      if (
        !card ||
        e.button !== 0 ||
        (e.target as Element).closest("button, a, input, [data-ld-fc-input]")
      )
        return;
      startDrag(st, card, e);
    };
    box.addEventListener("pointerdown", onDown);
    box.addEventListener("wheel", touch, { passive: true });
    box.addEventListener("focusin", touch);
    // a reel (R4): a tap stops it for good; the pointer over it, or focus inside it, pauses it
    const stop = () => stopReel(st);
    const enter = () => {
      if (st.reel) st.reel.hover = true;
      syncReel(st);
    };
    const leave = () => {
      if (st.reel) st.reel.hover = false;
      syncReel(st);
    };
    const focusIn = () => {
      if (st.reel) st.reel.inside = true;
      syncReel(st);
    };
    const focusOut = (e: FocusEvent) => {
      if (st.reel)
        st.reel.inside = e.relatedTarget instanceof Node && box.contains(e.relatedTarget);
      syncReel(st);
    };
    if (st.reel) {
      box.addEventListener("pointerdown", stop, { passive: true });
      box.addEventListener("pointerenter", enter, { passive: true });
      box.addEventListener("pointerleave", leave, { passive: true });
      box.addEventListener("focusin", focusIn);
      box.addEventListener("focusout", focusOut);
    }
    st.off = () => {
      st.alive = false;
      window.clearTimeout(st.hintTimer);
      box.removeEventListener("click", onClick);
      box.removeEventListener("keydown", onKey);
      box.removeEventListener("input", onInput);
      box.removeEventListener("pointerdown", touch);
      box.removeEventListener("pointerdown", onDown);
      box.removeEventListener("wheel", touch);
      box.removeEventListener("focusin", touch);
      box.removeEventListener("pointerdown", stop);
      box.removeEventListener("pointerenter", enter);
      box.removeEventListener("pointerleave", leave);
      box.removeEventListener("focusin", focusIn);
      box.removeEventListener("focusout", focusOut);
      reelIo?.unobserve(box);
    };
    frames.add(st);
    if ((st.flow?.autoplay || st.reel) && !timer) timer = window.setInterval(tick, 1000);
  };

  const enhance = (box: HTMLElement) => {
    const screen = box.querySelector<HTMLElement>(":scope > .axl");
    if (!screen || box.dataset.ldFc !== undefined || box.closest(SKIP_HOST)) return;
    const hint = document.createElement("div");
    hint.className = "ld-fc-hint";
    hint.setAttribute("role", "status");
    // a phone is a frame whose phone screen fills it (a console with a phone preview is not one)
    const fr = screen.querySelector<HTMLElement>(".fr-screen");
    const phone = fr !== null && screen.offsetWidth - fr.offsetWidth < 8;
    // a zoomed phone is cut by its card's bottom edge: its note and dots go to the top
    if (box.closest(".lk-crop")) box.classList.add("ld-fc-top");
    const st: FrameState = {
      box,
      screen,
      words,
      phone,
      flow: null,
      shots: null,
      nav: null,
      hint,
      hintTimer: 0,
      drawer: null,
      opener: null,
      lift: null,
      orders: new WeakMap(),
      shot: box.dataset.shot,
      reel: null,
      panels: new WeakMap(),
      dirty: false,
      initial: null,
      lastTouch: -IDLE_MS,
      lastAdvance: performance.now(),
      busy: false,
      alive: true,
      off: () => {},
    };
    // the shot's name, as `LiveShot` writes it on the box (hr-22: `data-shot`)
    const name = box.dataset.shot;
    // only a frame that may be a flow (named in the registry, or a phone of a numbered series) loads
    // the index of the 602 captured screens; a page with none never does
    if (!name || !(Object.hasOwn(LIVE_FRAME_FLOWS, name) || (phone && /-\d+$/.test(name)))) {
      activate(st);
      return;
    }
    loadShots().then(
      (shots) => {
        if (stopped) return;
        st.shots = shots;
        const found = frameScreens(name, (key) => Object.hasOwn(shots, key), phone);
        if (found) {
          st.flow = {
            names: found.screens,
            index: found.index,
            autoplay: found.autoplay && !reduce.matches,
          };
        }
        activate(st);
      },
      () => {
        // the index could not be loaded (offline): the frame answers without its other screens
        if (!stopped) activate(st);
      },
    );
  };

  /** One timer for every frame that plays on its own: only on the stage, never right after a touch. */
  function tick() {
    // reels first: a hidden page or a frame that was just played in changes their state (R4, L23)
    for (const st of frames) syncReel(st);
    const now = performance.now();
    // a demo frame a visitor changed goes back to its first state after 20 s untouched
    for (const st of frames) {
      if (st.dirty && !st.busy && now - st.lastTouch >= IDLE_RESET_MS) void resetFrame(st);
    }
    if (reduce.matches || document.hidden) return;
    for (const st of frames) {
      const flow = st.flow;
      if (!flow?.autoplay || st.busy || st.drawer) continue;
      if (now - st.lastTouch < IDLE_MS || now - st.lastAdvance < AUTO_MS) continue;
      const r = st.box.getBoundingClientRect();
      const vh = window.innerHeight;
      // the page's end counts: a last frame that can never reach the band plays too
      const atEnd = window.scrollY + vh >= document.documentElement.scrollHeight - 2;
      if (!inEnterBand(r.top, r.height, vh, atEnd)) continue;
      st.lastAdvance = now;
      void go(st, (flow.index + 1) % flow.names.length, false);
    }
  }

  /* ------------------------------------------------------------------------------- the page */

  // frames are made interactive shortly before they scroll into view, never all at once
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        io.unobserve(entry.target);
        enhance(entry.target as HTMLElement);
      }
    },
    { rootMargin: "400px 0px 400px 0px" },
  );
  const scan = () => {
    // the runtime lives in the layout through client navigation: forget frames that left the page
    for (const st of frames) {
      if (st.box.isConnected) continue;
      st.off();
      frames.delete(st);
    }
    for (const box of document.querySelectorAll<HTMLElement>(`#main ${FRAME}`)) {
      if (seen.has(box)) continue;
      seen.add(box);
      io.observe(box);
    }
  };
  const mo = new MutationObserver(() => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      scan();
    });
  });
  const boot = window.setTimeout(() => {
    scan();
    mo.observe(document.body, { childList: true, subtree: true });
  }, 120);

  return () => {
    stopped = true;
    window.clearTimeout(boot);
    if (timer) window.clearInterval(timer);
    if (queued) cancelAnimationFrame(queued);
    mo.disconnect();
    io.disconnect();
    reelIo?.disconnect();
    for (const st of frames) st.off();
    frames.clear();
  };
}
