/**
 * Video analysis (`/pricing/add-ons/video-analysis`), boards LandAddOnVideoAnalysisP1 / P2 and the
 * three phone parts. Its own parts:
 *
 *   VideoHero    a Night pitch seen from above (landscape on a wide screen, upright on a phone). Four
 *                tracked dots, each tagged with its shirt number, run one play along trails that draw
 *                behind them; three anonymous opposing dots and the keeper move too and the ball goes
 *                carry, pass, run, shot. In the head-up panel the sprints, the distance and the top
 *                speed roll with the play and a bar fills; then three event chips pop in. Loops while
 *                the hero is on screen (`LoopStage` on the panel, scoped to the hero: pauses on hover,
 *                focus, a hidden tab), resting on its last frame between plays; the numbers roll
 *                once; one slow pulse on "Tracking".
 *   VideoCheck   a Night stage: the clip timeline (footage, shots, sprints, press), a Football /
 *                Basketball switch (the library Segment in `sport-card.tsx`, which holds the chosen sport) and the three approval steps.
 *                A picture that answers a press (ui.md "Frames", `kit/example-picture`): the switch
 *                changes the sport, a clip mark opens its detail in the card's drawer, the step's
 *                button shows the example note; local state only, back as drawn after 20 s untouched.
 *   VideoShare   the lime stage: Upload and Share side by side, each with a live console screen.
 *
 * The shared parts (needs, price by plan, questions, related, the closing band) are in `../shared`.
 * CSS: `src/styles/land/addons-sms-sender.css`, prefixed `.ao-va-`. Every hidden start state sits under
 * `:root[data-motion-ready]` and `:not([data-in])`; the plain CSS is the settled end state.
 *
 * The geometry of the two pitches (pixel coordinates of a 1440 x 920 and a 390 x 640 scene) is
 * drawing, not words: the shirt numbers and the event chips are described by the section's `alt`.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

import type {
  AoVideoCheckSection,
  AoVideoHeroSection,
  AoVideoMark,
  AoVideoShareSection,
  ProductShot,
} from "@/src/constants/marketing/content";

import { Eyebrow, Head, Title } from "#components/land/kit/base";
import { demoPeople } from "#components/land/kit/demo-people";
import { ExampleRow } from "#components/land/kit/example-controls";
import { PicturePress } from "#components/land/kit/example-picture";
import { LoopStage } from "#components/land/kit/loop-stage";
import { FitBox } from "#components/land/kit/fit-scale";
import { LandPerson } from "#components/land/kit/land-person";
import { Roll } from "#components/land/kit/motion";
import { Shot } from "#components/land/kit/shot";
import type { SectionProps } from "#components/land/sections/types";
import { AddOnHeroShell } from "../shared/hero";
import { VideoSportCard } from "./sport-card";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/* ─── icons (drawn marks, decorative) ───────────────────────────────────────────────────── */

const ICON = {
  sprint: <path d="M13 3L6 13h5l-1 8 7-10h-5z" />,
  shot: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  press: <path d="M6 7l5 5-5 5M13 7l5 5-5 5" />,
  footage: (
    <>
      <rect x="3" y="5" width="18" height="14" />
      <path d="M8 5v14M16 5v14M3 10h5M3 14h5M16 10h5M16 14h5" />
    </>
  ),
  football: (
    <>
      <rect x="3" y="5" width="18" height="14" />
      <path d="M12 5v14" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  basketball: (
    <>
      <rect x="3" y="5" width="18" height="14" />
      <path d="M12 5v14" />
      <path d="M3 9h3v6H3M21 9h-3v6h3" />
    </>
  ),
};

function Ic({ name }: { name: keyof typeof ICON }) {
  return (
    <svg
      aria-hidden="true"
      className="ic"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
    >
      {ICON[name]}
    </svg>
  );
}

/* ─── the pitch ─────────────────────────────────────────────────────────────────────────── */

const f = (n: number) => n.toFixed(2);

/** A pitch's lines: the same proportions at any size (the boards' pitch, 105 x 68 scaled). */
function Lines({ w, h, x = 0, y = 0 }: { w: number; h: number; x?: number; y?: number }) {
  const pa = { w: w * 0.1571, y: h * 0.2035, h: h * 0.5929 };
  const six = { w: w * 0.0524, y: h * 0.3653, h: h * 0.2694 };
  const r = h * 0.1345;
  const spot = w * 0.1048;
  const a0 = h * 0.3925;
  const a1 = h * 0.6075;
  return (
    <g className="ln">
      <rect height={f(h)} width={f(w)} x={f(x)} y={f(y)} />
      <path d={`M${f(x + w / 2)} ${f(y)}V${f(y + h)}`} />
      <circle cx={f(x + w / 2)} cy={f(y + h / 2)} r={f(r)} />
      <rect height={f(pa.h)} width={f(pa.w)} x={f(x)} y={f(y + pa.y)} />
      <rect height={f(six.h)} width={f(six.w)} x={f(x)} y={f(y + six.y)} />
      <path d={`M${f(x + pa.w)} ${f(y + a0)}A${f(r)} ${f(r)} 0 0 1 ${f(x + pa.w)} ${f(y + a1)}`} />
      <circle className="fillk" cx={f(x + spot)} cy={f(y + h / 2)} r="2" />
      <rect height={f(pa.h)} width={f(pa.w)} x={f(x + w - pa.w)} y={f(y + pa.y)} />
      <rect height={f(six.h)} width={f(six.w)} x={f(x + w - six.w)} y={f(y + six.y)} />
      <path
        d={`M${f(x + w - pa.w)} ${f(y + a0)}A${f(r)} ${f(r)} 0 0 0 ${f(x + w - pa.w)} ${f(y + a1)}`}
      />
      <circle className="fillk" cx={f(x + w - spot)} cy={f(y + h / 2)} r="2" />
      <circle className="fillk" cx={f(x + w / 2)} cy={f(y + h / 2)} r="2.4" />
    </g>
  );
}

/** Eight mown stripes under the lines. */
function Stripes({ w, h, x = 0, y = 0 }: { w: number; h: number; x?: number; y?: number }) {
  return (
    <>
      {Array.from({ length: 8 }, (_, i) => (
        <rect
          className="mow"
          height={f(h)}
          key={i}
          width={f(w / 15)}
          x={f(x + (w / 15) * 2 * i)}
          y={f(y)}
        />
      ))}
    </>
  );
}

type Who = "ball" | "p7" | "p9" | "p14" | "p3" | "o1" | "o2" | "o3" | "o4" | "gk";

interface Scene {
  /** Scene size in px (the unit of every coordinate below). */
  w: number;
  h: number;
  /** The four tracked players, the ball, four opposing dots, the keeper: SVG path data. */
  paths: Record<Who, string>;
  /** Where the three event chips sit (top-left corner). */
  events: Record<"sprint" | "shot" | "press", [number, number]>;
  pitch: ReactNode;
}

const WIDE: Scene = {
  w: 1440,
  h: 920,
  paths: {
    ball: "M752 684C830 676 905 630 962 592L1090 508C1160 512 1230 480 1290 470L1398 452",
    p7: "M740 690C830 690 905 636 962 592L986 574",
    p9: "M800 470C900 466 1010 498 1090 508C1160 512 1230 480 1290 470",
    p14: "M900 706C1000 704 1100 690 1182 648",
    p3: "M790 560C840 540 900 532 948 540",
    o1: "M1040 668C1015 645 992 618 976 600",
    o2: "M1190 560C1160 548 1130 535 1105 520",
    o3: "M1130 640C1160 632 1190 620 1215 600",
    o4: "M860 610C880 598 900 584 916 574",
    gk: "M1384 480L1384 452",
  },
  events: { sprint: [1226, 414], shot: [1318, 486], press: [1000, 626] },
  pitch: (
    <>
      <Stripes h={881} w={1360} x={40} y={19} />
      <Lines h={881} w={1360} x={40} y={19} />
    </>
  ),
};

const TALL: Scene = {
  w: 390,
  h: 640,
  paths: {
    ball: "M104 566C112 536 128 500 142 470L246 394C240 358 232 330 226 304L195 152",
    p7: "M98 570C108 540 126 500 142 470L152 454",
    p9: "M308 470C300 440 280 412 246 394C240 358 232 330 226 304",
    p14: "M70 480C80 440 100 400 128 372",
    p3: "M250 560C250 540 246 520 238 504",
    o1: "M190 540C176 520 160 500 150 484",
    o2: "M262 330C256 346 250 360 244 372",
    o3: "M120 330C130 340 138 350 148 358",
    o4: "M200 470C196 456 190 446 184 438",
    gk: "M180 156L212 156",
  },
  events: { sprint: [252, 258], shot: [226, 168], press: [170, 500] },
  pitch: (
    <g transform="translate(-117.8 1116) rotate(-90)">
      <Stripes h={625.6} w={966} />
      <Lines h={625.6} w={966} />
    </g>
  ),
};

const OWN = [
  ["p7", "7"],
  ["p9", "9"],
  ["p14", "14"],
  ["p3", "3"],
] as const;
const OPP = ["o1", "o2", "o3", "o4", "gk"] as const;
const TRAILS = ["ball", "p7", "p9", "p14", "p3"] as const;

function PitchScene({
  scene,
  kind,
  events,
}: {
  scene: Scene;
  kind: "wide" | "tall";
  events: AoVideoHeroSection["events"];
}) {
  return (
    <div
      className={cn("ao-va-scene", kind)}
      data-fit-in=""
      style={{ "--w": scene.w, "--h": scene.h } as Vars}
    >
      <svg
        className="ao-va-pitch"
        height={scene.h}
        viewBox={`0 0 ${scene.w} ${scene.h}`}
        width={scene.w}
      >
        {scene.pitch}
      </svg>
      <svg
        className="ao-va-trails"
        height={scene.h}
        viewBox={`0 0 ${scene.w} ${scene.h}`}
        width={scene.w}
      >
        {TRAILS.map((k) => (
          <path
            className={cn("ao-va-tr", k, k === "ball" ? "ball" : "own")}
            d={scene.paths[k]}
            fill="none"
            key={k}
            pathLength={1}
            strokeDasharray={1}
          />
        ))}
      </svg>
      <i className="ao-va-d ball" style={{ offsetPath: `path('${scene.paths.ball}')` }}>
        <u />
      </i>
      {OWN.map(([k, n]) => (
        <i
          className={cn("ao-va-d", k, "own")}
          key={k}
          style={{ offsetPath: `path('${scene.paths[k]}')` }}
        >
          <u />
          <b>{n}</b>
        </i>
      ))}
      {OPP.map((k) => (
        <i
          className={cn("ao-va-d", k, "opp")}
          key={k}
          style={{ offsetPath: `path('${scene.paths[k]}')` }}
        >
          <u />
        </i>
      ))}
      {events.map((e, i) => {
        const [x, y] = scene.events[e.kind];
        return (
          <span
            className={cn("ao-va-ev", `e${i + 1}`)}
            key={e.kind}
            // rtl-physical: event coordinates are the picture's own, the pitch does not mirror
            style={{ left: x, top: y } as CSSProperties}
          >
            <Ic name={e.kind} />
            {e.label}
          </span>
        );
      })}
    </div>
  );
}

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

export function VideoHero({ section: s, site }: SectionProps<AoVideoHeroSection>) {
  const h = s.hud;
  return (
    <AddOnHeroShell
      bg={
        <FitBox
          aria-label={s.alt}
          className="ao-va-stage"
          // the upright scene's `--k` (stage width / 390, at most 1.35) and the wide scene's cover
          // scale (`--shot-scale`), measured: Safari miscomputes their CSS forms
          fit={[
            { prop: "--k", w: TALL.w, max: 1.35 },
            { w: WIDE.w, h: WIDE.h },
          ]}
          role="img"
        >
          <div aria-hidden="true" className="contents">
            <span className="ao-va-glow" />
            <PitchScene events={s.events} kind="wide" scene={WIDE} />
            <PitchScene events={s.events} kind="tall" scene={TALL} />
            <span className="ao-va-scrim" />
          </div>
        </FitBox>
      }
      className="ao-va-hero ao-night dark"
      section={s}
      site={site}
    >
      <LoopStage className="ao-va-hud" data-motion="live" every={8000} scope=".ao-va-hero">
        <div className="ao-va-hud-h">
          <span className="ao-va-rec">
            <i />
            {h.label}
          </span>
          <span className="ld-chip">{h.tag}</span>
        </div>
        <p className="ao-va-hud-m">{h.match}</p>
        <div className="ao-va-hud-n">
          {h.stats.map((st) => (
            <span key={st.label}>
              <span className="ao-va-nn">
                <b>
                  <Roll delay={3500} value={st.value} />
                </b>
                {st.unit ? <u>{st.unit}</u> : null}
              </span>
              <small>{st.label}</small>
            </span>
          ))}
        </div>
        <span aria-hidden="true" className="ao-va-prog">
          <i />
        </span>
        <p className="ao-va-hud-f">{h.note}</p>
      </LoopStage>
    </AddOnHeroShell>
  );
}

/* ─── the clip timeline, the switch, the three steps ────────────────────────────────────── */

/** A clip mark on its lane: a press opens its detail (the lane, the time, approved or waiting). */
function Mark({
  m,
  lane,
  label,
  legend,
}: {
  m: AoVideoMark;
  lane: "shots" | "sprints" | "press";
  /** The lane's name. */
  label: string;
  legend: AoVideoCheckSection["card"]["legend"];
}) {
  const ok = m.state === "ok";
  return (
    <ExampleRow
      className={cn("ao-va-mk", ok ? "ok" : "tc", m.selected && "sel")}
      detail={
        <>
          <dl>
            <dt>{label}</dt>
            <dd>
              <span dir="ltr">{m.at}</span>
            </dd>
          </dl>
          <p className="inline-flex items-center gap-1.5">
            {ok ? <Check aria-hidden="true" /> : null}
            {ok ? legend.ok : legend.wait}
          </p>
        </>
      }
      style={{ "--at": `${m.pct}%` } as Vars}
      title={`${label} ${m.at}`}
    >
      <Ic name={lane === "shots" ? "shot" : lane === "sprints" ? "sprint" : "press"} />
      <span className="t">{m.at}</span>
    </ExampleRow>
  );
}

/** A footage strip: a loud and a quiet stretch of a match, drawn once (no words, no data). */
function Wave() {
  const bars = Array.from({ length: 160 }, (_, i) => {
    const v =
      0.34 +
      0.3 * Math.abs(Math.sin(i * 0.19 + 1)) +
      0.22 * Math.abs(Math.sin(i * 0.071 + 2)) +
      0.14 * Math.abs(Math.sin(i * 0.53));
    return Math.min(1, v) * 36;
  });
  return (
    <svg aria-hidden="true" className="ao-va-wave" preserveAspectRatio="none" viewBox="0 0 160 40">
      {bars.map((v, i) => (
        <rect height={f(v)} key={i} width="0.62" x={i} y={f(40 - v)} />
      ))}
    </svg>
  );
}

function Pitchmap({ kind }: { kind: "football" | "basketball" }) {
  return kind === "football" ? (
    <svg aria-hidden="true" className="ao-va-pitchmap pfb" viewBox="0 0 300 200">
      <g className="pl">
        <rect height="180" width="280" x="10" y="10" />
        <path d="M150 10V190" />
        <circle cx="150" cy="100" r="26" />
        <rect height="88" width="44" x="10" y="56" />
        <rect height="88" width="44" x="246" y="56" />
        <rect height="40" width="16" x="10" y="80" />
        <rect height="40" width="16" x="274" y="80" />
      </g>
      <path className="rt" d="M32 138C80 128 130 110 176 88S250 60 268 56" fill="none" />
      <circle className="s0" cx="32" cy="138" fill="none" r="5" />
      <circle className="dot" cx="268" cy="56" r="9" />
      <text textAnchor="middle" x="268" y="60">
        9
      </text>
    </svg>
  ) : (
    <svg aria-hidden="true" className="ao-va-pitchmap pbb" viewBox="0 0 300 200">
      <g className="pl">
        <rect height="180" width="280" x="10" y="10" />
        <path d="M150 10V190" />
        <circle cx="150" cy="100" r="22" />
        <rect height="76" width="52" x="10" y="62" />
        <rect height="76" width="52" x="238" y="62" />
        <path d="M62 62a38 38 0 0 1 0 76M238 62a38 38 0 0 0 0 76" />
        <circle cx="28" cy="100" r="5" />
        <circle cx="272" cy="100" r="5" />
      </g>
      <path className="rt" d="M40 150C90 140 120 110 170 96S240 80 262 100" fill="none" />
      <circle className="s0" cx="40" cy="150" fill="none" r="5" />
      <circle className="dot" cx="262" cy="100" r="9" />
      <text textAnchor="middle" x="262" y="104">
        9
      </text>
    </svg>
  );
}

type Step = AoVideoCheckSection["card"]["steps"][number];

function StepBlock({
  step: st,
  i,
  join,
  faceOf,
}: {
  step: Step;
  i: number;
  join: boolean;
  /** The coaches' demo ids, numbered over the whole flow. */
  faceOf: (name: string) => string;
}) {
  return (
    <>
      {join ? (
        <span className="ao-va-join">
          <i />
        </span>
      ) : null}
      <div className={cn("ao-va-step", i === 1 && "gate")}>
        <b className="ao-va-sn">{i + 1}</b>
        <b className="ao-va-st">
          <span className="fb">{st.title.football}</span>
          <span className="bb">{st.title.basketball}</span>
        </b>
        {st.found ? <span className="text-muted ao-va-sd">{st.found}</span> : null}
        {st.shirts ? (
          <span className="ao-va-shirts">
            {st.shirts.map((sh) => (
              <span className={cn("ao-va-sh", sh.state)} key={sh.n}>
                {sh.n}
              </span>
            ))}
          </span>
        ) : null}
        {st.shirtsNote ? <span className="text-muted ao-va-sd">{st.shirtsNote}</span> : null}
        {st.text ? <span className="text-muted ao-va-sd">{st.text}</span> : null}
        {st.coach ? (
          <span className="ao-va-coach">
            <LandPerson
              className="ao-va-av"
              decorative
              demoId={faceOf(st.coach.name)}
              name={st.coach.name}
            />
            <span>
              <b>{st.coach.name}</b>
              <small className="text-muted">{st.coach.role}</small>
            </span>
          </span>
        ) : null}
        {st.action ? <PicturePress className="ao-va-btn">{st.action}</PicturePress> : null}
        {st.card ? (
          <span className="ao-va-pc">
            <span className="ao-va-pc-h">
              <b>{st.card.title}</b>
              <span className="ao-va-pc-tag">{st.card.tag}</span>
            </span>
            {st.card.rows.map((r) => (
              <span className="ao-va-pc-r" key={r.label}>
                <span>{r.label}</span>
                <span>{r.value}</span>
              </span>
            ))}
          </span>
        ) : null}
        {st.foot ? <span className="text-muted ao-va-sd">{st.foot}</span> : null}
      </div>
    </>
  );
}

export function VideoCheck({ section: s }: SectionProps<AoVideoCheckSection>) {
  const id = `${s._key}-h`;
  const c = s.card;
  const sel = c.lanes.flatMap((l) => l.marks).find((m) => m.selected);
  const faceOf = demoPeople(
    "video-analysis",
    c.steps.map((x) => x.coach?.name),
  );
  return (
    <section aria-labelledby={id} className="ld-sec ao-va-tl" id={s.anchor ?? "check"}>
      <div className="ld-wrap">
        <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
        <VideoSportCard
          alt={c.alt}
          head={
            <span className="ao-va-card-t">
              <b>{c.title}</b>
              <span className="text-muted">{c.meta}</span>
            </span>
          }
          label={c.sportsLabel}
          sports={c.sports.map((sp) => ({ key: sp.key, tab: sp.tab, icon: <Ic name={sp.key} /> }))}
        >
          <div>
            <div className="contents">
              <div className="ao-va-tracks">
                {sel ? (
                  <div
                    aria-hidden="true"
                    className="ao-va-ph"
                    style={{ "--p": sel.pct / 100 } as Vars}
                  >
                    <b>{sel.at}</b>
                  </div>
                ) : null}
                <div aria-hidden="true" className="ao-va-lane ao-va-ruler">
                  <span className="ao-va-ln" />
                  <span className="ao-va-lt">
                    {c.ruler.map((r, i) => (
                      <i
                        className={cn(i === c.ruler.length - 1 ? "end" : i % 2 === 1 && "mid")}
                        key={r.label}
                        style={{ insetInlineStart: `${r.pct}%` }}
                      >
                        <b>{r.label}</b>
                      </i>
                    ))}
                  </span>
                </div>
                {c.lanes.map((lane) => (
                  <div
                    className={cn("ao-va-lane", lane.kind === "footage" && "ao-va-film")}
                    key={lane.label}
                  >
                    <span className="ao-va-ln">
                      <Ic
                        name={
                          lane.kind === "footage"
                            ? "footage"
                            : lane.kind === "shots"
                              ? "shot"
                              : lane.kind === "sprints"
                                ? "sprint"
                                : "press"
                        }
                      />
                      <span className="n">{lane.label}</span>
                    </span>
                    <span className="ao-va-lt">
                      {lane.kind === "footage" ? (
                        <span className="ao-va-strip">
                          <Wave />
                        </span>
                      ) : (
                        lane.marks.map((m) => (
                          <Mark
                            key={m.at}
                            label={lane.label}
                            lane={lane.kind as "shots"}
                            legend={c.legend}
                            m={m}
                          />
                        ))
                      )}
                    </span>
                  </div>
                ))}
              </div>
              <div className="ao-va-legend">
                <span className="ao-va-mk ok">
                  <Check aria-hidden="true" />
                  {c.legend.ok}
                </span>
                <span className="ao-va-mk tc">{c.legend.wait}</span>
              </div>
              <div className="ao-va-row">
                <div className="ao-va-sel">
                  <div className="ao-va-sel-h">
                    <b className="ao-va-sel-t">{c.selected.title}</b>
                    <span className="ao-va-sel-m text-muted">
                      <span className="fb">{c.selected.football}</span>
                      <span className="bb">{c.selected.basketball}</span>
                    </span>
                  </div>
                  <span className="ao-va-map">
                    <Pitchmap kind="football" />
                    <Pitchmap kind="basketball" />
                  </span>
                </div>
                <div className="ao-va-flow">
                  {c.steps.map((st, i) => (
                    <StepBlock faceOf={faceOf} i={i} join={i > 0} key={i} step={st} />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </VideoSportCard>
      </div>
    </section>
  );
}

/* ─── upload and share ──────────────────────────────────────────────────────────────────── */

export function VideoShare({ section: s }: SectionProps<AoVideoShareSection>) {
  return (
    <section
      aria-label={s.label}
      className="ao-va-volt"
      data-motion="mark"
      id={s.anchor ?? "share"}
    >
      <div className="ld-wrap ao-va-volt-g">
        {s.columns.map((col, k) => {
          const shot: ProductShot = { ...col.shot, frame: "detail", theme: "light" };
          return (
            <div className="ao-va-vcol" key={col.label}>
              <Eyebrow>{col.label}</Eyebrow>
              <Title id={`${s._key}-${k}`} mark={col.titleMark}>
                {col.title}
              </Title>
              <p className="ld-lead">{col.body}</p>
              <ul className="ld-checks ao-va-pts">
                {col.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              <Shot
                className="ao-va-shot wide"
                shot={shot}
                sizes="(max-width: 899px) 92vw, 640px"
              />
              {col.shot.phone ? (
                <Shot
                  className="ao-va-shot tall"
                  shot={{ ...shot, ...col.shot.phone }}
                  sizes="92vw"
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
