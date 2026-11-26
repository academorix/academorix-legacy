/**
 * White label (`/pricing/add-ons/white-label`; boards LandAddOnWhiteLabelP1 / P2 and the phone
 * parts). Its own parts:
 *
 *   WhiteHero     a full-bleed stage that re-skins itself with a wipe along the brand lean. It opens
 *                 on our lime and ink for about a second, wipes once to Elite Sports Academy (navy
 *                 and teal, Space Grotesk, square corners; the signature moment), then one slow loop
 *                 cycles Elite, Coral Bay Swim School and Northfield Athletics, a new wipe every
 *                 5 s. The headline, sentence and price capsule are the shell's own (one set of real
 *                 text); their colours and fonts follow the academy on stage. Crest, name, sign-in
 *                 band and the academy tabs re-skin together.
 *   WhiteWall     night stage, "One switch, every surface": five surfaces (invoice, sign-in page,
 *                 email, website widget, certificate) start in Academorix's own presentation with a
 *                 Powered by Academorix line and re-skin to the academy look one after another,
 *                 1 s apart; the line fades out of each. Loops while on screen (`LoopStage`:
 *                 pauses on hover, focus, a hidden tab; restarts on return; settled under reduced
 *                 motion).
 *   WhiteChanges  what changes, and what never changes.
 *
 * "What you need", price by plan, questions, related and the closing band are the shared ones.
 * CSS: `styles/land/addons-white-label.css`, every class `.ao-wl-`. The three academies' colours and
 * fonts are the invented academies' own (content), set as skin classes in that file.
 */
import { Lock, ShieldCheck } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AoWallSurfaces,
  AoWhiteChangesSection,
  AoWhiteHeroSection,
  AoWhiteWallSection,
} from "@/lib/marketing/content";

import { Wordmark } from "../../../brand/wordmark";
import { Head, Marked } from "../../../kit/base";
import { LoopStage } from "../../../kit/loop-stage";
import type { SectionProps } from "../../types";
import { AoCrest } from "../brand/crest";
import { AddOnHeroShell } from "../shared/hero";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** The skin class of each layer: v ours, then the three academies (e Elite, c Coral, n Northfield). */
const SKIN_CLASS = ["e", "c", "n"] as const;

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

/** The stage's own colour and the three slanted bars of the brand, in one skin. */
function Ground({ skin, wipe }: { skin: string; wipe?: string }) {
  return (
    <span
      className={cn("ao-wl-L", `ao-wl-k-${skin}`, wipe && `ao-wl-${wipe}`)}
      style={{ "--k-i": skin } as Vars}
    >
      <span aria-hidden="true" className="ao-wl-deco">
        <i />
        <i />
        <i />
      </span>
    </span>
  );
}

/** The sign-in band across the stage, in one skin: the crest, the name, the sign-in form. */
function Band({
  skin,
  name,
  s,
  wipe,
}: {
  skin: string;
  name: string;
  s: AoWhiteHeroSection;
  wipe?: string;
}) {
  return (
    <span className={cn("ao-wl-L ao-wl-bl", `ao-wl-k-${skin}`, wipe && `ao-wl-${wipe}`)}>
      {skin === "v" ? (
        <span className="ao-wl-ours" />
      ) : (
        <AoCrest className="ao-wl-bigc" size={124} />
      )}
      <span className="ao-wl-pname">{name}</span>
      <span className="ao-wl-bf">
        <span className="ao-wl-pline">{s.signIn.line}</span>
        <span className="ao-wl-brow">
          <span className="ao-wl-pfld">{s.signIn.field}</span>
          <span className="ao-wl-pbtn">{s.signIn.button}</span>
        </span>
      </span>
    </span>
  );
}

export function WhiteHero({ section: s, site }: SectionProps<AoWhiteHeroSection>) {
  const names = [s.ours, ...s.academies.map((a) => a.name)];
  // the layers, bottom to top: ours, Elite (wipes in once), then the loop: Coral, Northfield, Elite again
  const layers: { skin: string; wipe?: string; name: string }[] = [
    { skin: "v", name: names[0]! },
    { skin: "e", wipe: "l-e", name: names[1]! },
    { skin: "c", wipe: "l-c", name: names[2]! },
    { skin: "n", wipe: "l-n", name: names[3]! },
    { skin: "e", wipe: "l-e2", name: names[1]! },
  ];
  return (
    <AddOnHeroShell
      bg={
        <>
          {layers.map((l) => (
            <Ground key={`${l.skin}${l.wipe ?? ""}`} skin={l.skin} wipe={l.wipe} />
          ))}
        </>
      }
      className="ao-wl-hero ao-wl-k-e ao-panel"
      section={s}
      site={site}
    >
      <span
        aria-hidden="true"
        className="ao-wl-sense"
        data-motion="live"
        style={{ "--live-dur": "15000ms" } as Vars}
      />
      <div aria-label={s.alt} className="ao-wl-band" role="img">
        <span aria-hidden="true" className="ao-wl-bandin">
          {layers.map((l) => (
            <Band
              key={`${l.skin}${l.wipe ?? ""}`}
              name={l.name}
              s={s}
              skin={l.skin}
              wipe={l.wipe}
            />
          ))}
        </span>
      </div>
      <div aria-label={s.tabsAlt} className="ao-wl-tabs" role="img">
        <div aria-hidden="true" className="contents">
          {s.academies.map((a, i) => (
            <span
              className={cn("ao-wl-tab", `ao-wl-k-${SKIN_CLASS[i]}`)}
              key={a.name}
              style={{ "--i": i } as Vars}
            >
              <AoCrest className="ao-wl-tc" size={34} />
              <span className="ao-wl-tt">
                <b>{a.name}</b>
                <small>{a.look}</small>
              </span>
              <span className="ao-wl-dots">
                {a.swatches.map((c) => (
                  <i key={c} style={{ background: c }} />
                ))}
              </span>
            </span>
          ))}
        </div>
      </div>
    </AddOnHeroShell>
  );
}

/* ─── the wall ──────────────────────────────────────────────────────────────────────────── */

/** One surface, drawn in a given skin: `own` is Academorix's presentation, else the academy's. */
type Draw = (skin: string, line: string | null) => React.ReactNode;

function Surface({
  alt,
  n,
  caption,
  w,
  h,
  wd,
  delay,
  poweredBy,
  renderSkin,
  className,
}: {
  alt: string;
  n: number;
  caption: string;
  w: number;
  h: number;
  /** The wipe's width. */
  wd: number;
  /** When it re-skins, in seconds from the section arriving. */
  delay: number;
  poweredBy: string;
  renderSkin: Draw;
  className?: string;
}) {
  return (
    <figure className={cn("ao-wl-fig", className)}>
      <div
        aria-label={alt}
        className="ao-wl-surf"
        role="img"
        style={
          {
            "--w": `${w}px`,
            "--h": `${h}px`,
            "--wd": `${wd}px`,
            "--d": `${delay}s`,
            "--d2": `${delay + 0.9}s`,
          } as Vars
        }
      >
        <div aria-hidden="true" className="contents">
          <span className="ao-wl-sa">{renderSkin("eo", poweredBy)}</span>
          <span className="ao-wl-sb">{renderSkin("e", poweredBy)}</span>
        </div>
      </div>
      <figcaption>
        <b aria-hidden="true">{n}</b>
        {caption}
      </figcaption>
    </figure>
  );
}

function Wall({ w, poweredBy }: { w: AoWallSurfaces; poweredBy: string }) {
  const inv = w.invoice;
  const si = w.signin;
  const em = w.email;
  const wi = w.widget;
  const ce = w.cert;
  const brand = (skin: string, size: number) => (
    <AoCrest className={`ao-wl-sc ao-wl-k-${skin}`} size={size} />
  );
  const pw = (show: boolean) => (show ? <span className="ao-wl-pw">{poweredBy}</span> : null);
  return (
    <LoopStage className="ao-wl-wall" every={9500}>
      <div className="ao-wl-col">
        <Surface
          alt={inv.alt}
          caption={inv.caption}
          delay={1.2}
          renderSkin={(skin) => (
            <span className={cn("ao-wl-sf ao-wl-invoice", `ao-wl-k-${skin}`)}>
              <span className="ao-wl-band2">
                {brand(skin, 40)}
                <span className="ao-wl-nm">
                  <b className="ao-wl-h">{w.school}</b>
                  <span className="ao-wl-sm">{w.place}</span>
                </span>
                <span className="ao-wl-tag">{inv.tag}</span>
              </span>
              <span className="ao-wl-body">
                <b className="ao-wl-h2">{inv.title}</b>
                <span className="ao-wl-sm">{inv.due}</span>
                <span className="ao-wl-meta">
                  {inv.meta.map((m) => (
                    <span key={m.label}>
                      <i>{m.label}</i>
                      <b>{m.value}</b>
                    </span>
                  ))}
                </span>
                <span className="ao-wl-lines">
                  {inv.lines.map((l) => (
                    <span key={l.label}>
                      <i>{l.label}</i>
                      <b>{l.value}</b>
                    </span>
                  ))}
                </span>
                <span className="ao-wl-tot">
                  <i>{inv.total.label}</i>
                  <b>{inv.total.value}</b>
                </span>
                <span className="ao-wl-pay">
                  <span className="ao-wl-btn">{inv.pay}</span>
                  {inv.options.map((o) => (
                    <i key={o}>{o}</i>
                  ))}
                </span>
                <span className="ao-wl-sm ao-wl-foot">{inv.foot}</span>
              </span>
              {pw(skin === "eo")}
            </span>
          )}
          h={626}
          n={1}
          poweredBy={poweredBy}
          w={440}
          wd={133}
        />
      </div>
      <div className="ao-wl-col">
        <Surface
          alt={si.alt}
          caption={si.caption}
          delay={2.2}
          renderSkin={(skin) => (
            <span className={cn("ao-wl-sf ao-wl-signin", `ao-wl-k-${skin}`)}>
              <span className="ao-wl-card">
                <span className="ao-wl-brand">
                  {brand(skin, 40)}
                  <b className="ao-wl-h">{w.school}</b>
                </span>
                <span className="ao-wl-sub">{si.sub}</span>
                <span className="ao-wl-fld">{si.field}</span>
                <span className="ao-wl-btn">{si.button}</span>
              </span>
              {pw(skin === "eo")}
            </span>
          )}
          h={340}
          n={2}
          poweredBy={poweredBy}
          w={360}
          wd={72}
        />
        <Surface
          alt={wi.alt}
          caption={wi.caption}
          delay={4.2}
          renderSkin={(skin) => (
            <span className={cn("ao-wl-sf ao-wl-widget", `ao-wl-k-${skin}`)}>
              <span className="ao-wl-card">
                <b className="ao-wl-h2">{wi.title}</b>
                <span className="ao-wl-days">
                  {wi.days.map((d, i) => (
                    <i className={i === 1 ? "on" : undefined} key={d}>
                      {d}
                    </i>
                  ))}
                </span>
                <span className="ao-wl-days">
                  {wi.times.map((d, i) => (
                    <i className={i === 1 ? "on" : undefined} key={d}>
                      {d}
                    </i>
                  ))}
                </span>
              </span>
              {pw(skin === "eo")}
            </span>
          )}
          h={230}
          n={4}
          poweredBy={poweredBy}
          w={360}
          wd={49}
        />
      </div>
      <div className="ao-wl-col">
        <Surface
          alt={em.alt}
          caption={em.caption}
          delay={3.2}
          renderSkin={(skin) => (
            <span className={cn("ao-wl-sf ao-wl-email", `ao-wl-k-${skin}`)}>
              <span className="ao-wl-mh">
                <span className="ao-wl-from">
                  <b>{skin === "eo" ? em.fromVia : em.from}</b>
                  <span>{em.subject}</span>
                </span>
                <span className="ao-wl-time">{em.time}</span>
              </span>
              <span className="ao-wl-band2">
                {brand(skin, 28)}
                <b className="ao-wl-h">{w.school}</b>
              </span>
              <span className="ao-wl-body">
                <b className="ao-wl-h2">{em.title}</b>
                <i className="ao-wl-ln" style={{ "--w": "92%" } as Vars} />
                <i className="ao-wl-ln" style={{ "--w": "78%" } as Vars} />
                <i className="ao-wl-ln" style={{ "--w": "52%" } as Vars} />
                <span className="ao-wl-btn ao-wl-sm2">{em.button}</span>
              </span>
              {pw(skin === "eo")}
            </span>
          )}
          h={300}
          n={3}
          poweredBy={poweredBy}
          w={360}
          wd={64}
        />
        <Surface
          alt={ce.alt}
          caption={ce.caption}
          delay={5.2}
          renderSkin={(skin) => (
            <span className={cn("ao-wl-sf ao-wl-cert", `ao-wl-k-${skin}`)}>
              <span className="ao-wl-frame">
                {brand(skin, 40)}
                <b className="ao-wl-h">{ce.title}</b>
                <span className="ao-wl-sm">{ce.awarded}</span>
                <b className="ao-wl-h2 ao-wl-big">{ce.team}</b>
                <span className="ao-wl-sm">{ce.note}</span>
                <span className="ao-wl-sig">
                  <i />
                  {ce.role}
                </span>
              </span>
              {pw(skin === "eo")}
            </span>
          )}
          h={270}
          n={5}
          poweredBy={poweredBy}
          w={360}
          wd={57}
        />
      </div>
    </LoopStage>
  );
}

export function WhiteWall({ section: s }: SectionProps<AoWhiteWallSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ao-wl-night" data-motion="mark" id={s.anchor ?? "how"}>
      <div className="ld-wrap">
        <Head eyebrow={s.label} id={id} lede={s.lead} mark={s.titleMark} title={s.title ?? ""} />
        <Wall poweredBy={s.poweredBy} w={s.surfaces} />
        <p className="ao-wl-wnote">{s.note}</p>
      </div>
    </section>
  );
}

/* ─── what changes, what never changes ───────────────────────────────────────────────────── */

const KEEP_ICON = [Lock, ShieldCheck, Lock];

export function WhiteChanges({ section: s, site }: SectionProps<AoWhiteChangesSection>) {
  const c = s.changes;
  const k = s.stays;
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec ao-wl-two" id={s.anchor ?? "changes"}>
      <div className="ld-wrap ao-wl-twogrid">
        <div className="ao-wl-chg">
          <Head eyebrow={c.label} id={id} mark={c.titleMark} title={c.title} />
          <ul className="ao-wl-rows">
            {c.items.map((it) => (
              <li key={it.title}>
                <span aria-hidden="true" className="ao-wl-sw3">
                  <i className="ao-wl-k-e" />
                  <i className="ao-wl-k-c" />
                  <i className="ao-wl-k-n" />
                </span>
                <span>
                  <b>{it.title}</b>
                  <span>{it.text}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="ao-wl-small">{c.note}</p>
        </div>
        <div aria-label={k.alt} className="ao-wl-keep dark" role="group">
          <Wordmark className="ao-wl-wm" locale={site.locale} />
          <h2 className="ld-h2">
            <Marked mark={k.titleMark} title={k.title} />
          </h2>
          <ul className="ao-wl-rows ao-wl-keeprows">
            {k.items.map((it, i) => {
              const I = KEEP_ICON[i] ?? Lock;
              return (
                <li key={it.title}>
                  <span aria-hidden="true" className="ao-wl-ico">
                    <I />
                  </span>
                  <span>
                    <b>{it.title}</b>
                    <span>{it.text}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="ao-wl-why">{k.why}</p>
        </div>
      </div>
    </section>
  );
}
