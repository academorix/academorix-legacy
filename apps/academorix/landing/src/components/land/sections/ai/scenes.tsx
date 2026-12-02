"use client";

/**
 * The interface pieces drawn over the Field on the stage: lane names, chips, the draft card, the
 * Sidekick panel, the video frame and its boxes, the switches. Every step says the same in words in
 * its card, so a piece is a picture (`aria-hidden`), except the pieces that hold a control (`live`).
 * Pieces are real content with the fictional cast, never grey bars standing in for names.
 *
 * The stage answers a press (ui.md "Frames", inside the journey's `kit/example-picture` box): the
 * controls switches flip, the people segment and the Sidekick's two choices switch, and every other
 * button (Edit, Use, Send, Stop, Approve, Not now) shows the example note. A live piece that is not
 * shown is `inert`, so nothing faded out takes a press or the focus. Local state only, back as drawn
 * after 20 s untouched.
 *
 * Each piece lists the scenes it shows in (`on`) and fades in and out with them. Positions come
 * from the layout in `./formations.ts`, as logical offsets, so the picture mirrors in right to left.
 */
import { ArrowRight, CircleCheck, Lock } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Radio, RadioGroup, Switch } from "react-aria-components";

import type { AiSceneKey } from "@/src/constants/marketing/content/schema/land/ai.constant";

import { AiMark } from "../../brand/ai-mark";
import { ExampleChoice } from "../../kit/example-controls";
import { PicturePress, useExampleState } from "../../kit/example-picture";
import { ARCS, L, PLACES, TRACKS, landDots } from "./formations";

type Box = { x0: number; y0: number; x1: number; y1: number };

const pc = (v: number) => `${(v * 100).toFixed(2)}%`;
/** The order of a piece in its scene, for staggered motion (`--i` in ai.css). */
const nth = (i: number) => ({ "--i": i }) as CSSProperties;
/** A point on the stage, from the reading-start side. */
const at = (x: number, y: number): CSSProperties => ({ insetInlineStart: pc(x), top: pc(y) });
/** A box on the stage. */
/**
 * A place on the world map: physical, because geography does not mirror in Arabic (the canvas
 * draws the map pre-mirrored for the same reason, `formations.ts`). `centre` centres it on `x`.
 */
const onMap = (x: number, y: number, centre = false): CSSProperties => ({
  // rtl-physical: a map's west is on the left in every language
  left: pc(x),
  top: pc(y),
  translate: centre ? "-50% 0" : undefined,
});
const box = (b: Box): CSSProperties => ({
  insetInlineStart: pc(b.x0),
  top: pc(b.y0),
  width: pc(b.x1 - b.x0),
  height: pc(b.y1 - b.y0),
});

export interface SceneProps {
  scene: AiSceneKey;
  /** The stage words by key, numbers already filled. */
  t: (key: string) => string;
  /** The match photo, once the reader is near the vision chapter ("" before). */
  photoSrc: string;
  /** Called with the loaded match photo, so the bars can be drawn from it. */
  onPhoto?: (img: HTMLImageElement) => void;
}

function On({
  on,
  scene,
  style,
  className,
  live,
  children,
}: {
  on: readonly AiSceneKey[];
  scene: AiSceneKey;
  style?: CSSProperties;
  className?: string;
  /** The piece holds a control: read and reachable while shown, `inert` while not. */
  live?: boolean;
  children?: ReactNode;
}) {
  const shown = on.includes(scene);
  return (
    <div
      aria-hidden={live ? undefined : "true"}
      className={cn("aj-ov", className)}
      data-shown={shown ? "" : undefined}
      inert={live ? !shown : undefined}
      style={style}
    >
      {children}
    </div>
  );
}

/** A button of a piece: it keeps its look and answers a press with the example note. */
function Btn({
  className,
  label,
  children,
}: {
  className?: string;
  /** A name when the content says more than the button (a press that shows its done state). */
  label?: string;
  children: ReactNode;
}) {
  return (
    <PicturePress className={cn("aj-btn pointer-events-auto", className)} label={label}>
      {children}
    </PicturePress>
  );
}

/**
 * A switch of the controls scene that flips (React Aria `Switch`); its knob moves and its state word
 * follows, so the colour is never the only signal. Once flipped by hand it shows its state at once
 * (the scene's switch-on motion is for the drawn state only).
 */
function AiSwitch({
  label,
  first,
  onWord,
  offWord,
}: {
  label: string;
  first: boolean;
  onWord: string;
  offWord: string;
}) {
  const [on, setOn] = useExampleState(first);
  const [touched, setTouched] = useState(false);
  const still = touched ? { animation: "none" } : undefined;
  return (
    <>
      <Switch
        aria-label={label}
        className="ld-ex-press pointer-events-auto flex flex-none rounded-full"
        isSelected={on}
        onChange={(v) => {
          setTouched(true);
          setOn(v);
        }}
      >
        <span className="aj-switch" data-on={on ? "" : undefined} style={still}>
          <i style={still} />
        </span>
      </Switch>
      <span className="aj-muted aj-small">{on ? onWord : offWord}</span>
    </>
  );
}

/** The people scene's segment: a radio group whose chosen option is lifted and bold, as drawn. */
function AiSegment({
  label,
  options,
  first,
}: {
  label: string;
  options: readonly { id: string; label: string }[];
  first: string;
}) {
  const [value, setValue] = useExampleState(first);
  return (
    <RadioGroup
      aria-label={label}
      className="aj-seg pointer-events-auto"
      orientation="horizontal"
      value={value}
      onChange={setValue}
    >
      {options.map((o) => (
        <Radio
          key={o.id}
          className="ld-ex-opt flex-1 rounded-[8px] p-[0.45em] text-center text-[0.88em] data-selected:bg-(--surface) data-selected:font-semibold data-selected:[box-shadow:var(--overlay-shadow)]"
          value={o.id}
        >
          {o.label}
        </Radio>
      ))}
    </RadioGroup>
  );
}

function Mark({ className }: { className?: string }) {
  return <AiMark className={cn("aj-mark text-(--ai-ink)", className)} />;
}

const ENGINE: AiSceneKey[] = [
  "engine-in",
  "engine-asker",
  "engine-removed",
  "engine-gate",
  "engine-checks",
];

/* ----------------------------------------------------------------------------- the engine */

function Engine({ scene, t }: SceneProps) {
  const E = L.engine;
  const lanes = [
    "lane-sessions",
    "lane-attendance",
    "lane-assessments",
    "lane-billing",
    "lane-typed",
  ];
  const w = E.window;
  return (
    <>
      <On className="aj-chip aj-req" on={ENGINE} scene={scene} style={at(0.04, 0.035)}>
        <Mark />
        {t("req")}
      </On>
      {lanes.map((k, i) => (
        <On
          key={k}
          className="aj-label"
          on={["engine-in"]}
          scene={scene}
          style={at(E.laneX[0], E.lanes[i]! - 0.05)}
        >
          {t(k)}
        </On>
      ))}
      {["lane-safeguarding", "lane-medical"].map((k, i) => (
        <On
          key={k}
          className="aj-label aj-dim"
          on={["engine-in"]}
          scene={scene}
          style={at(E.laneX[0], E.locked[i]! - 0.05)}
        >
          {t(k)}
        </On>
      ))}
      <On className="aj-chip aj-never" on={["engine-in"]} scene={scene} style={at(0.62, 0.745)}>
        <Lock aria-hidden="true" />
        {t("never-read")}
      </On>
      <On className="aj-label" on={["engine-in"]} scene={scene} style={at(E.intakeX - 0.04, 0.64)}>
        {t("intake")}
      </On>

      <On
        className="aj-chip aj-strong"
        on={["engine-asker", "engine-removed"]}
        scene={scene}
        style={at(w.x0 + 0.03, w.y0 - 0.03)}
      >
        {t("asker")}
      </On>
      <On className="aj-label aj-dim" on={["engine-asker"]} scene={scene} style={at(0.04, 0.7)}>
        {t("outside")}
      </On>
      {[
        ["[email]", 0.3, E.lanes[1]!],
        ["[number]", 0.52, E.lanes[3]!],
        ["[iban]", 0.36, E.lanes[4]!],
      ].map(([text, x, y]) => (
        <On
          key={text as string}
          className="aj-chip aj-code"
          on={["engine-removed"]}
          scene={scene}
          style={at(x as number, (y as number) - 0.028)}
        >
          <span dir="ltr">{text as string}</span>
        </On>
      ))}
      <On
        className="aj-label aj-end"
        on={["engine-removed"]}
        scene={scene}
        style={{ insetInlineEnd: "3%", top: pc(E.tray.y0 - 0.12) }}
      >
        <strong>{t("tray")}</strong>
        <span>{t("tray-sub")}</span>
      </On>

      <On
        className="aj-switches"
        on={["engine-gate"]}
        scene={scene}
        style={at(E.gate.x - 0.15, 0.13)}
      >
        {["sw-platform", "sw-academy", "sw-feature"].map((k, i) => (
          <span key={k} className="aj-chip" style={nth(i)}>
            <i aria-hidden="true" className="aj-dot" />
            {t(k)}
          </span>
        ))}
      </On>
      <On
        className="aj-label"
        on={["engine-gate"]}
        scene={scene}
        style={at(0.66, E.gate.small - 0.065)}
      >
        {t("model-small")}
      </On>
      <On
        className="aj-label"
        on={["engine-gate"]}
        scene={scene}
        style={at(0.66, E.gate.main + 0.035)}
      >
        {t("model-main")}
      </On>
      <On className="aj-label" on={["engine-gate"]} scene={scene} style={at(E.gate.x - 0.15, 0.66)}>
        {t("limits")}
      </On>

      {["check-health", "check-ratings", "check-language"].map((k, i) => (
        <On
          key={k}
          className="aj-label aj-center"
          on={["engine-checks"]}
          scene={scene}
          style={{ ...at(E.checks[i]! - 0.1, 0.28), ...nth(i) }}
        >
          <span className="aj-post">{`0${i + 1}`}</span>
          {t(k)}
          <CircleCheck aria-hidden="true" className="aj-ok aj-check" />
        </On>
      ))}
      <On
        className="aj-chip"
        on={["engine-checks"]}
        scene={scene}
        style={at(E.checks[1]! - 0.2, 0.66)}
      >
        {t("held")}
      </On>

      <On live className="aj-card aj-draft" on={["engine-out"]} scene={scene} style={box(E.card)}>
        <div className="aj-card-head">
          <Mark />
          <strong>{t("card-title")}</strong>
          <span className="aj-muted">{t("card-meta")}</span>
        </div>
        <p>{t("card-l1")}</p>
        <p>{t("card-l2")}</p>
        <p>{t("card-l3")}</p>
        <p className="aj-draft-label">
          <Mark className="aj-mark-sm" />
          {t("card-label")}
        </p>
        <div className="aj-actions">
          <Btn>{t("card-edit")}</Btn>
          <Btn className="aj-btn-primary">{t("card-use")}</Btn>
        </div>
      </On>
    </>
  );
}

/* --------------------------------------------------------------------------- the assistant */

const ASSISTANT: AiSceneKey[] = [
  "assistant-brief",
  "assistant-attention",
  "assistant-prepared",
  "assistant-blocks",
];

function Assistant({ scene, t }: SceneProps) {
  const focus = (s: AiSceneKey) => (scene === s ? "" : undefined);
  const blocks = scene === "assistant-blocks";
  return (
    <On
      live
      className="aj-card aj-panel"
      on={ASSISTANT}
      scene={scene}
      style={box(L.assistant.panel)}
    >
      <div className="aj-card-head">
        <Mark />
        <strong>{t("sk-name")}</strong>
        <span className="aj-muted">{t("sk-hello")}</span>
      </div>
      <div className="aj-swap" data-alt={blocks ? "" : undefined}>
        <div className="aj-swap-a" inert={blocks}>
          <section className="aj-block" data-focus={focus("assistant-brief")}>
            <h4>{t("sk-today")}</h4>
            <ul>
              <li>{t("sk-s1")}</li>
              <li>{t("sk-s2")}</li>
              <li>{t("sk-s3")}</li>
              <li>{t("sk-s4")}</li>
            </ul>
          </section>
          <section className="aj-block" data-focus={focus("assistant-attention")}>
            <h4>{t("sk-needs")}</h4>
            <ul>
              <li>{t("sk-n1")}</li>
              <li>{t("sk-n2")}</li>
            </ul>
          </section>
          <section className="aj-block" data-focus={focus("assistant-prepared")}>
            <h4>{t("sk-p-title")}</h4>
            <p className="aj-draft-label">
              <Mark className="aj-mark-sm" />
              {t("sk-p-label")}
            </p>
            <div className="aj-actions">
              <Btn>{t("sk-p-edit")}</Btn>
              <Btn className="aj-btn-primary aj-press" label={t("sk-p-send")}>
                <span>{t("sk-p-send")}</span>
                <span>
                  <CircleCheck aria-hidden="true" />
                  {t("sk-sent")}
                </span>
              </Btn>
            </div>
          </section>
        </div>
        <div className="aj-swap-b" inert={!blocks}>
          <p className="aj-bubble">
            {t("sk-q")} <span className="aj-mention">{t("sk-mention")}</span>
          </p>
          <section className="aj-block" data-focus="">
            <p className="aj-kpi">
              <strong>{t("sk-kpi")}</strong>
              <span className="aj-muted">{t("sk-kpi-label")}</span>
            </p>
            <div className="aj-weeks">
              {[0.92, 0.84, 0.88, 0.8].map((v, i) => (
                <span key={i} style={{ inlineSize: pc(v) }} />
              ))}
            </div>
          </section>
          <p className="aj-muted aj-small">{t("sk-pick")}</p>
          <ExampleChoice
            className="aj-actions aj-start"
            label={t("sk-pick")}
            onClassName="aj-btn-on"
            optionClassName="aj-btn pointer-events-auto"
            options={[
              { id: "c1", content: t("sk-c1") },
              { id: "c2", content: t("sk-c2") },
            ]}
          />
          <p className="aj-composer">{t("sk-ask")}</p>
        </div>
      </div>
    </On>
  );
}

/* ------------------------------------------------------------------------------ the agents */

function Agents({ scene, t }: SceneProps) {
  const A = L.agents;
  const rows = ["ag-r1", "ag-r2", "ag-r3", "ag-r4", "ag-r5"];
  return (
    <>
      <On
        className="aj-label aj-strong-label"
        on={["agents-steps"]}
        scene={scene}
        style={at(A.spineX, 0.1)}
      >
        <Mark />
        {t("ag-title")}
      </On>
      {rows.map((k, i) => (
        <On
          key={k}
          className="aj-row"
          on={["agents-steps"]}
          scene={scene}
          style={{ ...at(A.spineX + 0.1, A.rows[i]! - 0.028), ...nth(i) }}
        >
          {i < 3 ? (
            <CircleCheck aria-hidden="true" className="aj-ok" />
          ) : i === 3 ? (
            <AiMark className="aj-mark text-(--ai-ink)" working />
          ) : (
            <i aria-hidden="true" className="aj-dot aj-dot-off" />
          )}
          <span className={i > 3 ? "aj-muted" : undefined}>{t(k)}</span>
        </On>
      ))}
      <On live on={["agents-steps"]} scene={scene} style={at(0.78, 0.84)}>
        <Btn className="aj-stop">{t("ag-stop")}</Btn>
      </On>

      <On className="aj-label" on={["agents-schedule"]} scene={scene} style={at(0.08, 0.1)}>
        {t("ag-tz")}
      </On>
      <On
        className="aj-label aj-center"
        on={["agents-schedule"]}
        scene={scene}
        style={at(A.at(8) - 0.13, A.axisY - 0.4)}
      >
        <strong dir="ltr">08:00</strong>
        <span>{t("ag-brief")}</span>
      </On>
      <On
        className="aj-label aj-center"
        on={["agents-schedule"]}
        scene={scene}
        style={at(A.at(19) - 0.13, A.axisY - 0.31)}
      >
        <strong dir="ltr">19:00</strong>
        <span>{t("ag-family")}</span>
      </On>
      {[0, 12, 24].map((h) => (
        <On
          key={h}
          className="aj-label aj-tick"
          on={["agents-schedule"]}
          scene={scene}
          style={at(A.at(h) - 0.03, A.axisY + 0.03)}
        >
          <span dir="ltr">{`${String(h).padStart(2, "0")}:00`}</span>
        </On>
      ))}
      <On className="aj-chip aj-push" on={["agents-schedule"]} scene={scene} style={at(0.08, 0.84)}>
        <Mark />
        {t("ag-push")}
      </On>

      <On
        live
        className="aj-card aj-approve"
        on={["agents-decision"]}
        scene={scene}
        style={box(A.card)}
      >
        <span className="aj-muted aj-small">{t("ag-wait")}</span>
        <strong>{t("ag-ask")}</strong>
        <div className="aj-actions">
          <Btn>{t("ag-not")}</Btn>
          <Btn className="aj-btn-primary aj-press" label={t("ag-approve")}>
            <span>{t("ag-approve")}</span>
            <span>
              <CircleCheck aria-hidden="true" />
              {t("ag-sent")}
            </span>
          </Btn>
        </div>
      </On>
      <On className="aj-never-list" on={["agents-decision"]} scene={scene} style={at(0.08, 0.5)}>
        <strong>{t("ag-never")}</strong>
        <ul>
          {["ag-n1", "ag-n2", "ag-n3", "ag-n4"].map((k, i) => (
            <li key={k} style={nth(i)}>
              <Lock aria-hidden="true" />
              {t(k)}
            </li>
          ))}
        </ul>
      </On>
      <On className="aj-log" on={["agents-decision"]} scene={scene} style={at(0.11, 0.75)}>
        <span>{t("ag-log1")}</span>
        <span>{t("ag-log2")}</span>
      </On>
    </>
  );
}

/* ------------------------------------------------------------------------------ the vision */

const FRAME: AiSceneKey[] = ["vision-detect", "vision-metrics", "vision-highlights"];

/**
 * The frame shows the pitch of `img-175` three times closer, scaled around this point (in % of the
 * photo), so the session fills it while every player stays far off and faceless (ACA-3126).
 */
const ZOOM = { scale: 3, x: 35.25, y: 33 } as const;
/** The scale each copy of the photo takes (the kept player's clip is mapped back with `unzoom`). */
const ZOOMED: CSSProperties = {
  transform: `scale(${ZOOM.scale})`,
  transformOrigin: `${ZOOM.x}% ${ZOOM.y}%`,
};
/** A point of the frame (in %, along one axis) on the unscaled photo: a clip is drawn there. */
const unzoom = (v: number, origin: number) => origin + (v - origin) / ZOOM.scale;
/** The photo is shown three times larger than the frame: ask for a source that stays sharp. */
const FRAME_SIZES = "(max-width: 1099px) 276vw, 1680px";

/** Player boxes on the frame, in % of the frame (who is visible where in the crop of `img-175`). */
const PLAYERS = [
  { k: "vis-b1", x: 16.2, y: 48.3, w: 3.2, h: 9, team: "bibs" },
  { k: "vis-b2", x: 3.9, y: 47.7, w: 3.2, h: 9.5, team: "navy" },
  { k: "vis-b3", x: 25.8, y: 46.3, w: 3.2, h: 8, team: "bibs" },
  { k: "vis-b4", x: 34.9, y: 43.8, w: 2.8, h: 7.2, team: "bibs" },
  { k: "vis-b5", x: 42.9, y: 46.5, w: 3.2, h: 9.5, team: "navy" },
] as const;

function Vision({ scene, t, photoSrc, onPhoto }: SceneProps) {
  const V = L.vision;
  const f = V.frame;
  const highlights = scene === "vision-highlights";
  const kept = PLAYERS[0];
  return (
    <>
      <On className="aj-frame" on={FRAME} scene={scene} style={box(f)}>
        {/* A picture inside a picture: the stage is aria-hidden, so no alt text is read. */}
        {photoSrc ? (
          <>
            <Image
              fill
              alt=""
              className="aj-photo"
              draggable={false}
              sizes={FRAME_SIZES}
              src={photoSrc}
              style={ZOOMED}
              onLoad={(e) => onPhoto?.(e.currentTarget)}
            />
            <Image
              fill
              alt=""
              className="aj-photo aj-blur"
              data-shown={highlights ? "" : undefined}
              draggable={false}
              sizes={FRAME_SIZES}
              src={photoSrc}
              style={ZOOMED}
            />
            <Image
              fill
              alt=""
              className="aj-photo aj-kept"
              data-shown={highlights ? "" : undefined}
              draggable={false}
              sizes={FRAME_SIZES}
              src={photoSrc}
              style={{
                ...ZOOMED,
                // The clip is drawn on the photo before it is scaled: the kept box, mapped back.
                clipPath: `inset(${unzoom(kept.y, ZOOM.y)}% ${100 - unzoom(kept.x + kept.w, ZOOM.x)}% ${100 - unzoom(kept.y + kept.h, ZOOM.y)}% ${unzoom(kept.x, ZOOM.x)}%)`,
              }}
            />
          </>
        ) : null}
        {PLAYERS.map((p, i) => (
          <span
            key={p.k}
            className="aj-box"
            data-kind={highlights ? (i === 0 ? "kept" : "blurred") : "track"}
            data-shown={
              scene === "vision-detect" ||
              (scene === "vision-metrics" && i < 3) ||
              (highlights && i === 0)
                ? ""
                : undefined
            }
            data-team={p.team}
            style={{
              insetInlineStart: `${p.x}%`,
              top: `${p.y}%`,
              width: `${p.w}%`,
              height: `${p.h}%`,
            }}
          >
            <b>{highlights && i === 0 ? t("vis-kept") : t(p.k)}</b>
          </span>
        ))}
        {TRACKS.map((pts, ti) =>
          pts.slice(0, -1).flatMap(([u0, v0], si) => {
            const [u1, v1] = pts[si + 1]!;
            return [0, 1, 2, 3, 4].map((k) => (
              <i
                key={`${ti}-${si}-${k}`}
                className="aj-trail"
                data-lead={ti === 1 ? "" : undefined}
                data-shown={scene === "vision-metrics" ? "" : undefined}
                style={{
                  insetInlineStart: `${(u0 + ((u1 - u0) * k) / 5) * 100}%`,
                  top: `${(v0 + ((v1 - v0) * k) / 5) * 100}%`,
                  transitionDelay: `calc(var(--aj-trail-base) + ${si * 5 + k} * var(--aj-trail-step))`,
                }}
              />
            ));
          }),
        )}
        <span
          className="aj-box aj-ball"
          data-shown={scene === "vision-detect" ? "" : undefined}
          style={{ insetInlineStart: "59.5%", top: "56%", width: "2.2%", height: "2.8%" }}
        >
          <b>{t("vis-ball")}</b>
        </span>
        <span
          className="aj-chip aj-onframe"
          data-shown={scene === "vision-detect" ? "" : undefined}
        >
          {t("vis-noface")}
        </span>
        <span className="aj-chip aj-onframe" data-shown={highlights ? "" : undefined}>
          {t("vis-blurred")}
        </span>
      </On>
      <On
        className="aj-label"
        on={["vision-detect"]}
        scene={scene}
        style={at(0.04, V.timelineY + 0.03)}
      >
        {t("vis-timeline")}
      </On>
      <On
        className="aj-playhead"
        on={["vision-detect", "vision-metrics", "vision-highlights"]}
        scene={scene}
        style={{
          top: pc(L.vision.timelineY - 0.03),
          height: "6%",
          insetInlineStart: "4%",
          width: "92%",
        }}
      >
        <i />
      </On>
      <On className="aj-metrics" on={["vision-metrics"]} scene={scene} style={at(0.04, 0.79)}>
        {[
          ["vis-m1", "0.92"],
          ["vis-m2", "0.88"],
          ["vis-m3", "0.74"],
        ].map(([k, c]) => (
          <span key={k} className="aj-chip">
            {t(k!)}
            <em dir="ltr">{c}</em>
          </span>
        ))}
        <span className="aj-chip aj-wait">{t("vis-waiting")}</span>
      </On>
      <On
        className="aj-label"
        on={["vision-highlights"]}
        scene={scene}
        style={at(0.04, V.timelineY + 0.03)}
      >
        {t("vis-clips")}
      </On>
      <On
        className="aj-label"
        on={["vision-highlights"]}
        scene={scene}
        style={at(0.04, V.timelineY + 0.1)}
      >
        {t("vis-approve")}
      </On>

      <On className="aj-label" on={["vision-suggest"]} scene={scene} style={at(0.08, 0.12)}>
        {t("vis-speed")}
      </On>
      {["vis-s1", "vis-s2", "vis-s3"].map((k, i) => (
        <On
          key={k}
          className="aj-label aj-row-label"
          on={["vision-suggest"]}
          scene={scene}
          style={at(0.08, V.speeds[i]! - 0.06)}
        >
          {t(k)}
        </On>
      ))}
      <On
        live
        className="aj-card aj-suggest"
        on={["vision-suggest"]}
        scene={scene}
        style={box({ x0: 0.08, y0: 0.56, x1: 0.92, y1: 0.9 })}
      >
        <span className="aj-muted aj-small">{t("vis-sug-title")}</span>
        <p className="aj-change">
          <span>{t("vis-pace")}</span>
          <strong dir="ltr">71</strong>
          {/* rtl-physical: the arrow points the way the reader reads */}
          <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
          <strong dir="ltr">73</strong>
        </p>
        <span className="aj-muted aj-small">{t("vis-src")}</span>
        <div className="aj-actions">
          <span className="aj-chip aj-wait">{t("vis-sug-wait")}</span>
          <Btn className="aj-btn-primary aj-press" label={t("vis-sug-approve")}>
            <span>{t("vis-sug-approve")}</span>
            <span>
              <CircleCheck aria-hidden="true" />
              {t("vis-sug-done")}
            </span>
          </Btn>
        </div>
      </On>
    </>
  );
}

/* ---------------------------------------------------------------------------- the controls */

function Controls({ scene, t }: SceneProps) {
  const C = L.controls;
  return (
    <>
      <On
        className="aj-label aj-strong-label"
        on={["controls-credits"]}
        scene={scene}
        style={at(0.08, 0.12)}
      >
        {t("ct-title")}
      </On>
      {["ct-p1", "ct-p2", "ct-p3", "ct-p4"].map((k, i) => (
        <On
          key={k}
          className={cn("aj-label aj-row-label", i === 1 && "aj-strong-label")}
          on={["controls-credits"]}
          scene={scene}
          style={at(0.08, C.plans[i]! - 0.022)}
        >
          {t(k)}
        </On>
      ))}
      <On
        className="aj-label"
        on={["controls-credits"]}
        scene={scene}
        style={at(0.08, C.meterY - 0.075)}
      >
        {t("ct-meter")}
      </On>
      <On
        className="aj-marker"
        on={["controls-credits"]}
        scene={scene}
        style={at(0.08 + 0.84 * 0.8, C.meterY - 0.035)}
      >
        <span>{t("ct-alert")}</span>
      </On>

      {["ct-s0", "ct-s1", "ct-s2", "ct-s3", "ct-s4", "ct-s5", "ct-s6"].map((k, i) => {
        const off = i === 4;
        return (
          <On
            key={k}
            live
            className={cn("aj-switch-row", i === 0 && "aj-master")}
            on={["controls-switches"]}
            scene={scene}
            style={{ ...at(0.2, C.switches[i]! - 0.032), insetInlineEnd: "6%", ...nth(i) }}
          >
            <span>{t(k)}</span>
            <AiSwitch first={!off} label={t(k)} offWord={t("ct-off")} onWord={t("ct-on")} />
          </On>
        );
      })}

      <On
        live
        className="aj-seg-wrap"
        on={["controls-people"]}
        scene={scene}
        style={{ ...at(0.06, 0.08), insetInlineEnd: "6%" }}
      >
        <span aria-hidden="true" className="aj-label aj-static">
          {t("ct-may")}
        </span>
        <AiSegment
          first="af"
          label={t("ct-may")}
          options={[
            { id: "ro", label: t("ct-ro") },
            { id: "af", label: t("ct-af") },
          ]}
        />
      </On>
      <On
        className="aj-label aj-strong-label"
        on={["controls-people"]}
        scene={scene}
        style={at(0.06, 0.33)}
      >
        {t("ct-log")}
      </On>
      {["ct-l1", "ct-l2", "ct-l3", "ct-l4", "ct-l5"].map((k, i) => (
        <On
          key={k}
          className="aj-label aj-log-line"
          on={["controls-people"]}
          scene={scene}
          style={{
            ...at(0.13, [0.44, 0.54, 0.64, 0.74, 0.84][i]! - 0.024),
            insetInlineEnd: "5%",
            ...nth(i),
          }}
        >
          {t(k)}
        </On>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------------------ the safety */

/** The middle of the arc to the US, where its words sit. */
const MID = { x: (PLACES.home.x + PLACES.us.x) / 2, y: (PLACES.home.y + PLACES.us.y) / 2 };

/**
 * The land as a faint dot map of the brand's slanted ticks, drawn on a canvas in the browser only
 * (about 3,000 ticks would weigh down the page's HTML, and a canvas is not a hand-drawn illustration).
 * Physical because geography does not mirror.
 */
function WorldDots() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const draw = () => {
      const size = Math.max(
        1,
        Math.round(cv.clientWidth * Math.min(2, window.devicePixelRatio || 1)),
      );
      cv.width = size;
      cv.height = size;
      const g = cv.getContext("2d");
      if (!g) return;
      g.clearRect(0, 0, size, size);
      g.strokeStyle = getComputedStyle(cv).color;
      g.lineWidth = Math.max(1, size * 0.0016);
      g.beginPath();
      for (const p of landDots()) {
        const x = p.x * size;
        const y = p.y * size;
        g.moveTo(x - size * 0.0016, y + size * 0.0009);
        g.lineTo(x + size * 0.0016, y - size * 0.0009);
      }
      g.stroke();
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(cv);
    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, []);
  return <canvas ref={ref} />;
}

function Safety({ scene, t }: SceneProps) {
  const S = L.safety;
  return (
    <>
      <On className="aj-map" on={["safety-where"]} scene={scene}>
        <WorldDots />
      </On>
      <On
        className="aj-label aj-strong-label"
        on={["safety-where"]}
        scene={scene}
        style={onMap(PLACES.home.x, S.namesY, true)}
      >
        {t("sf-store")}
      </On>
      <On
        className="aj-label"
        on={["safety-where"]}
        scene={scene}
        style={onMap(MID.x, MID.y - ARCS.us.out - 0.05, true)}
      >
        {t("sf-out")}
      </On>
      <On
        className="aj-label aj-dim"
        on={["safety-where"]}
        scene={scene}
        style={onMap(MID.x, MID.y - ARCS.us.back + 0.012, true)}
      >
        {t("sf-back")}
      </On>
      <On
        className="aj-away"
        on={["safety-where"]}
        scene={scene}
        style={onMap(PLACES.us.x + 0.04, S.namesY - 0.012, true)}
      >
        <strong>{t("sf-away")}</strong>
        <span className="aj-muted aj-small">{t("sf-exception")}</span>
        <span className="aj-muted aj-small">{t("sf-training")}</span>
      </On>

      {["sf-n1", "sf-n2", "sf-n3", "sf-n4", "sf-n5"].map((k, i) => (
        <On
          key={k}
          className="aj-label aj-dim"
          on={["safety-never"]}
          scene={scene}
          style={at(0.07, S.never[i]! - 0.052)}
        >
          {t(k)}
        </On>
      ))}
      {S.never.map((y, i) => (
        <On
          key={y}
          className="aj-chip aj-never"
          on={["safety-never"]}
          scene={scene}
          style={{ ...at(0.71, y - 0.026), ...nth(i) }}
        >
          <Lock aria-hidden="true" />
          {t("sf-never")}
        </On>
      ))}

      {["sf-k1", "sf-k2", "sf-k3", "sf-k4"].map((k, i) => (
        <On
          key={k}
          className="aj-label"
          on={["safety-kept"]}
          scene={scene}
          style={at(0.08, S.kept[i]! - 0.055)}
        >
          {t(k)}
        </On>
      ))}
    </>
  );
}

/** Every piece of every scene; each shows only in its own scenes. */
export function Scenes(props: SceneProps) {
  return (
    <>
      <Engine {...props} />
      <Assistant {...props} />
      <Agents {...props} />
      <Vision {...props} />
      <Controls {...props} />
      <Safety {...props} />
    </>
  );
}
