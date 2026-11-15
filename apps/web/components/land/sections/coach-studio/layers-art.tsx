/**
 * The drawings on the planes of Coach Studio's layer stack (boards LandCoachStudioLayers*, canvas
 * v43, "every sport"): one SVG per layer of the real board (CoachStudioBoard), every layer of a
 * sport in that sport's own surface coordinates (a 1064 × 600 field, the basketball half court
 * 800 × 850), so the planes line up when the stack settles flat. The six field boards are the
 * boards' own drawings (basketball, volleyball, football, handball, tennis, padel); the pool, the
 * track and the mat are the surfaces of the sports whose board is a set or a sequence, with their
 * upper layers left empty. A diagram of the mechanism (how the board is built from layers), so it
 * is drawn here, allow-listed in ci/scripts/illustration-allowlist.json.
 *
 * A surface is content: it keeps its colours in light and dark, like a printed board, and it never
 * mirrors in right-to-left (the stage sets `dir="ltr"`). Styles: `.csl-art` in
 * styles/land/coach-studio.css. `uid` keeps marker and clip ids unique when a stack is drawn more
 * than once on a page. The words painted on a layer (`pills`) come from the page's document.
 */
import type { ReactNode } from "react";

import type { StudioBoardKey, StudioLayerKey } from "@/lib/marketing/content";

type Words = readonly string[];
type Draw = (p: Words, u: string) => ReactNode;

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

/**
 * A label pill painted on a layer, drawn at `k` times its size around its own corner; its width
 * follows its words. `mark`: lime words; `draft`: the dashed outline of an AI draft.
 */
function Pill({
  x,
  y,
  k = 1.6,
  mark,
  draft,
  children,
}: {
  x: number;
  y: number;
  k?: number;
  mark?: boolean;
  draft?: boolean;
  children?: string;
}) {
  if (!children) return null;
  const w = Math.round((26 + children.length * 6.7) * 10) / 10;
  return (
    <g transform={`translate(${x} ${y}) scale(${k}) translate(${-x} ${-y})`}>
      <rect
        className={draft ? "cs-pill csl-dpill" : "cs-pill"}
        height="24"
        rx="12"
        width={w}
        x={x}
        y={y}
      />
      <text className={mark ? "cs-pt v" : "cs-pt"} x={x + 13} y={y + 16}>
        {children}
      </text>
    </g>
  );
}

/** One board: its viewBox, the surface's lines shown faintly under a lifted layer, and its layers. */
interface Board {
  viewBox: string;
  ghost: ReactNode;
  layers: Partial<Record<StudioLayerKey, Draw>>;
}

const LANES = [0, 1, 2, 3, 4, 5];

/** A 25 m pool, six lanes, with its lane ropes and the T marks on the floor. */
function Pool() {
  return (
    <g className="s-pool">
      <rect className="sf-out" height="600" width="1064" x="0" y="0" />
      <rect className="sf-in" height="480" width="900" x="82" y="60" />
      {LANES.map((i) => (
        <path key={i} className="sf-tee" d={`M142 ${100 + i * 80} H922`} />
      ))}
      {LANES.slice(1).map((i) => (
        <path key={i} className="sf-rope" d={`M82 ${60 + i * 80} H982`} />
      ))}
      <rect className="cs-line" height="480" width="900" x="82" y="60" />
      <path className="sf-dash" d="M262 60 V540 M802 60 V540" />
    </g>
  );
}

/** A straight of the track: eight lanes, the start and the finish lines. */
function Track() {
  return (
    <g className="s-trk">
      <rect className="sf-out" height="600" width="1064" x="0" y="0" />
      <rect className="sf-in" height="440" width="964" x="50" y="80" />
      {[1, 2, 3, 4, 5, 6, 7].map((i) => (
        <path key={i} className="cs-line" d={`M50 ${80 + i * 55} H1014`} />
      ))}
      <rect className="cs-line" height="440" width="964" x="50" y="80" />
      <path className="sf-board" d="M130 80 V520 M934 80 V520" />
    </g>
  );
}

/** A mat: the 8 × 8 m competition area inside its safety border, with the two start marks. */
function Mat() {
  return (
    <g className="s-mat">
      <rect className="sf-out" height="600" width="1064" x="0" y="0" />
      <rect className="sf-key" height="560" width="560" x="252" y="20" />
      <rect className="sf-in" height="448" width="448" x="308" y="76" />
      <rect className="cs-line" height="448" width="448" x="308" y="76" />
      <path className="sf-board" d="M502 280 V320 M562 280 V320" />
    </g>
  );
}

const EMPTY = "0 0 1064 600";

const BOARDS: Record<StudioBoardKey, Board> = {
  pool: { viewBox: EMPTY, ghost: null, layers: { surface: () => <Pool /> } },
  track: { viewBox: EMPTY, ghost: null, layers: { surface: () => <Track /> } },
  mat: { viewBox: EMPTY, ghost: null, layers: { surface: () => <Mat /> } },
  basketball: {
    viewBox: "0 0 800 850",
    ghost: (
      <>
        <g className="s-wood">
          <rect className="cs-line" x="50" y="50" width="1400" height="750" />
          <path className="cs-line" d="M750 50 L750 800" />
          <circle className="cs-line" cx="750" cy="425" r="90" />
          <rect className="cs-line" x="50" y="302.5" width="290" height="245" />
          <circle className="cs-line" cx="340" cy="425" r="90" />
          <circle className="sf-rim" cx="128.8" cy="425" r="11.2" />
          <path className="sf-board" d="M110 380 L110 470" />
          <path className="cs-line" d="M50 95 L199.5 95" />
          <path className="cs-line" d="M50 755 L199.5 755" />
          <path className="cs-line" d="M199.5 95 A337.5 337.5 0 0 1 199.5 755" />
          <path className="cs-line" d="M128.8 362.5 A62.5 62.5 0 0 1 128.8 487.5" />
        </g>
      </>
    ),
    layers: {
      surface: (_p, _u) => (
        <>
          <g className="s-wood">
            <rect className="sf-out" x="0" y="0" width="800" height="850" />
            <rect className="sf-in" x="50" y="50" width="1400" height="750" />
            <rect className="sf-plank" x="50" y="50" width="1400" height="37.5" />
            <rect className="sf-plank" x="50" y="125" width="1400" height="37.5" />
            <rect className="sf-plank" x="50" y="200" width="1400" height="37.5" />
            <rect className="sf-plank" x="50" y="275" width="1400" height="37.5" />
            <rect className="sf-plank" x="50" y="350" width="1400" height="37.5" />
            <rect className="sf-plank" x="50" y="425" width="1400" height="37.5" />
            <rect className="sf-plank" x="50" y="500" width="1400" height="37.5" />
            <rect className="sf-plank" x="50" y="575" width="1400" height="37.5" />
            <rect className="sf-plank" x="50" y="650" width="1400" height="37.5" />
            <rect className="sf-plank" x="50" y="725" width="1400" height="37.5" />
            <rect className="cs-line" x="50" y="50" width="1400" height="750" />
            <path className="cs-line" d="M750 50 L750 800" />
            <circle className="cs-line" cx="750" cy="425" r="90" />
            <rect className="sf-key" x="50" y="302.5" width="290" height="245" />
            <rect className="cs-line" x="50" y="302.5" width="290" height="245" />
            <circle className="cs-line" cx="340" cy="425" r="90" />
            <circle className="sf-rim" cx="128.8" cy="425" r="11.2" />
            <path className="sf-board" d="M110 380 L110 470" />
            <path className="cs-line" d="M50 95 L199.5 95" />
            <path className="cs-line" d="M50 755 L199.5 755" />
            <path className="cs-line" d="M199.5 95 A337.5 337.5 0 0 1 199.5 755" />
            <path className="cs-line" d="M128.8 362.5 A62.5 62.5 0 0 1 128.8 487.5" />
          </g>
        </>
      ),
      zones: (p, _u) => (
        <>
          <rect className="cs-zone" x="50" y="302.5" width="290" height="245" />
          <rect className="cs-third" x="50" y="50" width="130" height="130" />
          <rect className="cs-third" x="50" y="670" width="130" height="130" />
          <rect className="cs-zone" x="50" y="50" width="130" height="130" />
          <rect className="cs-zone" x="50" y="670" width="130" height="130" />
          <path className="cs-dim" d="M50 253 V267 M340 253 V267 M50 260 H340" />
          <Pill x={65} y={200} mark>
            {p[0]}
          </Pill>
        </>
      ),
      players: (p, _u) => (
        <>
          <circle className="sf-them" cx="450" cy="430" r="26" />
          <text className="cs-num" x="450" y="430">
            X1
          </text>
          <circle className="sf-them" cx="300" cy="335" r="26" />
          <text className="cs-num" x="300" y="335">
            X4
          </text>
          <circle className="sf-them" cx="300" cy="520" r="26" />
          <text className="cs-num" x="300" y="520">
            X5
          </text>
          <circle className="sf-them" cx="135" cy="165" r="26" />
          <text className="cs-num" x="135" y="165">
            X2
          </text>
          <circle className="sf-them" cx="135" cy="685" r="26" />
          <text className="cs-num" x="135" y="685">
            X3
          </text>
          <circle className="cs-us" cx="515" cy="425" r="26" />
          <text className="cs-num" x="515" y="425">
            1
          </text>
          <circle className="cs-us" cx="345" cy="300" r="26" />
          <text className="cs-num" x="345" y="300">
            4
          </text>
          <rect className="cs-sel" x="310" y="515" width="70" height="70" rx="3" />
          <circle className="cs-us" cx="345" cy="550" r="26" />
          <text className="cs-num" x="345" y="550">
            5
          </text>
          <circle className="cs-us" cx="90" cy="110" r="26" />
          <text className="cs-num" x="90" y="110">
            2
          </text>
          <circle className="cs-us" cx="90" cy="740" r="26" />
          <text className="cs-num" x="90" y="740">
            3
          </text>
          <circle className="cs-ball" cx="545" cy="445" r="11.4" />
          <Pill x={385} y={600}>
            {p[0]}
          </Pill>
        </>
      ),
      runs: (_p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mw7`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-w" d="M0 0L10 5L0 10z" />
            </marker>
            <marker
              id={`${u}-ma8`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-a" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <g className="cs-ghost">
            <circle className="cs-us" cx="515" cy="425" r="26" />
            <text className="cs-num" x="515" y="425">
              1
            </text>
          </g>
          <g className="cs-ghost">
            <circle className="cs-us" cx="345" cy="550" r="26" />
            <text className="cs-num" x="345" y="550">
              5
            </text>
          </g>
          <path className="cs-pass" d="M370 550 L470 485 M482.8 504.6 L457.2 465.4" />
          <path
            className="cs-pass csl-drib"
            d="M520 460 L493.5 482.8 L516.5 522.9 L473.5 539.9 L496.5 580.1 L453.5 597.1 L476.5 637.2 L457 640 L450 660"
            markerEnd={`url(#${u}-mw7)`}
          />
          <path className="cs-run" d="M460 510 Q340 545 220 465" markerEnd={`url(#${u}-ma8)`} />
          <path className="cs-pass" d="M430 655 L230 495" markerEnd={`url(#${u}-mw7)`} />
          <circle className="cs-sb" cx="435" cy="480" r="17.7" />
          <text className="cs-sbt" x="435" y="480">
            1
          </text>
          <circle className="cs-sb" cx="550" cy="580" r="17.7" />
          <text className="cs-sbt" x="550" y="580">
            2
          </text>
          <circle className="cs-sb" cx="300" cy="580" r="17.7" />
          <text className="cs-sbt" x="300" y="580">
            3
          </text>
        </>
      ),
      setPieces: (p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-ma11`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-a" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <circle className="cs-us" cx="22.5" cy="530" r="26" />
          <text className="cs-num" x="22.5" y="530">
            IN
          </text>
          <g className="cs-ghost">
            <circle className="cs-us" cx="195" cy="335" r="26" />
            <text className="cs-num" x="195" y="335">
              4
            </text>
          </g>
          <g className="cs-ghost">
            <circle className="cs-us" cx="195" cy="515" r="26" />
            <text className="cs-num" x="195" y="515">
              5
            </text>
          </g>
          <g className="cs-ghost">
            <circle className="cs-us" cx="345" cy="335" r="26" />
            <text className="cs-num" x="345" y="335">
              2
            </text>
          </g>
          <g className="cs-ghost">
            <circle className="cs-us" cx="345" cy="515" r="26" />
            <text className="cs-num" x="345" y="515">
              3
            </text>
          </g>
          <path className="cs-run" d="M345 335 L220 345" markerEnd={`url(#${u}-ma11)`} />
          <path className="cs-run" d="M195 335 Q180 210 100 130" markerEnd={`url(#${u}-ma11)`} />
          <path className="cs-run" d="M345 515 Q280 420 160 450" markerEnd={`url(#${u}-ma11)`} />
          <circle className="cs-sb" cx="285" cy="300" r="17.7" />
          <text className="cs-sbt" x="285" y="300">
            1
          </text>
          <circle className="cs-sb" cx="215" cy="210" r="17.7" />
          <text className="cs-sbt" x="215" y="210">
            2
          </text>
          <circle className="cs-sb" cx="270" cy="400" r="17.7" />
          <text className="cs-sbt" x="270" y="400">
            3
          </text>
          <Pill x={110} y={760}>
            {p[0]}
          </Pill>
        </>
      ),
      comments: (p, _u) => (
        <>
          <path className="cx-pin" d="M470 485 l-13.1 -23.4 a18.7 18.7 0 1 1 26.2 0 z" />
          <text className="cx-pint" x="470" y="448.5">
            1
          </text>
          <path className="cx-pin" d="M90 710 l-13.1 -23.4 a18.7 18.7 0 1 1 26.2 0 z" />
          <text className="cx-pint" x="90" y="673.5">
            2
          </text>
          <Pill x={495} y={510}>
            {p[0]}
          </Pill>
          <Pill x={120} y={730}>
            {p[1]}
          </Pill>
        </>
      ),
      ai: (p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mv18`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-v" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <circle className="csl-dft" cx="480" cy="230" r="26" />
          <text className="csl-dftt" x="480" y="230">
            1
          </text>
          <circle className="csl-dft" cx="480" cy="620" r="26" />
          <text className="csl-dftt" x="480" y="620">
            2
          </text>
          <circle className="csl-dft" cx="210" cy="115" r="26" />
          <text className="csl-dftt" x="210" y="115">
            3
          </text>
          <circle className="csl-dft" cx="210" cy="735" r="26" />
          <text className="csl-dftt" x="210" y="735">
            4
          </text>
          <path className="csl-dpass" d="M460 270 Q570 425 460 570" markerEnd={`url(#${u}-mv18)`} />
          <Pill x={270} y={395} draft>
            {p[0]}
          </Pill>
        </>
      ),
    },
  },
  volleyball: {
    viewBox: "0 0 1064 600",
    ghost: (
      <>
        <g className="s-vb">
          <rect className="cs-line" x="146.3" y="107.1" width="771.4" height="385.7" />
          <path className="cs-line" d="M403.4 107.1 L403.4 492.9" />
          <path className="cs-line" d="M660.6 107.1 L660.6 492.9" />
          <path className="sf-net" d="M532 81.4 L532 518.6" />
          <circle className="sf-post" cx="532" cy="68.6" r="9.4" />
          <circle className="sf-post" cx="532" cy="531.4" r="9.4" />
        </g>
      </>
    ),
    layers: {
      surface: (_p, _u) => (
        <>
          <g className="s-vb">
            <rect className="sf-out" x="0" y="0" width="1064" height="600" />
            <rect className="sf-in" x="146.3" y="107.1" width="771.4" height="385.7" />
            <rect className="sf-key" x="403.4" y="107.1" width="257.1" height="385.7" />
            <rect className="cs-line" x="146.3" y="107.1" width="771.4" height="385.7" />
            <path className="cs-line" d="M403.4 107.1 L403.4 492.9" />
            <path className="cs-line" d="M660.6 107.1 L660.6 492.9" />
            <path className="sf-net" d="M532 81.4 L532 518.6" />
            <circle className="sf-post" cx="532" cy="68.6" r="9.4" />
            <circle className="sf-post" cx="532" cy="531.4" r="9.4" />
          </g>
        </>
      ),
      zones: (p, _u) => (
        <>
          <rect className="cs-zone csl-vz" x="146.3" y="364.3" width="257.1" height="128.6" />
          <text className="csl-zn" x="274.9" y="428.6">
            1
          </text>
          <rect className="cs-zone csl-vz" x="403.4" y="364.3" width="128.6" height="128.6" />
          <text className="csl-zn" x="467.7" y="428.6">
            2
          </text>
          <rect className="cs-zone csl-vz" x="403.4" y="235.7" width="128.6" height="128.6" />
          <text className="csl-zn" x="467.7" y="300">
            3
          </text>
          <rect className="cs-zone csl-vz" x="403.4" y="107.1" width="128.6" height="128.6" />
          <text className="csl-zn" x="467.7" y="171.4">
            4
          </text>
          <rect className="cs-zone csl-vz" x="146.3" y="107.1" width="257.1" height="128.6" />
          <text className="csl-zn" x="274.9" y="171.4">
            5
          </text>
          <rect className="cs-zone csl-vz" x="146.3" y="235.7" width="257.1" height="128.6" />
          <text className="csl-zn" x="274.9" y="300">
            6
          </text>
          <Pill x={154.9} y={510} mark>
            {p[0]}
          </Pill>
        </>
      ),
      players: (p, _u) => (
        <>
          <circle className="sf-them" cx="609.1" cy="184.3" r="25" />
          <text className="cs-num" x="609.1" y="184.3">
            B4
          </text>
          <circle className="sf-them" cx="609.1" cy="300" r="25" />
          <text className="cs-num" x="609.1" y="300">
            B3
          </text>
          <circle className="sf-them" cx="609.1" cy="415.7" r="25" />
          <text className="cs-num" x="609.1" y="415.7">
            B2
          </text>
          <circle className="sf-them" cx="814.9" cy="184.3" r="25" />
          <text className="cs-num" x="814.9" y="184.3">
            B5
          </text>
          <circle className="sf-them" cx="814.9" cy="300" r="25" />
          <text className="cs-num" x="814.9" y="300">
            B6
          </text>
          <circle className="sf-them" cx="986.3" cy="407.1" r="25" />
          <text className="cs-num" x="986.3" y="407.1">
            SV
          </text>
          <rect className="cs-sel" x="324.4" y="420.3" width="68" height="68" rx="3" />
          <circle className="cs-us" cx="358.4" cy="454.3" r="25" />
          <text className="cs-num" x="358.4" y="454.3">
            7
          </text>
          <circle className="cs-us" cx="262" cy="300" r="25" />
          <text className="cs-num" x="262" y="300">
            9
          </text>
          <circle className="cs-us" cx="281.3" cy="176.6" r="25" />
          <text className="cs-num" x="281.3" y="176.6">
            5
          </text>
          <circle className="cs-us" cx="358.4" cy="222.9" r="25" />
          <text className="cs-num" x="358.4" y="222.9">
            14
          </text>
          <circle className="cs-us" cx="474.1" cy="300" r="25" />
          <text className="cs-num" x="474.1" y="300">
            11
          </text>
          <circle className="cs-us" cx="300.6" cy="415.7" r="25" />
          <text className="cs-num" x="300.6" y="415.7">
            3
          </text>
          <Pill x={382} y={488.6}>
            {p[0]}
          </Pill>
        </>
      ),
      runs: (_p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mw25`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-w" d="M0 0L10 5L0 10z" />
            </marker>
            <marker
              id={`${u}-ma26`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-a" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <g className="cs-ghost">
            <circle className="cs-us" cx="358.4" cy="454.3" r="25" />
            <text className="cs-num" x="358.4" y="454.3">
              7
            </text>
          </g>
          <circle className="cs-ball" cx="964.9" cy="390" r="11" />
          <path
            className="cs-pass"
            d="M969.1 398.6 Q617.7 150 300.6 201.4"
            markerEnd={`url(#${u}-mw25)`}
          />
          <path
            className="cs-run"
            d="M358.4 432.9 Q463.4 432.9 493.4 355.7"
            markerEnd={`url(#${u}-ma26)`}
          />
          <path
            className="cs-pass"
            d="M292 210 Q360.6 338.6 484.9 330"
            markerEnd={`url(#${u}-mw25)`}
          />
          <circle className="cs-sb" cx="660.6" cy="201.4" r="17" />
          <text className="cs-sbt" x="660.6" y="201.4">
            1
          </text>
          <circle className="cs-sb" cx="454.9" cy="428.6" r="17" />
          <text className="cs-sbt" x="454.9" y="428.6">
            2
          </text>
          <circle className="cs-sb" cx="369.1" cy="304.3" r="17" />
          <text className="cs-sbt" x="369.1" y="304.3">
            3
          </text>
        </>
      ),
      setPieces: (p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-ma29`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-a" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <g className="cs-ghost">
            <circle className="cs-us" cx="358.4" cy="222.9" r="25" />
            <text className="cs-num" x="358.4" y="222.9">
              14
            </text>
          </g>
          <g className="cs-ghost">
            <circle className="cs-us" cx="474.1" cy="300" r="25" />
            <text className="cs-num" x="474.1" y="300">
              11
            </text>
          </g>
          <g className="cs-ghost">
            <circle className="cs-us" cx="300.6" cy="415.7" r="25" />
            <text className="cs-num" x="300.6" y="415.7">
              3
            </text>
          </g>
          <path
            className="cs-run"
            d="M358.4 210 Q446.3 141.4 502 162.9"
            markerEnd={`url(#${u}-ma29)`}
          />
          <path className="cs-run" d="M463.4 317.1 L506.3 338.6" markerEnd={`url(#${u}-ma29)`} />
          <path
            className="cs-run"
            d="M300.6 432.9 Q420.6 501.4 497.7 462.9"
            markerEnd={`url(#${u}-ma29)`}
          />
          <circle className="cs-sb" cx="429.1" cy="128.6" r="17" />
          <text className="cs-sbt" x="429.1" y="128.6">
            1
          </text>
          <circle className="cs-sb" cx="514.9" cy="287.1" r="17" />
          <text className="cs-sbt" x="514.9" y="287.1">
            2
          </text>
          <circle className="cs-sb" cx="429.1" cy="510" r="17" />
          <text className="cs-sbt" x="429.1" y="510">
            3
          </text>
          <Pill x={163.4} y={25.7}>
            {p[0]}
          </Pill>
        </>
      ),
      comments: (p, _u) => (
        <>
          <path className="cx-pin" d="M262 300 l-12.6 -22.5 a18 18 0 1 1 25.2 0 z" />
          <text className="cx-pint" x="262" y="264.9">
            1
          </text>
          <path className="cx-pin" d="M493.4 355.7 l-12.6 -22.5 a18 18 0 1 1 25.2 0 z" />
          <text className="cx-pint" x="493.4" y="320.6">
            2
          </text>
          <Pill x={163.4} y={334.3}>
            {p[0]}
          </Pill>
          <Pill x={514.9} y={381.4}>
            {p[1]}
          </Pill>
        </>
      ),
      ai: (p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mv36`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-v" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <circle className="csl-dft" cx="274.9" cy="210" r="25" />
          <text className="csl-dftt" x="274.9" y="210">
            1
          </text>
          <circle className="csl-dft" cx="274.9" cy="390" r="25" />
          <text className="csl-dftt" x="274.9" y="390">
            2
          </text>
          <circle className="csl-dft" cx="403.4" cy="300" r="25" />
          <text className="csl-dftt" x="403.4" y="300">
            3
          </text>
          <path className="csl-dpass" d="M287.7 231.4 L386.3 282.9" markerEnd={`url(#${u}-mv36)`} />
          <Pill x={163.4} y={510} draft>
            {p[0]}
          </Pill>
        </>
      ),
    },
  },
  football: {
    viewBox: "0 0 1064 600",
    ghost: (
      <>
        <rect className="cs-line" x="97.2" y="26.0" width="869.7" height="548.0" />
        <path className="cs-line" d="M532.0 26.0 L532.0 574.0" />
        <rect className="cs-line" x="97.2" y="121.3" width="154.9" height="357.4" />
        <rect className="cs-line" x="812.0" y="121.3" width="154.9" height="357.4" />
        <rect className="cs-line" x="97.2" y="228.5" width="47.7" height="143.0" />
        <rect className="cs-line" x="919.2" y="228.5" width="47.7" height="143.0" />
        <rect className="cs-goal" x="79.3" y="270.2" width="17.9" height="59.6" />
        <rect className="cs-goal" x="966.8" y="270.2" width="17.9" height="59.6" />
        <circle className="cs-line" cx="532.0" cy="300.0" r="76.2" />
        <circle className="cs-dot" cx="532.0" cy="300.0" r="2.5" />
        <circle className="cs-dot" cx="204.4" cy="300.0" r="2.5" />
        <circle className="cs-dot" cx="859.6" cy="300.0" r="2.5" />
      </>
    ),
    layers: {
      surface: (_p, _u) => (
        <>
          <g className="p-team">
            <rect className="cs-runoff" x="0" y="0" width="1064" height="600" />
            <rect className="cs-grass" x="97.2" y="26.0" width="869.7" height="548.0" />
            <rect className="cs-stripe" x="97.2" y="26.0" width="72.5" height="548.0" />
            <rect className="cs-stripe" x="242.1" y="26.0" width="72.5" height="548.0" />
            <rect className="cs-stripe" x="387.1" y="26.0" width="72.5" height="548.0" />
            <rect className="cs-stripe" x="532.0" y="26.0" width="72.5" height="548.0" />
            <rect className="cs-stripe" x="676.9" y="26.0" width="72.5" height="548.0" />
            <rect className="cs-stripe" x="821.9" y="26.0" width="72.5" height="548.0" />
            <rect className="cs-line" x="97.2" y="26.0" width="869.7" height="548.0" />
            <path className="cs-line" d="M532.0 26.0 L532.0 574.0" />
            <rect className="cs-line" x="97.2" y="121.3" width="154.9" height="357.4" />
            <rect className="cs-line" x="812.0" y="121.3" width="154.9" height="357.4" />
            <rect className="cs-line" x="97.2" y="228.5" width="47.7" height="143.0" />
            <rect className="cs-line" x="919.2" y="228.5" width="47.7" height="143.0" />
            <rect className="cs-goal" x="79.3" y="270.2" width="17.9" height="59.6" />
            <rect className="cs-goal" x="966.8" y="270.2" width="17.9" height="59.6" />
            <circle className="cs-line" cx="532.0" cy="300.0" r="76.2" />
            <circle className="cs-dot" cx="532.0" cy="300.0" r="2.5" />
            <circle className="cs-dot" cx="204.4" cy="300.0" r="2.5" />
            <circle className="cs-dot" cx="859.6" cy="300.0" r="2.5" />
          </g>
        </>
      ),
      zones: (p, _u) => (
        <>
          <g className="p-team">
            <rect className="cs-third" x="97.2" y="26" width="289.9" height="548" />
            <rect className="cs-third" x="676.9" y="26" width="290" height="548" />
            <rect className="cs-zone" x="353.3" y="121.3" width="357.4" height="357.4" />
            <path className="cs-cone" d="M353.3 110.1L362.3 128.0H344.3z" />
            <path className="cs-cone" d="M710.7 110.1L719.7 128.0H701.7z" />
            <path className="cs-cone" d="M353.3 467.5L362.3 485.4H344.3z" />
            <path className="cs-cone" d="M710.7 467.5L719.7 485.4H701.7z" />
            <path className="cs-dim" d="M353.3 500 V512 M710.7 500 V512 M353.3 506 H710.7" />
            <Pill x={470} y={516} mark>
              {p[0]}
            </Pill>
          </g>
        </>
      ),
      players: (p, _u) => (
        <>
          <g className="p-team">
            <circle className="cs-them" cx="406.9" cy="300.0" r="20.8" />
            <text className="cs-num" x="406.9" y="300.0">
              B1
            </text>
            <circle className="cs-them" cx="490.3" cy="157.1" r="20.8" />
            <text className="cs-num" x="490.3" y="157.1">
              B2
            </text>
            <circle className="cs-them" cx="490.3" cy="442.9" r="20.8" />
            <text className="cs-num" x="490.3" y="442.9">
              B3
            </text>
            <circle className="cs-them" cx="597.5" cy="311.9" r="20.8" />
            <text className="cs-num" x="597.5" y="311.9">
              B4
            </text>
            <circle className="cs-us" cx="454.6" cy="264.3" r="20.8" />
            <text className="cs-num" x="454.6" y="264.3">
              2
            </text>
            <rect className="cs-sel" x="436.1" y="311.3" width="60.8" height="60.8" rx="3" />
            <circle className="cs-us" cx="466.5" cy="341.7" r="20.8" />
            <text className="cs-num" x="466.5" y="341.7">
              4
            </text>
            <circle className="cs-us" cx="585.6" cy="192.8" r="20.8" />
            <text className="cs-num" x="585.6" y="192.8">
              6
            </text>
            <circle className="cs-us" cx="585.6" cy="395.3" r="20.8" />
            <text className="cs-num" x="585.6" y="395.3">
              8
            </text>
            <circle className="cs-ball" cx="426.0" cy="300.0" r="9.6" />
            <Pill x={392} y={384}>
              {p[0]}
            </Pill>
          </g>
        </>
      ),
      runs: (_p, u) => (
        <>
          <g className="p-team" />
          <g className="p-team">
            <defs>
              <marker
                id={`${u}-fb4w`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path className="cs-mk-w" d="M0 0L10 5L0 10z" />
              </marker>
              <marker
                id={`${u}-fb4a`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path className="cs-mk-a" d="M0 0L10 5L0 10z" />
              </marker>
            </defs>
            <g className="cs-ghost">
              <circle className="cs-us" cx="573.7" cy="216.6" r="20.8" />
              <text className="cs-num" x="573.7" y="216.6">
                2
              </text>
            </g>
            <g className="cs-ghost">
              <circle className="cs-us" cx="573.7" cy="383.4" r="20.8" />
              <text className="cs-num" x="573.7" y="383.4">
                4
              </text>
            </g>
            <g className="cs-ghost">
              <circle className="cs-us" cx="669.0" cy="169.0" r="20.8" />
              <text className="cs-num" x="669.0" y="169.0">
                6
              </text>
            </g>
            <g className="cs-ghost">
              <circle className="cs-us" cx="669.0" cy="431.0" r="20.8" />
              <text className="cs-num" x="669.0" y="431.0">
                8
              </text>
            </g>
            <path className="cs-pass" d="M609.4 300.0 L430.7 300.0" markerEnd={`url(#${u}-fb4w)`} />
            <g>
              <circle className="cs-sb" cx="526.0" cy="276.2" r="14.4" />
              <text className="cs-sbt" x="526.0" y="276.2">
                1
              </text>
            </g>
            <path className="cs-run" d="M561.8 226.1 L466.5 264.3" markerEnd={`url(#${u}-fb4a)`} />
            <path className="cs-run" d="M561.8 376.2 L478.4 341.7" markerEnd={`url(#${u}-fb4a)`} />
            <g>
              <circle className="cs-sb" cx="526.0" cy="210.7" r="14.4" />
              <text className="cs-sbt" x="526.0" y="210.7">
                2
              </text>
            </g>
            <path className="cs-pass" d="M454.6 282.1 L621.3 389.3" markerEnd={`url(#${u}-fb4w)`} />
            <g>
              <circle className="cs-sb" cx="555.8" cy="361.9" r="14.4" />
              <text className="cs-sbt" x="555.8" y="361.9">
                3
              </text>
            </g>
          </g>
        </>
      ),
      setPieces: (p, u) => (
        <>
          <g className="p-team">
            <defs>
              <marker
                id={`${u}-fb5w`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path className="cs-mk-w" d="M0 0L10 5L0 10z" />
              </marker>
              <marker
                id={`${u}-fb5a`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path className="cs-mk-a" d="M0 0L10 5L0 10z" />
              </marker>
            </defs>
            <circle className="cs-ball" cx="960" cy="34" r="9.6" />
            <path
              className="cs-pass"
              d="M954 40 C 930 140, 920 210, 930 262"
              markerEnd={`url(#${u}-fb5w)`}
            />
            <circle className="cs-us" cx="830" cy="196" r="20.8" />
            <text className="cs-num" x="830" y="196">
              6
            </text>
            <path className="cs-run" d="M852.4 192 L916 258" markerEnd={`url(#${u}-fb5a)`} />
            <g>
              <circle className="cs-sb" cx="879.0" cy="207.0" r="14.4" />
              <text className="cs-sbt" x="879.0" y="207.0">
                1
              </text>
            </g>
            <circle className="cs-us" cx="790" cy="330" r="20.8" />
            <text className="cs-num" x="790" y="330">
              9
            </text>
            <path className="cs-run" d="M812.4 326 L900 304" markerEnd={`url(#${u}-fb5a)`} />
            <g>
              <circle className="cs-sb" cx="851.0" cy="297.0" r="14.4" />
              <text className="cs-sbt" x="851.0" y="297.0">
                2
              </text>
            </g>
            <circle className="cs-us" cx="740" cy="440" r="20.8" />
            <text className="cs-num" x="740" y="440">
              4
            </text>
            <path className="cs-run" d="M762.4 436 L846 376" markerEnd={`url(#${u}-fb5a)`} />
            <g>
              <circle className="cs-sb" cx="799.0" cy="388.0" r="14.4" />
              <text className="cs-sbt" x="799.0" y="388.0">
                3
              </text>
            </g>
            <Pill x={720} y={516}>
              {p[0]}
            </Pill>
          </g>
        </>
      ),
      comments: (p, _u) => (
        <>
          <g className="p-team">
            <g>
              <circle className="cx-pin" cx="710.7" cy="100" r="20.8" />
              <text className="cx-pint" x="710.7" y="100">
                1
              </text>
            </g>
            <Pill x={740} y={88}>
              {p[0]}
            </Pill>
            <g>
              <circle className="cx-pin" cx="440" cy="356" r="20.8" />
              <text className="cx-pint" x="440" y="356">
                2
              </text>
            </g>
            <Pill x={150} y={420}>
              {p[1]}
            </Pill>
            <g>
              <circle className="cx-pin" cx="902" cy="302" r="20.8" />
              <text className="cx-pint" x="902" y="302">
                3
              </text>
            </g>
          </g>
        </>
      ),
      ai: (p, _u) => (
        <>
          <g className="p-team">
            <rect
              x="548"
              y="40"
              width="404"
              height="520"
              rx="10"
              style={{
                fill: "color-mix(in oklab,var(--volt) 9%,transparent)",
                stroke: "var(--volt)",
                strokeWidth: "2",
                strokeDasharray: "9 7",
              }}
            />
            <rect
              className="cs-goal"
              x="938"
              y="160"
              width="14"
              height="40"
              style={{ stroke: "var(--volt)" }}
            />
            <rect
              className="cs-goal"
              x="938"
              y="400"
              width="14"
              height="40"
              style={{ stroke: "var(--volt)" }}
            />
            <rect
              className="cs-goal"
              x="548"
              y="160"
              width="14"
              height="40"
              style={{ stroke: "var(--volt)" }}
            />
            <rect
              className="cs-goal"
              x="548"
              y="400"
              width="14"
              height="40"
              style={{ stroke: "var(--volt)" }}
            />
            <circle className="cs-dring" cx="640" cy="170" r="22.4" />
            <circle className="cs-dring" cx="640" cy="430" r="22.4" />
            <circle className="cs-dring" cx="720" cy="300" r="22.4" />
            <circle className="cs-dring" cx="820" cy="200" r="22.4" />
            <circle className="cs-dring" cx="820" cy="400" r="22.4" />
            <circle className="cs-dring" cx="880" cy="300" r="22.4" />
            <Pill x={590} y={500} mark>
              {p[0]}
            </Pill>
          </g>
        </>
      ),
    },
  },
  handball: {
    viewBox: "0 0 1064 600",
    ghost: (
      <>
        <g className="s-hb">
          <path
            className="cs-line"
            d="M37.1 114.4 A148.5 148.5 0 0 1 185.6 262.9 L185.6 337.1 A148.5 148.5 0 0 1 37.1 485.6"
          />
          <path
            className="sf-dash"
            d="M37.1 40.2 A222.7 222.7 0 0 1 259.8 262.9 L259.8 337.1 A222.7 222.7 0 0 1 37.1 559.8"
          />
          <path className="cs-line" d="M210.3 287.6 L210.3 312.4" />
          <path className="cs-line" d="M136.1 296.3 L136.1 303.7" />
          <rect className="cs-goal" x="12.4" y="262.9" width="24.7" height="74.2" />
          <path
            className="cs-line"
            d="M1026.9 114.4 A148.5 148.5 0 0 0 878.4 262.9 L878.4 337.1 A148.5 148.5 0 0 0 1026.9 485.6"
          />
          <path
            className="sf-dash"
            d="M1026.9 40.2 A222.7 222.7 0 0 0 804.2 262.9 L804.2 337.1 A222.7 222.7 0 0 0 1026.9 559.8"
          />
          <path className="cs-line" d="M853.7 287.6 L853.7 312.4" />
          <path className="cs-line" d="M927.9 296.3 L927.9 303.7" />
          <rect className="cs-goal" x="1026.9" y="262.9" width="24.7" height="74.2" />
          <rect className="cs-line" x="37.1" y="52.6" width="989.8" height="494.9" />
          <path className="cs-line" d="M532 52.6 L532 547.4" />
        </g>
      </>
    ),
    layers: {
      surface: (_p, u) => (
        <>
          <g className="s-hb">
            <rect className="sf-out" x="0" y="0" width="1064" height="600" />
            <rect className="sf-in" x="37.1" y="52.6" width="989.8" height="494.9" />
            <clipPath id={`${u}-hc37`}>
              <rect x="37.1" y="52.6" width="989.8" height="494.9" />
            </clipPath>
            <path
              className="sf-key"
              d="M37.1 114.4 A148.5 148.5 0 0 1 185.6 262.9 L185.6 337.1 A148.5 148.5 0 0 1 37.1 485.6 Z"
            />
            <path
              className="cs-line"
              d="M37.1 114.4 A148.5 148.5 0 0 1 185.6 262.9 L185.6 337.1 A148.5 148.5 0 0 1 37.1 485.6"
            />
            <path
              className="sf-dash"
              clipPath={`url(#${u}-hc37)`}
              d="M37.1 40.2 A222.7 222.7 0 0 1 259.8 262.9 L259.8 337.1 A222.7 222.7 0 0 1 37.1 559.8"
            />
            <path className="cs-line" d="M210.3 287.6 L210.3 312.4" />
            <path className="cs-line" d="M136.1 296.3 L136.1 303.7" />
            <rect className="cs-goal" x="12.4" y="262.9" width="24.7" height="74.2" />
            <path
              className="sf-key"
              d="M1026.9 114.4 A148.5 148.5 0 0 0 878.4 262.9 L878.4 337.1 A148.5 148.5 0 0 0 1026.9 485.6 Z"
            />
            <path
              className="cs-line"
              d="M1026.9 114.4 A148.5 148.5 0 0 0 878.4 262.9 L878.4 337.1 A148.5 148.5 0 0 0 1026.9 485.6"
            />
            <path
              className="sf-dash"
              clipPath={`url(#${u}-hc37)`}
              d="M1026.9 40.2 A222.7 222.7 0 0 0 804.2 262.9 L804.2 337.1 A222.7 222.7 0 0 0 1026.9 559.8"
            />
            <path className="cs-line" d="M853.7 287.6 L853.7 312.4" />
            <path className="cs-line" d="M927.9 296.3 L927.9 303.7" />
            <rect className="cs-goal" x="1026.9" y="262.9" width="24.7" height="74.2" />
            <rect className="cs-line" x="37.1" y="52.6" width="989.8" height="494.9" />
            <path className="cs-line" d="M532 52.6 L532 547.4" />
          </g>
        </>
      ),
      zones: (p, _u) => (
        <>
          <path
            className="cs-zone"
            d="M1026.9 114.4 A148.5 148.5 0 0 0 878.4 262.9 L878.4 337.1 A148.5 148.5 0 0 0 1026.9 485.6 Z"
          />
          <rect className="cs-third" x="532" y="52.6" width="494.9" height="494.9" />
          <Pill x={581.5} y={77.3} k={1.5} mark>
            {p[0]}
          </Pill>
        </>
      ),
      players: (p, _u) => (
        <>
          <circle className="sf-them" cx="1004.6" cy="300" r="20" />
          <text className="cs-num" x="1004.6" y="300">
            GK
          </text>
          <circle className="sf-them" cx="789.3" cy="166.4" r="20" />
          <text className="cs-num" x="789.3" y="166.4">
            B2
          </text>
          <circle className="sf-them" cx="794.3" cy="433.6" r="20" />
          <text className="cs-num" x="794.3" y="433.6">
            B6
          </text>
          <circle className="sf-them" cx="754.7" cy="260.4" r="20" />
          <text className="cs-num" x="754.7" y="260.4">
            B3
          </text>
          <circle className="sf-them" cx="680.5" cy="364.3" r="20" />
          <text className="cs-num" x="680.5" y="364.3">
            B4
          </text>
          <rect className="cs-sel" x="829.6" y="271" width="58" height="58" rx="3" />
          <circle className="cs-us" cx="858.6" cy="300" r="20" />
          <text className="cs-num" x="858.6" y="300">
            9
          </text>
          <circle className="cs-us" cx="764.6" cy="215.9" r="20" />
          <text className="cs-num" x="764.6" y="215.9">
            4
          </text>
          <circle className="cs-us" cx="764.6" cy="384.1" r="20" />
          <text className="cs-num" x="764.6" y="384.1">
            6
          </text>
          <circle className="cs-us" cx="643.3" cy="300" r="20" />
          <text className="cs-num" x="643.3" y="300">
            2
          </text>
          <circle className="cs-us" cx="556.7" cy="151.5" r="20" />
          <text className="cs-num" x="556.7" y="151.5">
            11
          </text>
          <circle className="cs-us" cx="556.7" cy="448.5" r="20" />
          <text className="cs-num" x="556.7" y="448.5">
            8
          </text>
          <circle className="cs-ball" cx="875.9" cy="314.8" r="8.8" />
          <Pill x={655.7} y={488.1} k={1.5}>
            {p[0]}
          </Pill>
        </>
      ),
      runs: (_p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mw44`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-w" d="M0 0L10 5L0 10z" />
            </marker>
            <marker
              id={`${u}-ma45`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-a" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <path
            className="cs-pass csl-shot"
            d="M868.5 304.9 L1017 329.7"
            markerEnd={`url(#${u}-mw44)`}
          />
          <path
            className="cs-run"
            d="M764.6 374.2 Q819 394 868.5 364.3"
            markerEnd={`url(#${u}-ma45)`}
          />
          <path
            className="cs-run"
            d="M764.6 225.8 Q814.1 206 863.6 240.6"
            markerEnd={`url(#${u}-ma45)`}
          />
          <circle className="cs-sb" cx="927.9" cy="280.2" r="13.6" />
          <text className="cs-sbt" x="927.9" y="280.2">
            1
          </text>
          <circle className="cs-sb" cx="814.1" cy="413.8" r="13.6" />
          <text className="cs-sbt" x="814.1" y="413.8">
            2
          </text>
          <circle className="cs-sb" cx="814.1" cy="186.2" r="13.6" />
          <text className="cs-sbt" x="814.1" y="186.2">
            3
          </text>
        </>
      ),
      setPieces: (p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mw47`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-w" d="M0 0L10 5L0 10z" />
            </marker>
            <marker
              id={`${u}-ma48`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-a" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <g className="cs-ghost">
            <circle className="cs-us" cx="858.6" cy="300" r="20" />
            <text className="cs-num" x="858.6" y="300">
              9
            </text>
          </g>
          <g className="cs-ghost">
            <circle className="cs-us" cx="764.6" cy="215.9" r="20" />
            <text className="cs-num" x="764.6" y="215.9">
              4
            </text>
          </g>
          <g className="cs-ghost">
            <circle className="cs-us" cx="764.6" cy="384.1" r="20" />
            <text className="cs-num" x="764.6" y="384.1">
              6
            </text>
          </g>
          <g className="cs-ghost">
            <circle className="cs-us" cx="643.3" cy="300" r="20" />
            <text className="cs-num" x="643.3" y="300">
              2
            </text>
          </g>
          <path
            className="cs-pass csl-shot"
            d="M868.5 304.9 L1017 329.7"
            markerEnd={`url(#${u}-mw47)`}
          />
          <path
            className="cs-run"
            d="M764.6 374.2 Q819 394 873.5 364.3"
            markerEnd={`url(#${u}-ma48)`}
          />
          <path className="cs-run" d="M643.3 290.1 L433 290.1" markerEnd={`url(#${u}-ma48)`} />
          <circle className="cs-sb" cx="937.8" cy="275.3" r="13.6" />
          <text className="cs-sbt" x="937.8" y="275.3">
            1
          </text>
          <circle className="cs-sb" cx="819" cy="418.8" r="13.6" />
          <text className="cs-sbt" x="819" y="418.8">
            2
          </text>
          <circle className="cs-sb" cx="532" cy="260.4" r="13.6" />
          <text className="cs-sbt" x="532" y="260.4">
            3
          </text>
          <Pill x={581.5} y={77.3} k={1.5}>
            {p[0]}
          </Pill>
        </>
      ),
      comments: (p, _u) => (
        <>
          <path className="cx-pin" d="M858.6 300 l-10.1 -18 a14.4 14.4 0 1 1 20.2 0 z" />
          <text className="cx-pint" x="858.6" y="271.9">
            1
          </text>
          <path className="cx-pin" d="M764.6 384.1 l-10.1 -18 a14.4 14.4 0 1 1 20.2 0 z" />
          <text className="cx-pint" x="764.6" y="356.1">
            2
          </text>
          <Pill x={680.5} y={116.9} k={1.5}>
            {p[0]}
          </Pill>
          <Pill x={581.5} y={488.1} k={1.5}>
            {p[1]}
          </Pill>
        </>
      ),
      ai: (p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mv55`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-v" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <circle className="csl-dft" cx="779.4" cy="176.3" r="20" />
          <text className="csl-dftt" x="779.4" y="176.3">
            1
          </text>
          <circle className="csl-dft" cx="779.4" cy="423.7" r="20" />
          <text className="csl-dftt" x="779.4" y="423.7">
            2
          </text>
          <circle className="csl-dft" cx="705.2" cy="300" r="20" />
          <text className="csl-dftt" x="705.2" y="300">
            3
          </text>
          <path className="csl-dpass" d="M705.2 280.2 L581.5 201" markerEnd={`url(#${u}-mv55)`} />
          <Pill x={482.5} y={493} k={1.5} draft>
            {p[0]}
          </Pill>
        </>
      ),
    },
  },
  tennis: {
    viewBox: "0 0 1064 600",
    ghost: (
      <>
        <g className="s-tn">
          <rect className="cs-line" x="134" y="116.3" width="796.1" height="367.4" />
          <path className="cs-line" d="M134 162.2 L930 162.2" />
          <path className="cs-line" d="M134 437.8 L930 437.8" />
          <path className="cs-line" d="M317.7 162.2 L317.7 437.8" />
          <path className="cs-line" d="M746.3 162.2 L746.3 437.8" />
          <path className="cs-line" d="M317.7 300 L746.3 300" />
          <path className="cs-line" d="M134 300 L142.3 300" />
          <path className="cs-line" d="M921.7 300 L930 300" />
          <path className="sf-net" d="M532 86.2 L532 513.8" />
        </g>
      </>
    ),
    layers: {
      surface: (_p, _u) => (
        <>
          <g className="s-tn">
            <rect className="sf-out" x="0" y="0" width="1064" height="600" />
            <rect className="sf-in" x="134" y="116.3" width="796.1" height="367.4" />
            <rect className="cs-line" x="134" y="116.3" width="796.1" height="367.4" />
            <path className="cs-line" d="M134 162.2 L930 162.2" />
            <path className="cs-line" d="M134 437.8 L930 437.8" />
            <path className="cs-line" d="M317.7 162.2 L317.7 437.8" />
            <path className="cs-line" d="M746.3 162.2 L746.3 437.8" />
            <path className="cs-line" d="M317.7 300 L746.3 300" />
            <path className="cs-line" d="M134 300 L142.3 300" />
            <path className="cs-line" d="M921.7 300 L930 300" />
            <path className="sf-net" d="M532 86.2 L532 513.8" />
          </g>
        </>
      ),
      zones: (p, _u) => (
        <>
          <rect className="cs-zone" x="532" y="162.2" width="214.3" height="137.8" />
          <rect className="cs-third" x="656.4" y="236.9" width="89.9" height="63.1" />
          <Pill x={549.2} y={52.7} k={1.5} mark>
            {p[0]}
          </Pill>
        </>
      ),
      players: (p, _u) => (
        <>
          <circle className="cs-us" cx="120.6" cy="357.4" r="21" />
          <text className="cs-num" x="120.6" y="357.4">
            S
          </text>
          <rect className="cs-sel" x="392" y="196.8" width="60" height="60" rx="3" />
          <circle className="cs-us" cx="422" cy="226.8" r="21" />
          <text className="cs-num" x="422" y="226.8">
            N
          </text>
          <circle className="sf-them" cx="957.8" cy="216.8" r="21" />
          <text className="cs-num" x="957.8" y="216.8">
            R
          </text>
          <circle className="sf-them" cx="683.2" cy="377.5" r="21" />
          <text className="cs-num" x="683.2" y="377.5">
            P
          </text>
          <circle className="cs-ball" cx="130.6" cy="337.3" r="9.2" />
          <Pill x={301.4} y={52.7} k={1.5}>
            {p[0]}
          </Pill>
        </>
      ),
      runs: (_p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mw62`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-w" d="M0 0L10 5L0 10z" />
            </marker>
            <marker
              id={`${u}-ma63`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-a" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <g className="cs-ghost">
            <circle className="cs-us" cx="422" cy="226.8" r="21" />
            <text className="cs-num" x="422" y="226.8">
              N
            </text>
          </g>
          <path
            className="cs-pass"
            d="M140.7 344 Q435.4 277.1 716.7 270.4"
            markerEnd={`url(#${u}-mw62)`}
          />
          <path
            className="cs-pass"
            d="M937.7 230.2 Q669.8 330.6 435.4 350.7"
            markerEnd={`url(#${u}-mw62)`}
          />
          <path className="cs-run" d="M432 246.9 L465.5 327.3" markerEnd={`url(#${u}-ma63)`} />
          <path className="cs-pass" d="M475.6 337.3 L797.1 417.7" markerEnd={`url(#${u}-mw62)`} />
          <circle className="cs-sb" cx="435.4" cy="250.3" r="14.3" />
          <text className="cs-sbt" x="435.4" y="250.3">
            1
          </text>
          <circle className="cs-sb" cx="803.8" cy="310.5" r="14.3" />
          <text className="cs-sbt" x="803.8" y="310.5">
            2
          </text>
          <circle className="cs-sb" cx="381.8" cy="303.9" r="14.3" />
          <text className="cs-sbt" x="381.8" y="303.9">
            3
          </text>
        </>
      ),
      setPieces: (p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mw65`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-w" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <g className="cs-ghost">
            <circle className="cs-us" cx="120.6" cy="357.4" r="21" />
            <text className="cs-num" x="120.6" y="357.4">
              S
            </text>
          </g>
          <path
            className="cs-pass"
            d="M140.7 344 Q435.4 277.1 716.7 270.4"
            markerEnd={`url(#${u}-mw65)`}
          />
          <circle className="cs-sb" cx="535.9" cy="257" r="14.3" />
          <text className="cs-sbt" x="535.9" y="257">
            1
          </text>
          <Pill x={167.5} y={504.8} k={1.5}>
            {p[0]}
          </Pill>
        </>
      ),
      comments: (p, _u) => (
        <>
          <path className="cx-pin" d="M465.5 327.3 l-10.6 -18.9 a15.1 15.1 0 1 1 21.2 0 z" />
          <text className="cx-pint" x="465.5" y="297.8">
            1
          </text>
          <path className="cx-pin" d="M716.7 270.4 l-10.6 -18.9 a15.1 15.1 0 1 1 21.2 0 z" />
          <text className="cx-pint" x="716.7" y="240.9">
            2
          </text>
          <Pill x={489} y={344} k={1.5}>
            {p[0]}
          </Pill>
          <Pill x={743.5} y={287.1} k={1.5}>
            {p[1]}
          </Pill>
        </>
      ),
      ai: (p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mv73`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-v" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <circle className="csl-dft" cx="267.9" cy="216.8" r="21" />
          <text className="csl-dftt" x="267.9" y="216.8">
            1
          </text>
          <circle className="csl-dft" cx="267.9" cy="384.2" r="21" />
          <text className="csl-dftt" x="267.9" y="384.2">
            2
          </text>
          <path className="csl-dpass" d="M288 230.2 L422 230.2" markerEnd={`url(#${u}-mv73)`} />
          <Pill x={167.5} y={504.8} k={1.5} draft>
            {p[0]}
          </Pill>
        </>
      ),
    },
  },
  padel: {
    viewBox: "0 0 1064 600",
    ghost: (
      <>
        <g className="s-pd">
          <rect className="cs-line" x="70.5" y="69.2" width="923.1" height="461.5" />
          <path className="cs-line" d="M211.2 69.2 L211.2 530.8" />
          <path className="cs-line" d="M852.8 69.2 L852.8 530.8" />
          <path className="cs-line" d="M211.2 300 L852.8 300" />
          <path className="sf-net" d="M532 46.2 L532 553.8" />
          <path className="sf-glass" d="M70.5 53.1 L255.1 53.1" />
          <path className="sf-glass" d="M70.5 546.9 L255.1 546.9" />
          <path className="sf-glass" d="M808.9 53.1 L993.5 53.1" />
          <path className="sf-glass" d="M808.9 546.9 L993.5 546.9" />
          <path className="sf-glass" d="M54.3 53.1 L54.3 546.9" />
          <path className="sf-glass" d="M1009.7 53.1 L1009.7 546.9" />
          <path className="sf-mesh" d="M255.1 53.1 L808.9 53.1" />
          <path className="sf-mesh" d="M255.1 546.9 L808.9 546.9" />
        </g>
      </>
    ),
    layers: {
      surface: (_p, _u) => (
        <>
          <g className="s-pd">
            <rect className="sf-out" x="0" y="0" width="1064" height="600" />
            <rect className="sf-in" x="70.5" y="69.2" width="923.1" height="461.5" />
            <rect className="cs-line" x="70.5" y="69.2" width="923.1" height="461.5" />
            <path className="cs-line" d="M211.2 69.2 L211.2 530.8" />
            <path className="cs-line" d="M852.8 69.2 L852.8 530.8" />
            <path className="cs-line" d="M211.2 300 L852.8 300" />
            <path className="sf-net" d="M532 46.2 L532 553.8" />
            <path className="sf-glass" d="M70.5 53.1 L255.1 53.1" />
            <path className="sf-glass" d="M70.5 546.9 L255.1 546.9" />
            <path className="sf-glass" d="M808.9 53.1 L993.5 53.1" />
            <path className="sf-glass" d="M808.9 546.9 L993.5 546.9" />
            <path className="sf-glass" d="M54.3 53.1 L54.3 546.9" />
            <path className="sf-glass" d="M1009.7 53.1 L1009.7 546.9" />
            <path className="sf-mesh" d="M255.1 53.1 L808.9 53.1" />
            <path className="sf-mesh" d="M255.1 546.9 L808.9 546.9" />
          </g>
        </>
      ),
      zones: (p, _u) => (
        <>
          <rect className="cs-third" x="211.2" y="69.2" width="320.8" height="461.5" />
          <rect className="cs-zone" x="370.5" y="69.2" width="161.5" height="461.5" />
          <Pill x={375.1} y={558.5} mark>
            {p[0]}
          </Pill>
        </>
      ),
      players: (_p, _u) => (
        <>
          <circle className="cs-us" cx="439.7" cy="207.7" r="25" />
          <text className="cs-num" x="439.7" y="207.7">
            A
          </text>
          <circle className="cs-us" cx="439.7" cy="392.3" r="25" />
          <text className="cs-num" x="439.7" y="392.3">
            B
          </text>
          <circle className="sf-them" cx="882.8" cy="198.5" r="25" />
          <text className="cs-num" x="882.8" y="198.5">
            C
          </text>
          <circle className="sf-them" cx="882.8" cy="401.5" r="25" />
          <text className="cs-num" x="882.8" y="401.5">
            D
          </text>
          <circle className="cs-ball" cx="855.1" cy="180" r="11" />
        </>
      ),
      runs: (_p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mw80`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-w" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <path className="cs-pass" d="M458.2 216.9 L836.6 383.1" markerEnd={`url(#${u}-mw80)`} />
          <circle className="cs-sb" cx="642.8" cy="272.3" r="17" />
          <text className="cs-sbt" x="642.8" y="272.3">
            1
          </text>
        </>
      ),
      setPieces: (p, _u) => (
        <>
          <circle className="cs-sb" cx="162.8" cy="170.8" r="17" />
          <text className="cs-sbt" x="162.8" y="170.8">
            1
          </text>
          <Pill x={93.5} y={558.5}>
            {p[0]}
          </Pill>
        </>
      ),
      comments: (p, _u) => (
        <>
          <path className="cx-pin" d="M439.7 392.3 l-12.6 -22.5 a18 18 0 1 1 25.2 0 z" />
          <text className="cx-pint" x="439.7" y="357.2">
            1
          </text>
          <Pill x={467.4} y={420}>
            {p[0]}
          </Pill>
        </>
      ),
      ai: (p, u) => (
        <>
          <defs>
            <marker
              id={`${u}-mv91`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path className="cs-mk-v" d="M0 0L10 5L0 10z" />
            </marker>
          </defs>
          <circle className="csl-dft" cx="439.7" cy="207.7" r="25" />
          <text className="csl-dftt" x="439.7" y="207.7">
            A
          </text>
          <circle className="csl-dft" cx="439.7" cy="392.3" r="25" />
          <text className="csl-dftt" x="439.7" y="392.3">
            B
          </text>
          <circle className="csl-dft" cx="208.9" cy="392.3" r="25" />
          <text className="csl-dftt" x="208.9" y="392.3">
            A
          </text>
          <circle className="csl-dft" cx="292" cy="207.7" r="25" />
          <text className="csl-dftt" x="292" y="207.7">
            B
          </text>
          <path
            className="csl-dpass"
            d="M864.3 189.2 Q485.8 13.8 190.5 364.6"
            markerEnd={`url(#${u}-mv91)`}
          />
          <path className="csl-dpass" d="M421.2 235.4 L236.6 364.6" markerEnd={`url(#${u}-mv91)`} />
          <path className="csl-dpass" d="M421.2 373.8 L310.5 235.4" markerEnd={`url(#${u}-mv91)`} />
          <circle className="csl-dsb" cx="550.5" cy="106.2" r="17" />
          <text className="csl-dsbt" x="550.5" y="106.2">
            1
          </text>
          <circle className="csl-dsb" cx="301.2" cy="309.2" r="17" />
          <text className="csl-dsbt" x="301.2" y="309.2">
            2
          </text>
          <Pill x={568.9} y={558.5} draft>
            {p[0]}
          </Pill>
        </>
      ),
    },
  },
};

/** The plane size of a board at scale 1 (half its drawing), in stage pixels. */
export function planeOf(board: StudioBoardKey): { w: number; h: number } {
  const [, , w, h] = BOARDS[board].viewBox.split(" ").map(Number);
  return { w: (w ?? 1064) / 2, h: (h ?? 600) / 2 };
}

/** The drawing of one layer of a board; a lifted layer shows the surface's lines faintly under it. */
export function LayerArt({
  board,
  layer,
  uid,
  pills = [],
  lifted,
}: {
  board: StudioBoardKey;
  layer: StudioLayerKey;
  uid: string;
  pills?: Words;
  lifted?: boolean;
}) {
  const b = BOARDS[board];
  const draw = b.layers[layer];
  return (
    <svg
      aria-hidden="true"
      className={layer === "runs" ? "csl-art csl-art-runs" : "csl-art"}
      focusable="false"
      viewBox={b.viewBox}
    >
      {lifted && layer !== "surface" && b.ghost ? <g className="csl-ghl">{b.ghost}</g> : null}
      {draw ? draw(pills, uid) : null}
    </svg>
  );
}
