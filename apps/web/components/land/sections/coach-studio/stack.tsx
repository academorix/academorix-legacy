/**
 * The layer stack (boards LandCoachStudioLayers*): Coach Studio's board as seven planes of the same
 * surface (a sport's own board, ./layers-art), lifted on `translateZ` inside one isometric group
 * (orthographic: no perspective).
 *
 * Every stage is drawn at its board size (`Pose.w × Pose.h`) and scales with its column: the stage
 * keeps its aspect ratio (its box is reserved, nothing shifts) and is a size container, so every
 * length inside is written in `cqw` of the board size. Leader lines, numbers and labels are placed
 * from the same projection the browser applies to the planes, so they meet the planes' corners.
 *
 * A pose reads one number, `--p` (0 to 1), set in CSS: the hero holds 0 (apart; 1 is flat, `settle`)
 * and a lifted plane stands at its lifted place at 1. Transform and opacity only. Every plane, leader
 * line, label and number carries its layer's index as `--i`: the hero's scroll scrub
 * (`styles/land/coach-studio.css`, `./sport-switch`) reads it to lift the layers apart one by one and
 * bring each label in as its layer settles.
 */
import { EyeSlash } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

import type {
  StudioBoardKey,
  StudioLayer,
  StudioLayerKey,
  StudioLayerWords,
} from "@/lib/marketing/content";

import { AiMark } from "../../brand/ai-mark";
import { LayerArt, Lines, planeOf } from "./layers-art";

const RAD = Math.PI / 180;

/** Where and how the stack stands in a stage of `w × h` board pixels. */
export interface Pose {
  w: number;
  h: number;
  /** The stack's centre. */
  cx: number;
  cy: number;
  /** Tilt (degrees) and scale. */
  rx: number;
  rz: number;
  s: number;
  /** The gap between two planes, before scale. */
  gap: number;
  /** How far the lifted plane rises above its place, before scale. */
  liftBy?: number;
}

/** The flat end of the hero: the stack lying on the editor's empty board. */
export interface Settle {
  /** Centre: `x` and `y` in board pixels of the stage, plus `ypx` real pixels (half the frame's bar). */
  x: number;
  y: number;
  ypx: number;
  s: number;
}

/** Which marks stand beside the stack. */
export type LabelMode =
  /** Every layer named on a leader line at the end side (the desktop hero). */
  | "all"
  /** Numbers at the start side, the lifted layer named at the end side (desktop sections). */
  | "lift"
  /** Numbers only (the phone hero). */
  | "nums"
  /** Numbers, the lifted one at the end side (phone sections). */
  | "nums-lift"
  | "none";

const r1 = (n: number) => Math.round(n * 10) / 10;
const pad = (i: number) => String(i + 1).padStart(2, "0");

/** Where a point of the stack (centred plane coordinates, height `z`) lands on the stage. */
function project(p: Pose, x: number, y: number, z: number) {
  const a = p.rz * RAD;
  const b = p.rx * RAD;
  const sx = x * p.s;
  const sy = y * p.s;
  const sz = z * p.s;
  const x1 = sx * Math.cos(a) - sy * Math.sin(a);
  const y1 = sx * Math.sin(a) + sy * Math.cos(a);
  const y2 = y1 * Math.cos(b) - sz * Math.sin(b);
  return { x: p.cx + x1, y: p.cy + y2 };
}

/** The flat end of a stage: the board lying flat in its middle, `fill` of the stage's width. */
export function settleFlat(w: number, h: number, board: StudioBoardKey, fill = 0.7): Settle {
  const plane = planeOf(board);
  return { x: w / 2, y: h / 2, ypx: 0, s: Math.min((w * fill) / plane.w, (h * 0.8) / plane.h) };
}

export interface StackProps {
  /** Unique on the page (arrow markers). */
  uid: string;
  pose: Pose;
  /** The sport's drawing. */
  board: StudioBoardKey;
  layers: readonly StudioLayer[];
  words?: StudioLayerWords;
  /** The lifted layer. */
  lift?: StudioLayerKey;
  /**
   * The active layer, as the editor's Layers panel shows the one being worked on: lime edge and
   * fill, its plane tag on volt, its number and leader line in `mark` (ui.md "Layer stacks on a
   * Night band"). It stays in its place; nothing else dims.
   */
  active?: StudioLayerKey;
  /** Layers switched off (faint, dashed, named "Hidden"). */
  hidden?: readonly StudioLayerKey[];
  /** The lifted label's line, instead of the layer's note. */
  liftNote?: string;
  labels?: LabelMode;
  /** Names on the planes ("01 Pitch surface"). */
  tags?: boolean;
  /**
   * Right-to-left page: the callout column (names, numbers, leader lines) moves to the reading end,
   * the left, and the stack to the right. The scene is turned (never the art): the group's yaw
   * changes sign and its centre mirrors, so every court, pitch and plane tag is drawn as it is.
   * Only the hero's `labels` modes `all` and `nums` follow it.
   */
  mirror?: boolean;
  /** Collapse into this flat pose as `--p` goes to 1 (the hero). */
  settle?: Settle;
  /**
   * Close from `pose` into this one as `--p` goes from 0 to 1 (centre, tilt, scale and the gap
   * between planes): the layer story's "Together", closed up by the page's scroll (ui.md 5g.11
   * "Entrances and scroll-linked moves"). `--p` rests at 1, so without the scroll timeline, or under
   * reduced motion, the stack stands in this pose. Not with `settle` or `lift`.
   */
  to?: Pose;
  /** Drawn under the stack and over it (the editor bar). */
  under?: ReactNode;
  over?: ReactNode;
  /** Accessible description of the stack. */
  label: string;
  className?: string;
}

/**
 * One stage with the stack. The stage is decoration with a label: `role="img"` on the stack names
 * what it shows; the marks beside it repeat words the page says in text.
 */
export function Stack({
  uid,
  pose: given,
  mirror = false,
  board,
  layers,
  words,
  lift,
  active,
  hidden = [],
  liftNote,
  labels = "none",
  tags,
  settle: flatGiven,
  to,
  under,
  over,
  label,
  className,
}: StackProps) {
  const { w, h } = given;
  const pose: Pose = mirror ? { ...given, cx: w - given.cx, rz: -given.rz } : given;
  const settle = flatGiven && mirror ? { ...flatGiven, x: w - flatGiven.x } : flatGiven;
  const { w: PW, h: PH } = planeOf(board);
  /** Board pixels → cqw of this stage. */
  const q = (n: number) => `${r1((n * 1000) / w) / 10}cqw`;
  const pctX = (n: number) => `${r1((n * 1000) / w) / 10}%`;
  const pctY = (n: number) => `${r1((n * 1000) / h) / 10}%`;
  const liftAt = lift ? layers.findIndex((l) => l.key === lift) : -1;
  const liftBy = pose.liftBy ?? 100;
  const zOf = (i: number) => i * pose.gap + (i === liftAt ? liftBy : 0);
  const isHidden = (k: StudioLayerKey) => hidden.includes(k);

  // the pose `--p` = 1 stands in: the flat board (hero), the closed-up stack (`to`), or the pose itself
  const closed = settle ? null : (to ?? pose);
  const iso = {
    "--ax": q(pose.cx),
    "--ay": q(pose.cy),
    "--bx": settle ? q(settle.x) : q(closed?.cx ?? pose.cx),
    "--by": settle ? `calc(${q(settle.y)} + ${settle.ypx}px)` : q(closed?.cy ?? pose.cy),
    "--rx": `${pose.rx}deg`,
    "--rz": `${pose.rz}deg`,
    "--rx2": settle ? "0deg" : `${closed?.rx ?? pose.rx}deg`,
    "--rz2": settle ? "0deg" : `${closed?.rz ?? pose.rz}deg`,
    "--s": pose.s,
    "--s2": settle ? r1(settle.s * 1000) / 1000 : (closed?.s ?? pose.s),
  } as CSSProperties;
  /** How far plane `i` moves as `--p` goes to 1 when the stack closes up (`to`). */
  const closeBy = (i: number) => (to && !settle && liftAt < 0 ? i * (to.gap - pose.gap) : 0);

  const planes = layers.map((l, i) => {
    const z = zOf(i);
    // The hero falls flat (z → 0); a lifted plane rises from its place (z − lift → z).
    const style = {
      "--i": i,
      "--z0": settle ? q(z) : i === liftAt ? q(z - liftBy) : q(z),
      "--dz": settle ? q(-z) : i === liftAt ? q(liftBy) : q(closeBy(i)),
      insetInlineStart: q(-PW / 2),
      top: q(-PH / 2),
      width: q(PW),
      height: q(PH),
    } as CSSProperties;
    const kind = l.key === "surface" ? "csl-surf" : l.key === "ai" ? "csl-aip" : "csl-gl";
    return (
      <div
        key={l.key}
        className={cn(
          "csl-pl",
          kind,
          i === liftAt && "csl-on",
          l.key === active && i !== liftAt && "csl-act",
          isHidden(l.key) && "csl-off",
        )}
        style={style}
      >
        <LayerArt
          board={board}
          layer={l.key}
          lifted={i === liftAt}
          pills={l.pills}
          uid={`${uid}-${l.key}`}
        />
        {tags ? (
          <span className="csl-ptag" style={{ fontSize: q(14) }}>
            {pad(i)} {l.title}
          </span>
        ) : null}
      </div>
    );
  });

  /* ---- the marks beside the stack ---- */
  const lines: ReactNode[] = [];
  const marks: ReactNode[] = [];
  /** The lifted mark rises with its plane: it stands `drop` lower while `--p` is 0. */
  const drop = q(liftBy * pose.s * Math.sin(pose.rx * RAD));
  const font = (px: number) => `max(${Math.min(px, 11)}px, ${q(px)})`;

  const title = (l: StudioLayer) => (
    <b className="csl-t" style={{ fontSize: font(15) }}>
      {l.key === "ai" ? <AiMark className="size-[1.1em] text-(--ai-ink)" /> : null}
      {l.title}
    </b>
  );
  /** A label's first line sits on its leader line. */
  const lab = (x: number, y: number, width: number, i = 0): CSSProperties =>
    ({
      "--i": i,
      insetInlineStart: pctX(x),
      top: pctY(y),
      width: pctX(width),
      marginTop: q(-13),
    }) as CSSProperties;

  layers.forEach((l, i) => {
    const z = zOf(i);
    // The corners the callouts meet: mirrored, they are the same corners seen from the other side.
    const right = mirror ? project(pose, -PW / 2, PH / 2, z) : project(pose, PW / 2, PH / 2, z);
    const left = mirror ? project(pose, PW / 2, -PH / 2, z) : project(pose, -PW / 2, -PH / 2, z);
    const hot = i === liftAt;
    const off = isHidden(l.key);

    if (labels === "all") {
      const lx = 811.4 * (w / 1200);
      // Mirrored: the column stands at the left (20 to w - lx), its text right-aligned (rtl) with the
      // number at the stack's side, and the leader runs left from the corner to its edge.
      const edge = mirror ? w - lx + 10 : lx - 10;
      const on = l.key === active;
      lines.push(
        <g key={l.key} style={{ "--i": i } as CSSProperties}>
          <path
            className={cn("csl-ll", on && "csl-hot")}
            d={`M${r1(right.x)} ${r1(right.y)} H${r1(edge)}`}
          />
          <circle
            className={cn("csl-ld", on && "csl-hot")}
            cx={r1(right.x)}
            cy={r1(right.y)}
            r="3.5"
          />
        </g>,
      );
      marks.push(
        <span
          key={l.key}
          className={cn("csl-lab", mirror && "csl-end", on && "csl-hot")}
          style={lab(mirror ? 20 : lx, right.y, w - lx - 20, i)}
        >
          <b className="csl-n" style={{ fontSize: font(22) }}>
            {pad(i)}
          </b>
          <span
            className={cn("flex flex-col gap-0.5", mirror && "items-start text-start")}
            dir={mirror ? "rtl" : undefined}
          >
            {title(l)}
            <small style={{ fontSize: font(13) }}>{l.note}</small>
          </span>
        </span>,
      );
      return;
    }

    const numbers =
      labels === "nums" || labels === "nums-lift" || (labels === "lift" && !hidden.length);
    if (hot && (labels === "lift" || labels === "nums-lift")) {
      const phone = labels === "nums-lift";
      const end = right.x + (phone ? 10 : 4);
      marks.push(
        <span key={l.key} className="csl-rise" style={{ "--drop": drop } as CSSProperties}>
          <Lines h={h} w={w}>
            <path className="csl-ll csl-hot" d={`M${r1(right.x)} ${r1(right.y)} H${r1(end)}`} />
            <circle
              className="csl-ld csl-hot"
              cx={r1(right.x)}
              cy={r1(right.y)}
              r={phone ? 3 : 3.5}
            />
          </Lines>
          {phone ? (
            <span
              className="csl-num csl-hot"
              style={{ insetInlineStart: pctX(end + 4), top: pctY(right.y), fontSize: font(18) }}
            >
              {pad(i)}
            </span>
          ) : (
            <span className="csl-lab csl-hot" style={lab(right.x + 14, right.y, w - right.x - 22)}>
              <b className="csl-n" style={{ fontSize: font(22) }}>
                {pad(i)}
              </b>
              <span className="flex flex-col gap-0.5">
                {title(l)}
                <small style={{ fontSize: font(13) }}>{liftNote ?? l.note}</small>
                {words ? (
                  <span className="csl-lstate csl-on" style={{ fontSize: font(11.5) }}>
                    {words.lifted}
                  </span>
                ) : null}
              </span>
            </span>
          )}
        </span>,
      );
      return;
    }

    if (labels === "lift" && off && words) {
      // Hidden layers are named in turn on the start side, then the end side.
      const side = hidden.indexOf(l.key) % 2 === 0 ? "start" : "end";
      const at = side === "start" ? left : right;
      const tip = side === "start" ? at.x - 12 : at.x + 2;
      lines.push(
        <g key={l.key}>
          <path className="csl-ll" d={`M${r1(at.x)} ${r1(at.y)} H${r1(tip)}`} />
          <circle className="csl-ld" cx={r1(at.x)} cy={r1(at.y)} r="3.5" />
        </g>,
      );
      marks.push(
        <span
          key={l.key}
          className={cn("csl-lab csl-off", side === "start" && "csl-end")}
          style={side === "start" ? lab(6, at.y, at.x - 24) : lab(at.x + 12, at.y, w - at.x - 20)}
        >
          <b className="csl-n" style={{ fontSize: font(22) }}>
            {pad(i)}
          </b>
          <span className={cn("flex flex-col gap-0.5", side === "start" && "items-end text-end")}>
            {title(l)}
            <span className="csl-lstate" style={{ fontSize: font(11.5) }}>
              <EyeSlash aria-hidden="true" />
              {words.hidden}
            </span>
          </span>
        </span>,
      );
      return;
    }

    if (numbers) {
      lines.push(
        <path
          key={l.key}
          className="csl-ll"
          d={`M${r1(left.x)} ${r1(left.y)} h${mirror ? 16 : -16}`}
          style={{ "--i": i } as CSSProperties}
        />,
      );
      marks.push(
        <span
          key={l.key}
          className="csl-num"
          style={
            {
              "--i": i,
              insetInlineStart: pctX(mirror ? left.x + 18 : left.x - 40),
              top: pctY(left.y),
              fontSize: font(15),
            } as CSSProperties
          }
        >
          {pad(i)}
        </span>,
      );
    }
  });

  return (
    <div
      className={cn("csl-stage dark", lift && "csl-dim", className)}
      dir="ltr"
      style={{ aspectRatio: `${w} / ${h}`, maxWidth: w }}
    >
      <span aria-hidden="true" className="csl-hatch" />
      {under}
      <div aria-label={label} className="csl-stack" role="img">
        <div aria-hidden="true" className="csl-iso" style={iso}>
          {planes}
        </div>
      </div>
      <div aria-hidden="true" className="csl-marks">
        {lines.length ? (
          <Lines h={h} w={w}>
            {lines}
          </Lines>
        ) : null}
        {marks}
      </div>
      {over}
    </div>
  );
}
