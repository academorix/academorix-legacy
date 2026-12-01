"use client";

import { ArrowLeft, ChevronRight } from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import Image from "next/image";

import type { HomeLanguagesSection } from "@/src/constants/marketing/content";

import { ExampleNote, ExamplePress, useExampleNote, useIdleReset } from "../../kit/example-press";
import { BrowserFrame, PhoneCrop } from "../../kit/frames";
import { useDemoInView, useLoop } from "../../kit/in-view";
import { WipeBars, motion } from "../../kit/motion";
import { SliderLocale } from "../../util/slider-locale";

/** The order of a language's lines (documented on `HomeLanguage`, schema/land/home.ts). */
const L = {
  name: 0,
  crumb: 1,
  page: 2,
  chip: 3,
  to: 4,
  toV: 5,
  nl: 6,
  nT: 7,
  date: 8,
  fee: 9,
  prog: 10,
  progV: 11,
  back: 12,
  send: 13,
  pn: 14,
  label: 15,
  sender: 16,
  body: 17,
  pfee: 18,
} as const;

type Language = HomeLanguagesSection["languages"][number];

/** The three people of the "everyone picks their own" proof: drawn avatars, never photos of a child. */
const PEOPLE = [
  "/brand/avatars/guardian.svg",
  "/brand/avatars/athlete.svg",
  "/brand/avatars/coach.svg",
];

const line = (l: Language, i: number) => l.language[i] ?? "";

/**
 * The console's new-notice screen in one language; the layout follows that language's direction.
 * Back and Send answer a press with the example note (ui.md "Frames"): nothing is sent from here.
 */
function Console({ l, typed, onNote }: { l: Language; typed: number | null; onNote: () => void }) {
  const notice = Array.from(line(l, L.nT));
  return (
    <div className="h3l-cv" dir={l.dir} lang={l.code}>
      <span className="h3l-row">
        <span className="h3l-crumb">
          <span>{line(l, L.crumb)}</span>
          {/* rtl-mirrored: .h3l-dirx in home.css */}
          <ChevronRight aria-hidden="true" className="h3l-dirx" />
          <b>{line(l, L.page)}</b>
        </span>
        <span className="h3l-st">{line(l, L.chip)}</span>
      </span>
      <span className="h3l-fl">
        <small>{line(l, L.to)}</small>
        <b>{line(l, L.toV)}</b>
      </span>
      <span className="h3l-fl">
        <small>{line(l, L.nl)}</small>
        {typed === null ? (
          <b>{line(l, L.nT)}</b>
        ) : (
          // The notice being written: the text typed so far, the caret, and the rest kept (hidden) so
          // the line never reflows while it types.
          <b className="h3l-typed">
            <span>{notice.slice(0, typed).join("")}</span>
            <i aria-hidden="true" className="h3l-caret" />
            <span aria-hidden="true" className="h3l-rest">
              {notice.slice(typed).join("")}
            </span>
          </b>
        )}
      </span>
      <span className="h3l-meta">
        <span>{line(l, L.date)}</span>
        <span>{line(l, L.fee)}</span>
      </span>
      <span className="h3l-prog">
        <small>{line(l, L.prog)}</small>
        <span className="h3l-bar">
          <i />
        </span>
        <b>{line(l, L.progV)}</b>
      </span>
      <span className="h3l-act">
        <ExamplePress className="h3l-back" onNote={onNote}>
          {/* rtl-mirrored: .h3l-dirx in home.css */}
          <ArrowLeft aria-hidden="true" className="h3l-dirx" />
          {line(l, L.back)}
        </ExamplePress>
        <ExamplePress className="h3l-send" onNote={onNote}>
          {line(l, L.send)}
        </ExamplePress>
      </span>
    </div>
  );
}

/**
 * The family's phone: the same notice, the same time and amount, in the family's own language. A
 * group named by the language whose words read as the screen does; its back button answers a press
 * with the example note.
 */
const Phone = memo(function Phone({
  l,
  i,
  onNote,
}: {
  l: Language;
  i: number;
  onNote: () => void;
}) {
  return (
    <div className="h3l-pw" style={{ "--i": i } as CSSProperties}>
      <div aria-label={line(l, L.name)} className="h3l-ph" dir={l.dir} lang={l.code} role="group">
        <PhoneCrop show={0.62} theme="light" width={270}>
          <div className="h3l-ps" dir={l.dir} lang={l.code}>
            <ExamplePress
              className="h3l-pn"
              label={`${line(l, L.back)}: ${line(l, L.pn)}`}
              onNote={onNote}
            >
              {/* rtl-mirrored: .h3l-dirx in home.css */}
              <ArrowLeft aria-hidden="true" className="h3l-dirx" />
              {line(l, L.pn)}
            </ExamplePress>
            <span className="h3l-slot">
              {/* the typing dots a reply comes after (shown only while the demo plays) */}
              <span aria-hidden="true" className="h3l-typing">
                <i style={{ "--k": 0 } as CSSProperties} />
                <i style={{ "--k": 1 } as CSSProperties} />
                <i style={{ "--k": 2 } as CSSProperties} />
              </span>
              <span className="h3l-note">
                <span className="h3l-nl">
                  <i />
                  {line(l, L.label)} · {line(l, L.sender)}
                </span>
                <b className="h3l-nt">{line(l, L.nT)}</b>
                <span className="h3l-nb">{line(l, L.body)}</span>
                <span className="h3l-nf">{line(l, L.pfee)}</span>
              </span>
            </span>
            {/* the next notice in the list, drawn faded (decorative, no words) */}
            <span aria-hidden="true" className="h3l-note2" />
          </div>
        </PhoneCrop>
      </div>
      <span aria-hidden="true" className="h3l-pl" lang={l.code}>
        {line(l, L.name)}
      </span>
    </div>
  );
});

/** The demo's phases, in order: the notice is typed, sent, the phones show typing, the replies land. */
type Chat = "type" | "send" | "dots" | "reply";

/** One step of the chat's clock (the loop helper's `every`); a fast round types one character a step. */
const TICK = 20;
/** The wait between entering the view and the first character (ACA-2383: typing within ~200 ms;
 * 100 ms leaves room for a slow phone). */
const LEAD = 100;

interface Pace {
  /** ms per character */
  char: number;
  /** the whole notice shows before "Send" is pressed */
  hold: number;
  /** "Send" pressed, before the phones show typing */
  send: number;
  /** the typing dots, before the replies land */
  dots: number;
}
/** The first round after the picture comes into view (and a language switch): 20 ms a character
 * at most, the whole notice in 1 s at most, so the replies land within about 2 s. */
const fast = (chars: number): Pace => ({
  char: Math.min(TICK, 1000 / Math.max(1, chars)),
  hold: 100,
  send: 160,
  dots: 420,
});
/** Later rounds: calmer, as the board's. */
const calm = (chars: number): Pace => ({
  char: Math.min(46, Math.max(24, 1700 / Math.max(1, chars))),
  hold: 380,
  send: 520,
  dots: 1150,
});
/** The replies rest this long before the notice is written again. */
const REST = 5600;

/**
 * Plays the notice being written and answered (owner, 16 Nov, H2; ACA-2383), on the landing's one
 * in-view rule and loop (kit/in-view.ts): ~100 ms after the picture comes into view the console types
 * the notice (a caret), "Send" is pressed, each phone shows typing dots above the reply it already
 * holds, and the new reply lands; it rests, then calmly goes round again while the picture is on
 * screen. It pauses on hover, focus and a hidden tab, and starts a new (fast) round when the picture
 * comes back into view. The phones never go blank: the last reply stays while the next one is typed.
 * Reduced motion, no JavaScript and the first paint show the settled end (the whole notice, every
 * reply): `typed === null`, `chat === null`. A language switch writes the notice again.
 */
function useChat(text: string, box: React.RefObject<HTMLElement | null>) {
  const [chat, setChat] = useState<Chat | null>(null);
  const [typed, setTyped] = useState<number | null>(null);
  const demo = useDemoInView(box, {
    onLeave: () => {
      setChat(null);
      setTyped(null);
    },
  });
  const words = useRef(text);
  useEffect(() => {
    words.current = text;
  });
  // the chat's own clock (ms played in this round: real time between steps, a pause not counted),
  // where the current cycle started on it, its pace and the notice it types
  const cycle = useRef({ clock: 0, last: 0, start: 0, fast: true, text });

  useLoop(demo, {
    first: LEAD,
    every: TICK,
    onStep: (n) => {
      const c = cycle.current;
      const now = performance.now();
      // a step comes every TICK ms, later on a busy page; a gap longer than ten steps is a pause
      c.clock = n === 1 ? 0 : c.clock + Math.min(now - c.last, TICK * 10);
      c.last = now;
      const t = c.clock;
      if (n === 1 || c.text !== words.current) {
        c.start = t;
        c.fast = true;
        c.text = words.current;
      }
      const chars = Array.from(c.text).length;
      let pace = c.fast ? fast(chars) : calm(chars);
      let at = t - c.start;
      const total = chars * pace.char + pace.hold + pace.send + pace.dots + REST;
      if (at >= total) {
        c.start = t;
        c.fast = false;
        pace = calm(chars);
        at = 0;
      }
      const typeEnd = chars * pace.char;
      if (at < typeEnd + pace.hold) {
        setChat("type");
        setTyped(Math.min(chars, Math.floor(at / pace.char)));
      } else if (at < typeEnd + pace.hold + pace.send) {
        setChat("send");
        setTyped(null);
      } else if (at < typeEnd + pace.hold + pace.send + pace.dots) {
        setChat("dots");
      } else {
        setChat("reply");
      }
    },
  });

  return { chat: demo.reduced ? null : chat, typed: demo.reduced ? null : typed };
}

/**
 * True at phone width, where the three phones and the four proofs scroll sideways (home.css and
 * phone/home-lower.css, max-width 767px).
 */
const NARROW = "(max-width: 767px)";
function subscribeNarrow(fn: () => void) {
  const mq = window.matchMedia(NARROW);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
}
function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
}

/**
 * The console frame, the flow and the three phones: the part that plays the chat. Its controls answer
 * a press (ui.md "Frames"): Back and Send in the console and each phone's back button show the
 * example note over the foot of the picture. LOCAL STATE ONLY.
 */
function Picture({
  languages,
  active,
  labels,
}: {
  languages: HomeLanguagesSection["languages"];
  active: Language;
  labels: HomeLanguagesSection["labels"];
}) {
  const pic = useRef<HTMLDivElement>(null);
  const { chat, typed } = useChat(line(active, L.nT), pic);
  // On a phone the three phones scroll sideways: the row takes keyboard focus there so it can be
  // scrolled with the arrow keys (ACA-2264); on wider screens it does not scroll and is not a stop.
  const narrow = useNarrow();
  const note = useExampleNote();
  const show = note.show;
  const onNote = useCallback(() => show(), [show]);
  return (
    <div ref={pic} className="h3l-pic relative" data-chat={chat ?? undefined} {...motion("rise")}>
      <div className="h3l-con" {...motion("wipe")}>
        <div aria-label={labels.console} className="h3l-conf" role="group">
          <BrowserFrame bar="none" theme="light">
            <div key={active.code} className="h3l-slide" data-dir={active.dir}>
              <Console l={active} typed={typed} onNote={onNote} />
            </div>
          </BrowserFrame>
        </div>
        <WipeBars />
      </div>
      <span aria-hidden="true" className="h3l-flow">
        <i />
        <i />
        <i />
      </span>
      <div
        aria-label={labels.phones}
        className="h3l-phones"
        role="group"
        tabIndex={narrow ? 0 : undefined}
      >
        {languages.map((l, i) => (
          <Phone key={l.code} i={i} l={l} onNote={onNote} />
        ))}
      </div>
      <ExampleNote text={note.text} />
    </div>
  );
}

/**
 * The picture, the switch and the four proofs of "One academy, every family's language". The switch
 * is three radios: it changes only the console frame, in place (the layout mirrors with a slide, the
 * date and the money re-set, the arrows turn); the three phones always show their own language. The
 * picture's chat loops while on screen (`useChat`); the four proofs are one-time reveals, CSS that
 * plays when the list comes into view (the kit's motion runtime sets `data-in`); with reduced motion
 * everything shows its settled state. A language picked here goes back to the page's own after 20 s
 * untouched, and the picture's controls answer a press (ui.md "Frames"; local state only).
 */
export function LanguagesDemo({
  languages,
  labels,
  proofs,
  demo,
  locale,
}: {
  languages: HomeLanguagesSection["languages"];
  labels: HomeLanguagesSection["labels"];
  proofs: HomeLanguagesSection["proofs"];
  demo: HomeLanguagesSection["demo"];
  locale: string;
}) {
  const first = languages.find((l) => l.code === locale) ?? languages[0];
  const firstCode = first?.code ?? "en";
  const [code, setCode] = useState(firstCode);
  // A language a visitor picked goes back to the page's own after 20 s untouched (ui.md "Frames"),
  // never while the pointer or the focus is on the picture or its switch.
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const [beat, setBeat] = useState(0);
  const reset = useCallback(() => setCode(firstCode), [firstCode]);
  useIdleReset(code !== firstCode, held, beat, reset);
  // on a phone the proofs are a row of cards to swipe (styles/land/phone/home-lower.css): the row
  // takes keyboard focus there, so arrow keys scroll it too (ACA-2364)
  const narrow = useNarrow();
  const active = languages.find((l) => l.code === code) ?? first;
  if (!active) return null;
  return (
    <div
      ref={box}
      className="h3l"
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget)))
          setHeld(false);
      }}
      onFocus={() => setHeld(true)}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHeld(true);
      }}
      onPointerLeave={() => {
        if (!box.current?.contains(document.activeElement)) setHeld(false);
      }}
    >
      <Picture active={active} labels={labels} languages={languages} />
      <SliderLocale>
        <Segment
          aria-label={labels.switch}
          selectedKey={active.code}
          onSelectionChange={(k) => {
            setCode(String(k));
            setBeat((b) => b + 1);
          }}
        >
          {languages.map((l) => (
            <Segment.Item key={l.code} id={l.code}>
              <span
                lang={l.code}
                className={l.code === "ar" ? "font-(family-name:--font-arabic)" : undefined}
              >
                {line(l, L.name)}
              </span>
            </Segment.Item>
          ))}
        </Segment>
      </SliderLocale>
      <ul
        aria-label={labels.proofs}
        className="h3l-proofs"
        tabIndex={narrow ? 0 : undefined}
        {...motion("rise")}
      >
        {proofs.map((p, i) => (
          <li key={p.key} className="h3l-pf" style={{ "--i": i } as CSSProperties}>
            <div aria-hidden="true" className={`h3l-pd h3l-d-${p.key}`}>
              {p.key === "mirror" ? (
                <>
                  <span className="h3l-d1a">
                    {/* rtl-physical: proof picture, the h3l-flip animation turns it with the layout */}
                    <ArrowLeft className="size-4" />
                  </span>
                  <span className="h3l-d1b">
                    <i />
                  </span>
                  <b>60%</b>
                </>
              ) : null}
              {p.key === "pick" ? (
                <>
                  {languages.slice(0, 3).map((l, j) => (
                    <span key={l.code} className="h3l-d2p" style={{ "--j": j } as CSSProperties}>
                      <Image
                        alt=""
                        height={28}
                        src={PEOPLE[j] ?? PEOPLE[0] ?? ""}
                        unoptimized
                        width={28}
                      />
                      <i lang={l.code}>{line(l, L.name)}</i>
                    </span>
                  ))}
                </>
              ) : null}
              {p.key === "digits" ? (
                <>
                  <span className="h3l-d3n">
                    <span className="a">{demo.latin}</span>
                    <span className="b">{demo.eastern}</span>
                  </span>
                  <span className="h3l-d3s">
                    <i />
                  </span>
                  <span className="h3l-d3t">
                    <span className="a">{demo.latinNote}</span>
                    <span className="b">{demo.easternNote}</span>
                  </span>
                </>
              ) : null}
              {p.key === "money" ? (
                <>
                  <span className="h3l-d4c">
                    <span className="cc">
                      {demo.currencies.map((c, j) => (
                        <b key={c} style={{ "--c": j } as CSSProperties}>
                          {c}
                        </b>
                      ))}
                    </span>
                    <span className="am" dir="ltr">
                      {demo.amount}
                    </span>
                  </span>
                  <span className="h3l-d4w">
                    <i />
                    {demo.ownWord}
                  </span>
                </>
              ) : null}
            </div>
            <h3 className="ld-h4">{p.title}</h3>
            <p className="ld-small text-muted">{p.body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
