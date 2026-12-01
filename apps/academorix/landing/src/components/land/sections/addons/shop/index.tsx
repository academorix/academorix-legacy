/**
 * Shop (`/pricing/add-ons/shop`, boards LandAddOnShopP1 / P2 and the three phone parts). Live on day one.
 * Its own parts:
 *
 *   ShopHero    paper stage. The headline, then a shelf in an invented academy's own green and gold
 *               (the training top, the kit bag, the water bottle), the price capsule tucked under it
 *               and "Paid in the app." beside the capsule. The signature motion loops while the hero
 *               is on screen (`LoopStage`, scoped to the hero so "Paid in the app." plays with it;
 *               pauses on hover, focus, a hidden tab; restarts on return) and rests between plays: the size picker slides from 6-7 to 10-11, each item lifts
 *               and flies into the basket (1.7 s, 2.5 s, 3.3 s), its button changes to In basket, the
 *               basket bumps and its badge counts 1, 2, 3, and last "Paid in the app." rises in.
 *               Only transform, opacity and clip-path move.
 *   ShopOrders  the lime stage: an order travels Paid, Packed, Collected beside the coach's kit
 *               hand-out list. Does not move.
 *   ShopSizes   sizes with their stock, and what each collection desk has. Does not move.
 *
 * The pictures answer a press (ui.md "Frames"; `kit/example-picture`, each a labelled group, local
 * state only, back as drawn after 20 s untouched): in the hero the size picker is a radio group
 * (./shop-client) and the basket buttons show the example note; the hand-out list's rows, the sizes
 * and the desks open their detail in a drawer over their card, and the hand-out button shows the note.
 * The order's track has no control and stays a picture.
 *
 * Shared parts are in `../shared`. CSS: `src/styles/land/addons-showcase-studio.css`, every class
 * `.ao-sh-`. The start states exist only under `:root[data-motion-ready]` and `:not([data-in])`, so
 * reduced motion, no JavaScript and the first paint show the settled end state. The drawings of the
 * three items are files in `public/shots/addons/` (the invented academy's own colours).
 */
import { Check, ShoppingCart, TriangleExclamation } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AoShopHeroSection,
  AoShopOrdersSection,
  AoShopSizesSection,
} from "@/src/constants/marketing/content";

import { Icon } from "#components/land/brand/icon";
import { Head, Status } from "#components/land/kit/base";
import { ExamplePicture, PictureOpen, PicturePress } from "#components/land/kit/example-picture";
import { LoopStage } from "#components/land/kit/loop-stage";
import type { SectionProps } from "#components/land/sections/types";
import { AddOnHeroShell } from "../shared/hero";
import { AoMarked } from "../shared/marked";
import { SizePick } from "./shop-client";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** Where each item's circle lands in the basket: a share of the stage's width and a fixed offset. */
const FLY = [
  { fx: "0.8333", fo: "-12.7px" },
  { fx: "0.5", fo: "-22px" },
  { fx: "0.1667", fo: "-31.3px" },
];

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

export function ShopHero({ section: s, site }: SectionProps<AoShopHeroSection>) {
  const n = s.products.length;
  return (
    <AddOnHeroShell className="ao-sh-hero" section={s} site={site}>
      <LoopStage className="ao-sh-acad" every={7500} scope=".ao-sh-hero">
        <ExamplePicture label={s.alt}>
          <div className="ao-sh-bar">
            <span aria-hidden="true" className="ao-sh-crest" />
            <b>{s.academy.name}</b>
            <span className="t">{s.academy.area}</span>
            <span aria-hidden="true" className="ao-sh-bsk">
              <ShoppingCart aria-hidden="true" />
              <span className="ao-sh-badge">
                {s.products.map((_, i) => (
                  <b className={`b${i + 1}`} key={i}>
                    {i + 1}
                  </b>
                ))}
              </span>
            </span>
          </div>
          <div className="ao-sh-shelf">
            {s.products.map((p, i) => (
              <div className="ao-sh-prod" key={p.name} style={{ "--c": i + 1 } as Vars}>
                <div aria-hidden="true" className="ao-sh-art">
                  <span className={cn("pic", `ao-sh-${p.art}`)} />
                  <span
                    className={cn("ao-sh-fly", `f${i + 1}`)}
                    style={
                      {
                        "--fx": FLY[i % FLY.length]?.fx,
                        "--fo": FLY[i % FLY.length]?.fo,
                      } as Vars
                    }
                  >
                    <span className={cn("pic", `ao-sh-${p.art}`)} />
                  </span>
                </div>
                <div className="ao-sh-info">
                  <b>{p.name}</b>
                  <span className="ao-sh-price">{p.price}</span>
                  <span className="ao-sh-mem">{p.member}</span>
                </div>
                <div className="ao-sh-ctl">
                  {p.sizes ? (
                    <SizePick from={s.pick.from} label={p.name} sizes={p.sizes} to={s.pick.to} />
                  ) : (
                    <span className="ao-sh-one">{p.oneSize}</span>
                  )}
                  <PicturePress
                    className={cn("ao-sh-add", `a${i + 1}`)}
                    label={`${p.name}: ${s.add.done}`}
                  >
                    <span aria-hidden="true" className="l1">
                      {s.add.idle}
                    </span>
                    <span aria-hidden="true" className="l2">
                      <Check />
                      {s.add.done}
                    </span>
                  </PicturePress>
                </div>
              </div>
            ))}
            <span aria-hidden="true" className="ao-sh-plank" style={{ "--n": n } as Vars} />
          </div>
        </ExamplePicture>
      </LoopStage>
      <div className="ao-sh-paid">
        <h2>
          <AoMarked mark={s.paid.mark} title={s.paid.title} />
        </h2>
        <p>{s.paid.text}</p>
      </div>
    </AddOnHeroShell>
  );
}

/* ─── orders ────────────────────────────────────────────────────────────────────────────── */

export function ShopOrders({ section: s }: SectionProps<AoShopOrdersSection>) {
  const id = `${s._key}-h`;
  const h = s.handout;
  const last = s.steps.length - 1;
  return (
    <section aria-labelledby={id} className="ao-sh-volt" id={s.anchor ?? "orders"}>
      <div className="ld-wrap ao-sh-vgrid">
        <div>
          <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
          <div aria-label={s.trackAlt} className="ao-sh-track" role="img">
            <div aria-hidden="true" className="contents">
              {s.steps.map((st, i) => (
                <div className="ao-sh-st" key={st.step}>
                  <span className={cn("ao-sh-nd", i === last && "end")}>
                    <Icon name={st.icon} />
                  </span>
                  {i === last ? <span className="ao-sh-slip">{s.order}</span> : null}
                  <div className="ao-sh-sc">
                    <b>{st.step}</b>
                    <span className="tm">{st.time}</span>
                    <p>{st.text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <ExamplePicture className="ao-sh-ho" label={s.handoutAlt}>
          <div className="ao-sh-ho-h">
            <b>{h.title}</b>
            <Status kind="ok">{h.chip}</Status>
          </div>
          <span className="ao-sh-ho-s">{h.meta}</span>
          <ul>
            {h.items.map((it) => (
              <li className={cn("relative", it.done && "dn")} key={it.who}>
                <span aria-hidden="true" className="ao-sh-bx">
                  {it.done ? <Check /> : null}
                </span>
                <b>{it.who}</b>
                <span>{it.what}</span>
                {/* the whole row is the press: a button over it, named by the row */}
                <PictureOpen
                  className="absolute inset-0 rounded-[inherit]"
                  detail={<span>{it.what}</span>}
                  title={it.who}
                >
                  {null}
                </PictureOpen>
              </li>
            ))}
          </ul>
          <div className="ao-sh-ho-f">
            <span>{h.note}</span>
            <PicturePress className="ao-sh-fake self-start">{h.button}</PicturePress>
          </div>
        </ExamplePicture>
      </div>
    </section>
  );
}

/* ─── sizes and stock ───────────────────────────────────────────────────────────────────── */

export function ShopSizes({ section: s }: SectionProps<AoShopSizesSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ld-sec ao-sh-two" id={s.anchor ?? "sizes"}>
      <div className="ld-wrap">
        <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
        <div className="ao-sh-2g">
          <ExamplePicture className="ao-sh-card" label={s.sizesAlt}>
            <div className="ao-sh-prow">
              <span aria-hidden="true" className="th">
                <span className="pic ao-sh-top" />
              </span>
              <b>{s.product.name}</b>
              <span className="pr">{s.product.price}</span>
            </div>
            <h3>{s.sizesTitle}</h3>
            <div className="ao-sh-sizes">
              {s.sizes.map((z) => {
                const chip = (
                  <span
                    className={cn("ld-st", z.tone === "ok" && "ok", z.tone === "warn" && "warn")}
                  >
                    {z.tone === "ok" ? <Check aria-hidden="true" /> : null}
                    {z.tone === "warn" ? <TriangleExclamation aria-hidden="true" /> : null}
                    {z.word}
                  </span>
                );
                return (
                  <div className={cn("relative", z.tone === "out" && "out")} key={z.size}>
                    <span className="sz">{z.size}</span>
                    <span className="ag">{z.age}</span>
                    {chip}
                    <PictureOpen
                      className="absolute inset-0 rounded-[inherit]"
                      detail={
                        <span className="flex flex-col items-start gap-2">
                          <span className="text-muted">{z.age}</span>
                          {chip}
                        </span>
                      }
                      title={`${s.product.name} · ${z.size}`}
                    >
                      {null}
                    </PictureOpen>
                  </div>
                );
              })}
            </div>
            {s.notes.map((t) => (
              <p className="ao-sh-note" key={t}>
                {t}
              </p>
            ))}
          </ExamplePicture>
          <ExamplePicture className="ao-sh-card alt" label={s.desksAlt}>
            <h3>{s.desks.title}</h3>
            <div className="ao-sh-desks">
              {s.desks.items.map((d) => {
                const chip = (
                  <span
                    className={cn("ld-st", d.tone === "ok" && "ok", d.tone === "warn" && "warn")}
                  >
                    {d.tone === "ok" ? <Check aria-hidden="true" /> : null}
                    {d.tone === "warn" ? <TriangleExclamation aria-hidden="true" /> : null}
                    {d.chip}
                  </span>
                );
                return (
                  <div className="ao-sh-desk relative" key={d.name}>
                    <b>{d.name}</b>
                    <span className="h">{d.hours}</span>
                    {chip}
                    <PictureOpen
                      className="absolute inset-0 rounded-[inherit]"
                      detail={
                        <span className="flex flex-col items-start gap-2">
                          <span className="text-muted">{d.hours}</span>
                          {chip}
                        </span>
                      }
                      title={d.name}
                    >
                      {null}
                    </PictureOpen>
                  </div>
                );
              })}
            </div>
            <div className="ao-sh-flag">
              <TriangleExclamation aria-hidden="true" />
              <span>{s.desks.flag}</span>
            </div>
          </ExamplePicture>
        </div>
      </div>
    </section>
  );
}
