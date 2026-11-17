"use client";

import { ArrowLeft, ChevronRight } from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import Image from "next/image";

import type { HomeLanguagesSection } from "@/lib/marketing/content";

import { BrowserFrame, PhoneCrop } from "../../kit/frames";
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

/** The console's new-notice screen in one language; the layout follows that language's direction. */
function Console({ l, typed }: { l: Language; typed: number | null }) {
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
        <span className="h3l-back">
          {/* rtl-mirrored: .h3l-dirx in home.css */}
          <ArrowLeft aria-hidden="true" className="h3l-dirx" />
          {line(l, L.back)}
        </span>
        <span className="h3l-send">{line(l, L.send)}</span>
      </span>
    </div>
  );
}

/** The family's phone: the same notice, the same time and amount, in the family's own language. */
const Phone = memo(function Phone({ l, i }: { l: Language; i: number }) {
  const sentence = `${line(l, L.name)}: ${line(l, L.nT)}. ${line(l, L.body)} ${line(l, L.pfee)}`;
  return (
    <div className="h3l-pw" style={{ "--i": i } as CSSProperties}>
      <div aria-label={sentence} className="h3l-ph" dir={l.dir} lang={l.code} role="img">
        <PhoneCrop show={0.62} theme="light" width={270}>
          <div aria-hidden="true" className="h3l-ps" dir={l.dir} lang={l.code}>
            <span className="h3l-pn">
              {/* rtl-mirrored: .h3l-dirx in home.css */}
              <ArrowLeft aria-hidden="true" className="h3l-dirx" />
              {line(l, L.pn)}
            </span>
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
            <span className="h3l-note2" />
          </div>
        </PhoneCrop>
      </div>
      <span className="h3l-pl" lang={l.code}>
        {line(l, L.name)}
      </span>
    </div>
  );
});

/** The demo's phases, in order: the notice is typed, sent, the phones show typing, the replies land. */
type Chat = "type" | "send" | "dots" | "reply";

/**
 * Plays the notice being written and answered (owner, 16 Nov, H2): while the picture is in view and
 * the tab is visible, the console types the notice (a caret), "Send" is pressed, each phone shows a
 * typing dot and then its reply in the family's own language; it rests, then calmly goes round again.
 * Reduced motion, no JavaScript and the first paint show the settled end (the whole notice, every
 * reply): `typed === null`, `chat === "reply"`. Typing a language switch writes it again.
 */
function useChat(text: string, box: React.RefObject<HTMLElement | null>) {
  const [chat, setChat] = useState<Chat>("reply");
  const [typed, setTyped] = useState<number | null>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const el = box.current;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!el || mq.matches || !("IntersectionObserver" in window)) return;
    let seen = false;
    const sync = () => setLive(seen && !document.hidden && !mq.matches);
    const io = new IntersectionObserver(
      ([e]) => {
        seen = e?.isIntersecting ?? false;
        sync();
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    document.addEventListener("visibilitychange", sync);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [box]);

  useEffect(() => {
    // Not live: the settled end is already showing (the initial state, or the cleanup below).
    if (!live) return;
    const chars = Array.from(text).length;
    const step = Math.min(46, Math.max(24, 1700 / Math.max(1, chars)));
    const timers: number[] = [];
    let interval = 0;
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    const round = () => {
      setChat("type");
      setTyped(0);
      let n = 0;
      interval = window.setInterval(() => {
        n += 1;
        setTyped(n);
        if (n < chars) return;
        window.clearInterval(interval);
        at(380, () => {
          setChat("send");
          setTyped(null);
        });
        at(380 + 520, () => setChat("dots"));
        at(380 + 520 + 1150, () => setChat("reply"));
        at(380 + 520 + 1150 + 5600, round);
      }, step);
    };
    at(700, round);
    return () => {
      window.clearInterval(interval);
      for (const t of timers) window.clearTimeout(t);
      setChat("reply");
      setTyped(null);
    };
  }, [live, text]);

  return { chat: live ? chat : undefined, typed };
}

/**
 * The picture, the switch and the four proofs of "One academy, every family's language". The switch
 * is three radios: it changes only the console frame, in place (the layout mirrors with a slide, the
 * date and the money re-set, the arrows turn); the three phones always show their own language. The
 * demos are CSS that plays once when the list comes into view (the kit's motion runtime sets
 * `data-in`); with reduced motion everything shows its settled state.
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
  const [code, setCode] = useState(first?.code ?? "en");
  const active = languages.find((l) => l.code === code) ?? first;
  const pic = useRef<HTMLDivElement>(null);
  const { chat, typed } = useChat(active ? line(active, L.nT) : "", pic);
  if (!active) return null;
  return (
    <div className="h3l">
      <div ref={pic} className="h3l-pic" data-chat={chat} {...motion("rise")}>
        <div className="h3l-con" {...motion("wipe")}>
          <div aria-label={labels.console} className="h3l-conf" role="img">
            <BrowserFrame bar="none" theme="light">
              <div key={active.code} className="h3l-slide" data-dir={active.dir}>
                <Console l={active} typed={typed} />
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
        <div aria-label={labels.phones} className="h3l-phones" role="group">
          {languages.map((l, i) => (
            <Phone key={l.code} i={i} l={l} />
          ))}
        </div>
      </div>
      <SliderLocale>
        <Segment
          aria-label={labels.switch}
          selectedKey={active.code}
          onSelectionChange={(k) => setCode(String(k))}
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
      <ul aria-label={labels.proofs} className="h3l-proofs" {...motion("rise")}>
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
