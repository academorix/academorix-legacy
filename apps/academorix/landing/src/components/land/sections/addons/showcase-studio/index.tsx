/**
 * Showcase studio (`/pricing/add-ons/showcase-studio`, boards LandAddOnShowcaseP1 / P2 and the three
 * phone parts). Live on day one. Its own parts:
 *
 *   ShowcaseHero     a night stage; a light beam, then one poster composes itself in layers (the
 *                    slab, the drawn character cut-out, the name plate, the crest, the ribbon) and
 *                    changes shape: vertical, square, landscape, vertical. The signature motion:
 *                    loops while the hero is on screen (`LoopStage`, scoped to the hero so the pills
 *                    change with it: pauses on hover, focus, a hidden tab; restarts on return),
 *                    resting on the vertical poster between plays. The change
 *                    of shape moves only `clip-path` (a window onto the three posters) and `opacity`
 *                    (the poster that takes over), so nothing re-lays out. One slow loop: the beam
 *                    breathes, only while the stage is the live moment.
 *   ShowcaseFormats  the shelf of five formats (still), and where a piece can go. Same night stage.
 *   ShowcaseGate     the consent gate on paper: a photo meets a gate; a guardian's yes opens it, no
 *                    yes keeps it shut and a drawn character stands in. Drawn in CSS (no svg).
 *
 * The hero answers a press (ui.md "Frames"; `./shapes-client`): its three shape pills are a segment;
 * a choice holds the poster in that shape and marks the pill, back to the loop after 20 s untouched.
 *
 * The shared parts (price capsule, What you need, Price by plan, Questions, Related) are in
 * `../shared`. CSS: `src/styles/land/addons-showcase-studio.css`, every class `.ao-ss-`. The start
 * states exist only under `:root[data-motion-ready]` and `:not([data-in])`, so reduced motion, no
 * JavaScript and the first paint show the settled end state (the vertical poster, fully composed).
 * The figure is the cast's drawn character (`/cast/char-*.webp`), never a photo of a child.
 */
import { Check, TriangleExclamation } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AoShowcaseFormatsSection,
  AoShowcaseGateSection,
  AoShowcaseHeroSection,
} from "@/src/constants/marketing/content";

import { Head, Picto } from "../../../kit/base";
import { LoopStage } from "../../../kit/loop-stage";
import type { SectionProps } from "../../types";
import { AddOnHeroShell } from "../shared/hero";
import { ShowcaseShapes } from "./shapes-client";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** One poster: the same layers in every shape (`fv` / `fs` / `fl` hero, `mv` / `ms` / `ml` / `mset` shelf). */
function Poster({
  shape,
  plate,
  ribbon,
  lang,
}: {
  shape: string;
  plate: string;
  ribbon?: string;
  lang?: string;
}) {
  return (
    <div className={cn("ao-ss-pz", `ao-ss-${shape}`)}>
      <span className="ao-ss-slab b" />
      <span className="ao-ss-slab" />
      <span className="ao-ss-char" />
      <span className="ao-ss-plate">
        <b dir={lang === "ar" ? "rtl" : undefined} lang={lang}>
          {plate}
        </b>
      </span>
      <span className="ao-ss-crest" />
      <span className="ao-ss-rib" data-rtl={lang === "ar" ? "" : undefined}>
        <i dir={lang === "ar" ? "rtl" : undefined} lang={lang}>
          {ribbon}
        </i>
      </span>
    </div>
  );
}

/** A neutral head and shoulders: where there is no figure (a photo placeholder, the drawn stand-in). */
function Silhouette({ className }: { className?: string }) {
  return (
    <span className={cn("ao-ss-sil", className)}>
      <i />
      <b />
    </span>
  );
}

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

export function ShowcaseHero({ section: s, site }: SectionProps<AoShowcaseHeroSection>) {
  return (
    <AddOnHeroShell
      bg={
        <>
          <span className="ao-ss-beam" />
          <span className="ao-ss-glow" />
        </>
      }
      className="ao-ss-hero ao-night dark"
      section={s}
      site={site}
    >
      <ShowcaseShapes pills={s.pills}>
        {/* the kit's LiveMoment frame (data-motion="live", --live-dur) as a loop stage */}
        <LoopStage
          aria-label={s.alt}
          className="ao-ss-stage"
          data-motion="live"
          every={12000}
          role="img"
          scope=".ao-ss-hero"
          style={{ "--live-dur": "5000ms" } as CSSProperties}
        >
          <div aria-hidden="true" className="contents">
            <div className="ao-ss-pzw">
              <div className="ao-ss-win">
                <div className="ao-ss-var ao-ss-var-v">
                  <Poster plate={s.poster.plate} ribbon={s.poster.ribbon} shape="fv" />
                </div>
                <div className="ao-ss-var ao-ss-var-s">
                  <Poster plate={s.poster.plate} ribbon={s.poster.ribbon} shape="fs" />
                </div>
                <div className="ao-ss-var ao-ss-var-l">
                  <Poster plate={s.poster.plate} ribbon={s.poster.ribbon} shape="fl" />
                </div>
              </div>
            </div>
            <span className="ao-ss-floor" />
          </div>
        </LoopStage>
      </ShowcaseShapes>
    </AddOnHeroShell>
  );
}

/* ─── the formats shelf ─────────────────────────────────────────────────────────────────── */

const MINI: Record<string, string> = {
  vertical: "mv",
  square: "ms",
  landscape: "ml",
  set: "mset",
};

export function ShowcaseFormats({ section: s }: SectionProps<AoShowcaseFormatsSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ao-ss-shelf ao-panel" id={s.anchor ?? "formats"}>
      <div className="ld-wrap">
        <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
        <div aria-label={s.alt} className="ao-ss-grid" role="img">
          <div aria-hidden="true" className="contents">
            {s.formats.map((f, i) => (
              <div
                className={cn(
                  "ao-ss-item",
                  f.kind === "landscape" && "wide",
                  f.kind === "set" && "set",
                )}
                key={f.name}
                style={{ "--c": i + 1 } as Vars}
              >
                <div className="ao-ss-art">
                  {f.kind === "collage" ? (
                    <div className="ao-ss-collage">
                      <span className="pitch" />
                      <span className="tile shirt" />
                      <span className="tile ball" />
                      <span className="tile cone" />
                    </div>
                  ) : f.kind === "set" ? (
                    <div className="ao-ss-set">
                      <span className="sl" />
                      <span className="sl" />
                      <Poster plate="U10 Boys" shape="mset" />
                      <span className="ao-ss-dots">
                        <i />
                        <i />
                        <i />
                        <i />
                      </span>
                    </div>
                  ) : (
                    <Poster
                      lang={f.lang}
                      plate={f.plate ?? "U10 Boys"}
                      ribbon={
                        f.ribbon ?? (f.kind === "vertical" ? undefined : "Player of the week")
                      }
                      shape={MINI[f.kind] ?? "mv"}
                    />
                  )}
                </div>
                <div className="ao-ss-cap">
                  <b>{f.name}</b>
                  <span>{f.spec}</span>
                  {f.langChip ? (
                    <span className="ld-st" lang={f.lang}>
                      {f.langChip}
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
            <span className="ao-ss-plank" />
          </div>
        </div>
        <ul className="ao-ss-dest">
          {s.destinations.map((d) => (
            <li className={cn(d.never && "nope")} key={d.title}>
              <Picto icon={d.icon} size="sm" />
              <b>{d.title}</b>
              <span className="t">{d.text}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ─── the consent gate ──────────────────────────────────────────────────────────────────── */

/** The barrier of a lane, drawn in CSS: open for a yes, shut for no yes on file. */
function Gate({ open }: { open: boolean }) {
  return (
    <span className={cn("ao-ss-gate-art", open && "open")}>
      <i className="post" />
      <i className="ball" />
      <i className="far" />
      <i className="arm" />
      <i className="hub" />
    </span>
  );
}

export function ShowcaseGate({ section: s }: SectionProps<AoShowcaseGateSection>) {
  const id = `${s._key}-h`;
  return (
    <section
      aria-labelledby={id}
      className="ld-sec ao-ss-gatesec"
      data-motion="mark"
      id={s.anchor ?? "consent"}
    >
      <div className="ld-wrap">
        <div className="ao-ss-ghead">
          <Head eyebrow={s.label} id={id} mark={s.titleMark} title={s.title ?? ""} />
          <p className="ld-lead text-muted">{s.body}</p>
        </div>
        <div aria-label={s.alt} className="ao-ss-gate" role="img">
          <div aria-hidden="true" className="contents">
            <div className="ao-ss-src">
              <div className="ao-ss-ph">
                <Silhouette />
              </div>
              <b>{s.source.title}</b>
              <span>{s.source.text}</span>
            </div>
            <div className="ao-ss-fork">
              <i className="e1" />
              <i className="e2" />
              <i className="e3" />
              <i className="e4" />
            </div>
            <div className="ao-ss-lanes">
              {s.lanes.map((ln, i) => (
                <div className="ao-ss-lane" key={ln.title}>
                  <div className={cn("ao-ss-gcell", i > 0 && "stop")}>
                    <Gate open={i === 0} />
                    <span className={cn("ld-st ao-ss-lanechip", ln.tone)}>
                      {ln.tone === "ok" ? (
                        <Check aria-hidden="true" />
                      ) : (
                        <TriangleExclamation aria-hidden="true" />
                      )}
                      {ln.chip}
                    </span>
                  </div>
                  <div className="ao-ss-out">
                    <div className={cn("art", i > 0 && "no")}>
                      {/* No yes on file: a cast character stands in, never a grey placeholder (ACA-2814). */}
                      <span className={cn("ao-ss-fig", i > 0 && "ao-ss-char")} />
                    </div>
                    <b>{ln.title}</b>
                    <p>{ln.text}</p>
                    <span className={cn("ld-st", ln.outTone === "ok" && "ok")}>
                      {ln.outTone === "ok" ? <Check aria-hidden="true" /> : null}
                      {ln.outChip}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <ul className="ao-ss-rules">
          {s.rules.map((r) => (
            <li key={r.title}>
              <Picto icon={r.icon} size="sm" />
              <b>{r.title}</b>
              <span className="t">{r.text}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
