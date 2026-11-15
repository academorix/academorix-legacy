/**
 * The drawings on the planes of Coach Studio's layer stack (boards LandCoachStudioLayers*): one SVG per
 * layer of the real board (CoachStudioBoard), all in the same 1064 × 600 board coordinates, so the
 * planes line up when the stack settles into the flat editor. A diagram of the mechanism (how the board
 * is built from layers), so it is drawn here, allow-listed in ci/scripts/illustration-allowlist.json.
 *
 * The pitch is content and keeps its colours in light and dark, like a printed board; it never mirrors
 * in right-to-left (the stage sets `dir="ltr"`). Styles: `.csl-art` in styles/land/coach-studio.css.
 * `uid` keeps the arrow markers' ids unique when the stack is drawn more than once on a page.
 */
import type { ReactNode } from "react";

import type { StudioLayerKey } from "@/lib/marketing/content";

function Art({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden="true" className="csl-art" focusable="false" viewBox="0 0 1064 600">
      {children}
    </svg>
  );
}

/** The leader lines beside a stack, in the stage's own board pixels (stretched with the stage). */
export function Lines({ w, h, children }: { w: number; h: number; children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      className="csl-lines"
      focusable="false"
      preserveAspectRatio="none"
      viewBox={`0 0 ${w} ${h}`}
    >
      {children}
    </svg>
  );
}

/** Arrow heads: white for a pass, amber for a run. */
function Markers({ uid }: { uid: string }) {
  return (
    <defs>
      {(["w", "a"] as const).map((k) => (
        <marker
          key={k}
          id={`${uid}-${k}`}
          markerHeight="6"
          markerWidth="6"
          orient="auto-start-reverse"
          refX="8"
          refY="5"
          viewBox="0 0 10 10"
        >
          <path className={k === "w" ? "cs-mk-w" : "cs-mk-a"} d="M0 0L10 5L0 10z" />
        </marker>
      ))}
    </defs>
  );
}

/** A player disc with its shirt number (or an opponent's letter). */
function Disc({ x, y, n, them }: { x: number; y: number; n: string; them?: boolean }) {
  return (
    <>
      <circle className={them ? "cs-them" : "cs-us"} cx={x} cy={y} r="20.8" />
      <text className="cs-num" x={x} y={y}>
        {n}
      </text>
    </>
  );
}

/** A numbered step badge on a pass or run. */
function StepBadge({ x, y, n }: { x: number; y: number; n: string }) {
  return (
    <g>
      <circle className="cs-sb" cx={x} cy={y} r="14.4" />
      <text className="cs-sbt" x={x} y={y}>
        {n}
      </text>
    </g>
  );
}

/** A label pill on the board, drawn at 1.6× around its own corner; its width follows its words. */
function Pill({
  x,
  y,
  children,
  volt,
}: {
  x: number;
  y: number;
  children?: string;
  volt?: boolean;
}) {
  if (!children) return null;
  const w = Math.round(24 + children.length * 6.6);
  return (
    <g transform={`translate(${x} ${y}) scale(1.6) translate(${-x} ${-y})`}>
      <rect
        className={volt ? "cs-pill cs-pill-v" : "cs-pill"}
        height="24"
        rx="12"
        width={w}
        x={x}
        y={y}
      />
      <text className={volt ? "cs-pt v" : "cs-pt"} x={x + 12} y={y + 16}>
        {children}
      </text>
    </g>
  );
}

/** The words painted on a layer (from the page's document), in the drawing's order. */
type Words = readonly string[];

const STRIPES = [97.2, 242.1, 387.1, 532.0, 676.9, 821.9];

/** 01 · the 9-a-side pitch: run-off, grass with mowing stripes, lines, goals and spots. */
function Surface() {
  return (
    <Art>
      <rect className="cs-runoff" height="600" width="1064" x="0" y="0" />
      <rect className="cs-grass" height="548" width="869.7" x="97.2" y="26" />
      {STRIPES.map((x) => (
        <rect key={x} className="cs-stripe" height="548" width="72.5" x={x} y="26" />
      ))}
      <rect className="cs-line" height="548" width="869.7" x="97.2" y="26" />
      <path className="cs-line" d="M532 26 L532 574" />
      <rect className="cs-line" height="357.4" width="154.9" x="97.2" y="121.3" />
      <rect className="cs-line" height="357.4" width="154.9" x="812" y="121.3" />
      <rect className="cs-line" height="143" width="47.7" x="97.2" y="228.5" />
      <rect className="cs-line" height="143" width="47.7" x="919.2" y="228.5" />
      <rect className="cs-goal" height="59.6" width="17.9" x="79.3" y="270.2" />
      <rect className="cs-goal" height="59.6" width="17.9" x="966.8" y="270.2" />
      <circle className="cs-line" cx="532" cy="300" r="76.2" />
      <circle className="cs-dot" cx="532" cy="300" r="2.5" />
      <circle className="cs-dot" cx="204.4" cy="300" r="2.5" />
      <circle className="cs-dot" cx="859.6" cy="300" r="2.5" />
    </Art>
  );
}

/** 02 · thirds and the 30 × 30 m press zone with cones on its corners and the size readout. */
function Zones({ p }: { p: Words }) {
  return (
    <Art>
      <rect className="cs-third" height="548" width="289.9" x="97.2" y="26" />
      <rect className="cs-third" height="548" width="290" x="676.9" y="26" />
      <rect className="cs-zone" height="357.4" width="357.4" x="353.3" y="121.3" />
      <path className="cs-cone" d="M353.3 110.1L362.3 128H344.3z" />
      <path className="cs-cone" d="M710.7 110.1L719.7 128H701.7z" />
      <path className="cs-cone" d="M353.3 467.5L362.3 485.4H344.3z" />
      <path className="cs-cone" d="M710.7 467.5L719.7 485.4H701.7z" />
      <path className="cs-dim" d="M353.3 500 V512 M710.7 500 V512 M353.3 506 H710.7" />
      <Pill volt x={470} y={516}>
        {p[0]}
      </Pill>
    </Art>
  );
}

/** 03 · four of ours and four of theirs, number 4 selected with its job. */
function Players({ p }: { p: Words }) {
  return (
    <Art>
      <Disc n="B1" them x={406.9} y={300} />
      <Disc n="B2" them x={490.3} y={157.1} />
      <Disc n="B3" them x={490.3} y={442.9} />
      <Disc n="B4" them x={597.5} y={311.9} />
      <Disc n="2" x={454.6} y={264.3} />
      <rect className="cs-sel" height="60.8" rx="3" width="60.8" x="436.1" y="311.3" />
      <Disc n="4" x={466.5} y={341.7} />
      <Disc n="6" x={585.6} y={192.8} />
      <Disc n="8" x={585.6} y={395.3} />
      <circle className="cs-ball" cx="426" cy="300" r="9.6" />
      <Pill x={392} y={384}>
        {p[0]}
      </Pill>
    </Art>
  );
}

/** 04 · the three steps: the starting spots faint, then the passes and runs, each numbered. */
function Runs({ uid }: { uid: string }) {
  const w = `url(#${uid}-w)`;
  const a = `url(#${uid}-a)`;
  return (
    <Art>
      <Markers uid={uid} />
      {[
        ["2", 573.7, 216.6],
        ["4", 573.7, 383.4],
        ["6", 669, 169],
        ["8", 669, 431],
      ].map(([n, x, y]) => (
        <g key={n as string} className="cs-ghost">
          <Disc n={n as string} x={x as number} y={y as number} />
        </g>
      ))}
      <path className="cs-pass" d="M609.4 300 L430.7 300" markerEnd={w} />
      <StepBadge n="1" x={526} y={276.2} />
      <path className="cs-run" d="M561.8 226.1 L466.5 264.3" markerEnd={a} />
      <path className="cs-run" d="M561.8 376.2 L478.4 341.7" markerEnd={a} />
      <StepBadge n="2" x={526} y={210.7} />
      <path className="cs-pass" d="M454.6 282.1 L621.3 389.3" markerEnd={w} />
      <StepBadge n="3" x={555.8} y={361.9} />
    </Art>
  );
}

/** 05 · a corner from the left flag: the ball curls in, three numbered runs attack the box. */
function SetPieces({ uid, p }: { uid: string; p: Words }) {
  const w = `url(#${uid}-w)`;
  const a = `url(#${uid}-a)`;
  return (
    <Art>
      <Markers uid={uid} />
      <circle className="cs-ball" cx="960" cy="34" r="9.6" />
      <path className="cs-pass" d="M954 40 C 930 140, 920 210, 930 262" markerEnd={w} />
      <Disc n="6" x={830} y={196} />
      <path className="cs-run" d="M852.4 192 L916 258" markerEnd={a} />
      <StepBadge n="1" x={879} y={207} />
      <Disc n="9" x={790} y={330} />
      <path className="cs-run" d="M812.4 326 L900 304" markerEnd={a} />
      <StepBadge n="2" x={851} y={297} />
      <Disc n="4" x={740} y={440} />
      <path className="cs-run" d="M762.4 436 L846 376" markerEnd={a} />
      <StepBadge n="3" x={799} y={388} />
      <Pill x={720} y={516}>
        {p[0]}
      </Pill>
    </Art>
  );
}

/** A comment pin with its number. */
function Pin({ x, y, n }: { x: number; y: number; n: string }) {
  return (
    <g>
      <circle className="cs-pin" cx={x} cy={y} r="20.8" />
      <text className="cs-pint" x={x} y={y}>
        {n}
      </text>
    </g>
  );
}

/** 06 · three numbered comment pins, two with their staff note. */
function Comments({ p }: { p: Words }) {
  return (
    <Art>
      <Pin n="1" x={710.7} y={100} />
      <Pill x={740} y={88}>
        {p[0]}
      </Pill>
      <Pin n="2" x={440} y={356} />
      <Pill x={150} y={420}>
        {p[1]}
      </Pill>
      <Pin n="3" x={902} y={302} />
    </Art>
  );
}

/** 07 · the Assistant's draft: 6 v 6 to mini goals on the right half, dashed in lime. */
function AiDraft({ p }: { p: Words }) {
  return (
    <Art>
      <rect className="cs-draft" height="520" rx="10" width="404" x="548" y="40" />
      {[
        [938, 160],
        [938, 400],
        [548, 160],
        [548, 400],
      ].map(([x, y]) => (
        <rect key={`${x}-${y}`} className="cs-goal cs-goal-v" height="40" width="14" x={x} y={y} />
      ))}
      {[
        [640, 170],
        [640, 430],
        [720, 300],
        [820, 200],
        [820, 400],
        [880, 300],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} className="cs-dring" cx={x} cy={y} r="22.4" />
      ))}
      <Pill volt x={590} y={500}>
        {p[0]}
      </Pill>
    </Art>
  );
}

/** The drawing of one layer. */
export function LayerArt({
  layer,
  uid,
  pills = [],
}: {
  layer: StudioLayerKey;
  uid: string;
  pills?: Words;
}) {
  switch (layer) {
    case "surface":
      return <Surface />;
    case "zones":
      return <Zones p={pills} />;
    case "players":
      return <Players p={pills} />;
    case "runs":
      return <Runs uid={`${uid}-r`} />;
    case "setPieces":
      return <SetPieces p={pills} uid={`${uid}-s`} />;
    case "comments":
      return <Comments p={pills} />;
    case "ai":
      return <AiDraft p={pills} />;
  }
}
