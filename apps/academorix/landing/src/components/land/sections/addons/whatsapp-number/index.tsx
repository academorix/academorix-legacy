/**
 * Own WhatsApp number (`/pricing/add-ons/whatsapp-number`; boards LandAddOnOwnWhatsAppP1 / P2 and the
 * phone parts). Its own parts:
 *
 *   WaHero       Night stage; a tall WhatsApp chat in a phone, cut by the foot of the stage, with the
 *                headline and the price capsule beside it (under it on a phone). Typing dots, then the
 *                session-move bubble, the family's reply, the invoice reminder, the receipt (about 5 s,
 *                then a rest with every message shown). Loops while on screen (`LoopStage`: pauses on
 *                hover, focus, a hidden tab; restarts on return; settled under reduced motion). One
 *                slow endless loop on its own: a ring on the business tick.
 *   WaTemplates  Paper stage, "From draft to approved": five example templates start as a fanned pile in
 *                Draft and slide across three lanes (down the page on a phone), scrubbed by scroll
 *                (animation-timeline: view()); the state chip on each card and the lane counters change
 *                as it moves. Where scroll timelines do not exist the cards rest in their last lane.
 *
 * Both pictures answer a press (ui.md "Frames"; `kit/example-picture`, each a labelled group, local
 * state only, back as drawn after 20 s untouched): in the chat the back, call and more icons show the
 * example note (`./chat-client`, named in English, Arabic or Russian); on the board every template
 * card opens its detail (its kind, its languages and the state it ends in) in a drawer over the
 * board. The messages are content, not controls.
 *
 * "What you need", price by plan, questions, related and the closing band are the shared ones
 * (`../shared`). CSS: `src/styles/land/addons-whatsapp-number.css`, every class `.ao-wa-`. Live add-on (day one): the
 * action is the shell's "Book a demo".
 */
import {
  ArrowRight,
  Ban,
  Check,
  ChevronLeft,
  Clock,
  Ellipsis,
  Handset,
  Pencil,
  Person,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AoTemplateCard,
  AoWaHeroSection,
  AoWaTemplatesSection,
} from "@/src/constants/marketing/content";

import { Bars, Head } from "#components/land/kit/base";
import { ExampleRow } from "#components/land/kit/example-controls";
import { ExamplePicture } from "#components/land/kit/example-picture";
import { LoopStage } from "#components/land/kit/loop-stage";
import type { SectionProps } from "#components/land/sections/types";
import { AoCrest } from "../brand/crest";
import { AddOnHeroShell } from "../shared/hero";
import { ChatIcon } from "./chat-client";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

/** When each message arrives (seconds after the hero is seen): the board's timings. */
const AT = [0.5, 1.9, 2.6, 4];
const DOTS = [0.14, 0.28];

function Typing() {
  return (
    <span aria-hidden="true" className="ao-wa-typing">
      <i style={{ "--d": "0s" } as Vars} />
      {DOTS.map((d) => (
        <i key={d} style={{ "--d": `${d}s` } as Vars} />
      ))}
    </span>
  );
}

export function WaHero({ section: s, site }: SectionProps<AoWaHeroSection>) {
  const p = s.phone;
  return (
    <AddOnHeroShell
      bg={
        <>
          <span className="ao-wa-slab" />
          <Bars className="ao-wa-bars" size="sm" />
        </>
      }
      className="ao-wa-hero ao-night dark"
      section={s}
      site={site}
    >
      <ExamplePicture className="ao-wa-phone light" label={s.alt}>
        <LoopStage className="ao-wa-screen" every={8500}>
          <div className="ao-wa-top">
            <div aria-hidden="true" className="ao-wa-status">
              <span>{p.clock}</span>
              <span className="ao-wa-sig">
                <i style={{ blockSize: 6 }} />
                <i style={{ blockSize: 9 }} />
                <i style={{ blockSize: 12 }} />
                <i style={{ blockSize: 15 }} />
              </span>
            </div>
            <div
              className="ao-wa-prof"
              data-motion="live"
              style={{ "--live-dur": "3600ms" } as Vars}
            >
              <ChatIcon kind="back">
                <ChevronLeft aria-hidden="true" className="ao-wa-ic rtl:-scale-x-100" />
              </ChatIcon>
              <span className="ao-wa-av">
                <AoCrest size={22} />
              </span>
              <span className="ao-wa-pn">
                <b>
                  {p.name}
                  <span className="ao-wa-bt">
                    <Check aria-hidden="true" />
                  </span>
                </b>
                <small>{p.account}</small>
              </span>
              <ChatIcon className="ao-wa-call" kind="call">
                <Handset aria-hidden="true" className="ao-wa-ic" />
              </ChatIcon>
              <ChatIcon kind="more">
                <Ellipsis aria-hidden="true" className="ao-wa-ic" />
              </ChatIcon>
            </div>
          </div>
          <div className="ao-wa-chat">
            <span className="ao-wa-day">{s.days.before}</span>
            <div className="ao-wa-it">
              <div className="ao-wa-m">
                <p>
                  {s.earlier.text}
                  <span className="ao-wa-t">{s.earlier.time}</span>
                </p>
              </div>
            </div>
            <span className="ao-wa-day ao-wa-day-2">{s.days.today}</span>
            {s.messages.map((m, i) => (
              <div
                className={cn("ao-wa-slot", m.from === "out" && "b")}
                key={m.time}
                style={{ "--t": `${AT[i] ?? AT[AT.length - 1]}s` } as Vars}
              >
                <div className="ao-wa-it">
                  {m.from === "in" ? <Typing /> : null}
                  <div className={cn("ao-wa-m", m.from === "out" && "out")}>
                    <p>
                      {m.text}
                      <span className="ao-wa-t">{m.time}</span>
                    </p>
                    {m.receipt ? (
                      <div className="ao-wa-rc">
                        <span>
                          <b>{m.receipt.title}</b>
                          <small>{m.receipt.text}</small>
                        </span>
                        <span className="num" dir="ltr">
                          {m.receipt.amount}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </LoopStage>
      </ExamplePicture>
    </AddOnHeroShell>
  );
}

/* ─── the templates ─────────────────────────────────────────────────────────────────────── */

/** One card's place in the pile, in its lane, and its scroll range (percentages of the entry range). */
function place(cards: AoTemplateCard[], i: number) {
  const c = cards[i]!;
  const slot = cards.filter((x, j) => x.ends === c.ends && j < i).length;
  const lanes = [0, 0, 0];
  for (const x of cards) lanes[x.ends]! += 1;
  const slotY = slot * 108;
  const pile = i * 14;
  // the lanes' heights when stacked (a phone): head 64 + 4, the cards, 16 of foot
  const laneH = lanes.map((n) => 64 + 4 + n * 96 + Math.max(0, n - 1) * 12 + 16);
  const laneTop = [0, laneH[0]! + 28, laneH[0]! + laneH[1]! + 56];
  const cardTop = (lane: number, k: number) => laneTop[lane]! + 68 + k * 108;
  const startTop = cardTop(0, 0) + pile;
  const finalTop = cardTop(c.ends, slot);
  const midTop = cardTop(1, 0);
  const [r0, r1] = c.ends === 2 ? [i * 8, i * 8 + 40] : c.ends === 1 ? [40, 72] : [50, 80];
  return {
    e: c.ends,
    z: 10 - i,
    dy0: pile - slotY,
    dy1: -slotY,
    vy0: startTop - finalTop,
    vy1: midTop - finalTop,
    r0,
    r1,
  };
}

export function WaTemplates({ section: s }: SectionProps<AoWaTemplatesSection>) {
  const id = `${s._key}-h`;
  const lanes = [0, 1, 2].map((l) => s.cards.filter((c) => c.ends === l));
  const total = s.cards.length;
  const laneNames = [s.lanes[0]!, s.lanes[1]!, s.lanes[2]!];
  const rules = [Check, Ban, Person];
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec ao-wa-sec" id={s.anchor ?? "how"}>
      <div className="ld-wrap">
        <div className="ao-wa-lh">
          <Head eyebrow={s.label} id={id} mark={s.titleMark} title={s.title} />
          <p className="ld-lead text-muted">{s.lead}</p>
        </div>
        <ExamplePicture
          className="ao-wa-board"
          label={s.alt}
          style={
            {
              "--d0": total,
              "--d1": lanes[0]!.length,
              "--r1": lanes[1]!.length,
              "--a1": lanes[2]!.length,
            } as Vars
          }
        >
          {laneNames.map((ln, l) => (
            <div className={cn("ao-wa-lane", `l${l + 1}`)} key={ln.name}>
              <div className="ao-wa-lh2">
                <span className="t">
                  <b>{ln.name}</b>
                  <small>{ln.text}</small>
                </span>
                {/* the lane's counter steps with the scroll: a picture of the count, not the count */}
                <span aria-hidden="true" className={cn("ao-wa-n", ["d", "r", "a"][l])} />
              </div>
              <div className="ao-wa-lb">
                {s.cards.map((c, i) => {
                  if (c.ends !== l) return null;
                  const p = place(s.cards, i);
                  // the state the card ends in: the chip it rests with, and the one its detail shows
                  const last =
                    c.ends === 2 ? (
                      <span className="ld-st ok ao-wa-c-a">
                        <Check aria-hidden="true" />
                        {s.states.approved}
                      </span>
                    ) : c.ends === 1 ? (
                      <span className="ld-st warn ao-wa-c-rr">
                        <Clock aria-hidden="true" />
                        {s.states.review}
                      </span>
                    ) : (
                      <span className="ld-st ao-wa-c-f">
                        <Pencil aria-hidden="true" />
                        {s.states.draft}
                      </span>
                    );
                  return (
                    <ExampleRow
                      className={cn("ao-wa-card", c.ends < 2 && "one")}
                      detail={
                        <span className="flex flex-col items-start gap-2">
                          <span className="text-muted">
                            {c.kind} · {c.languages}
                          </span>
                          {last}
                        </span>
                      }
                      key={c.name}
                      style={
                        {
                          "--z": p.z,
                          "--e": p.e,
                          "--r0": `${p.r0}%`,
                          "--r1": `${p.r1}%`,
                          "--hy0": `${p.dy0}px`,
                          "--hy1": `${p.dy1}px`,
                          "--vy0": `${p.vy0}px`,
                          "--vy1": `${p.vy1}px`,
                        } as Vars
                      }
                      title={c.name}
                    >
                      <b>{c.name}</b>
                      <span className="k">{c.kind}</span>
                      <span className="l">{c.languages}</span>
                      {/* the chips it passes on the way show only while the scroll moves it */}
                      {c.ends >= 1 ? (
                        <span aria-hidden="true" className="ld-st ao-wa-c-d">
                          <Pencil />
                          {s.states.draft}
                        </span>
                      ) : null}
                      {c.ends === 2 ? (
                        <span aria-hidden="true" className="ld-st warn ao-wa-c-r">
                          <Clock />
                          {s.states.review}
                        </span>
                      ) : null}
                      {last}
                    </ExampleRow>
                  );
                })}
                {Array.from({ length: Math.max(0, 3 - lanes[l]!.length) }, (_, k) => (
                  <span aria-hidden="true" className="ao-wa-ghost" key={k} />
                ))}
              </div>
            </div>
          ))}
          <span aria-hidden="true" className="ao-wa-go g1">
            <ArrowRight className="ao-wa-gi rtl:-scale-x-100" />
          </span>
          <span aria-hidden="true" className="ao-wa-go g2">
            <ArrowRight className="ao-wa-gi rtl:-scale-x-100" />
          </span>
        </ExamplePicture>
        <p className="ao-wa-fine">{s.caption}</p>
        <div className="ao-wa-rules">
          {s.rules.map((r, i) => {
            const I = rules[i % rules.length]!;
            return (
              <div className="ao-wa-rule" key={r.title}>
                <span aria-hidden="true" className="ld-picto">
                  <I />
                </span>
                <b>{r.title}</b>
                <span className="d">{r.text}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
