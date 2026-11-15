/**
 * The layer stack (boards LandCoachStudioLayers*): Coach Studio's board as seven planes of the same
 * 1064 × 600 board, lifted on `translateZ` inside one isometric group (orthographic: no perspective).
 *
 * Every stage is drawn at its board size (`Pose.w × Pose.h`) and scales with its column: the stage
 * keeps its aspect ratio (its box is reserved, nothing shifts) and is a size container, so every
 * length inside is written in `cqw` of the board size. Leader lines, numbers and labels are placed
 * from the same projection the browser applies to the planes, so they meet the planes' corners.
 *
 * A pose reads one number, `--p` (0 to 1), set in CSS: the hero's state chips (./hero-states) pick
 * 0 (apart), 0.5 (halfway) or 1 (flat on the editor, `settle`); a lifted plane stands at its lifted
 * place at 1. Transform and opacity only, so a later motion pass can drive `--p` with the scroll.
 */
import { EyeSlash } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

import type { StudioLayer, StudioLayerKey, StudioLayerWords } from "@/lib/marketing/content";

import { AiMark } from "../../brand/ai-mark";
import { LayerArt, Lines } from "./layers-art";

/** A plane at scale 1, in stage pixels (the board is drawn at half its 1064 × 600). */
const PW = 532;
const PH = 300;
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

/** The flat end of a stage whose editor frame sits `left` px in and `width` px wide (picture 16:10). */
export function settleOn(w: number, h: number, left: number, width: number) {
  const img = width * 0.625;
  // The editor picture's empty board: 3.89 % in, 11.11 % down, 73.89 % × 72.65 % of the picture;
  // the board (16:9) fills its width and sits in the middle of its height.
  return {
    settle: {
      x: left + width * (0.0389 + 0.7389 / 2),
      y: (h - img) / 2 + img * (0.1111 + 0.7265 / 2),
      ypx: 18,
      s: (width * 0.7389) / PW,
    } satisfies Settle,
    frame: { left, width, top: (h - img) / 2 },
  };
}

export interface StackProps {
  /** Unique on the page (arrow markers). */
  uid: string;
  pose: Pose;
  layers: readonly StudioLayer[];
  words?: StudioLayerWords;
  /** The lifted layer. */
  lift?: StudioLayerKey;
  /** Layers switched off (faint, dashed, named "Hidden"). */
  hidden?: readonly StudioLayerKey[];
  /** The lifted label's line, instead of the layer's note. */
  liftNote?: string;
  labels?: LabelMode;
  /** Names on the planes ("01 Pitch surface"). */
  tags?: boolean;
  /** Collapse into this flat pose as `--p` goes to 1 (the hero). */
  settle?: Settle;
  /** Drawn under the stack (the editor frame) and over it (the bracketed note). */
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
  pose,
  layers,
  words,
  lift,
  hidden = [],
  liftNote,
  labels = "none",
  tags,
  settle,
  under,
  over,
  label,
  className,
}: StackProps) {
  const { w, h } = pose;
  /** Board pixels → cqw of this stage. */
  const q = (n: number) => `${r1((n * 1000) / w) / 10}cqw`;
  const pctX = (n: number) => `${r1((n * 1000) / w) / 10}%`;
  const pctY = (n: number) => `${r1((n * 1000) / h) / 10}%`;
  const liftAt = lift ? layers.findIndex((l) => l.key === lift) : -1;
  const liftBy = pose.liftBy ?? 100;
  const zOf = (i: number) => i * pose.gap + (i === liftAt ? liftBy : 0);
  const isHidden = (k: StudioLayerKey) => hidden.includes(k);

  const iso = {
    "--ax": q(pose.cx),
    "--ay": q(pose.cy),
    "--bx": settle ? q(settle.x) : q(pose.cx),
    "--by": settle ? `calc(${q(settle.y)} + ${settle.ypx}px)` : q(pose.cy),
    "--rx": `${pose.rx}deg`,
    "--rz": `${pose.rz}deg`,
    "--rx2": settle ? "0deg" : `${pose.rx}deg`,
    "--rz2": settle ? "0deg" : `${pose.rz}deg`,
    "--s": pose.s,
    "--s2": settle ? r1(settle.s * 1000) / 1000 : pose.s,
  } as CSSProperties;

  const planes = layers.map((l, i) => {
    const z = zOf(i);
    // The hero falls flat (z → 0); a lifted plane rises from its place (z − lift → z).
    const style = {
      "--z0": settle ? q(z) : i === liftAt ? q(z - liftBy) : q(z),
      "--dz": settle ? q(-z) : i === liftAt ? q(liftBy) : "0cqw",
      insetInlineStart: q(-PW / 2),
      top: q(-PH / 2),
      width: q(PW),
      height: q(PH),
    } as CSSProperties;
    const kind = l.key === "surface" ? "csl-surf" : l.key === "ai" ? "csl-aip" : "csl-gl";
    return (
      <div
        key={l.key}
        className={cn("csl-pl", kind, i === liftAt && "csl-on", isHidden(l.key) && "csl-off")}
        style={style}
      >
        <LayerArt layer={l.key} pills={l.pills} uid={`${uid}-${l.key}`} />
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
  const lab = (x: number, y: number, width: number): CSSProperties => ({
    insetInlineStart: pctX(x),
    top: pctY(y),
    width: pctX(width),
    marginTop: q(-13),
  });

  layers.forEach((l, i) => {
    const z = zOf(i);
    const right = project(pose, PW / 2, PH / 2, z);
    const left = project(pose, -PW / 2, -PH / 2, z);
    const hot = i === liftAt;
    const off = isHidden(l.key);

    if (labels === "all") {
      const lx = 860 * (w / 1200);
      lines.push(
        <g key={l.key}>
          <path className="csl-ll" d={`M${r1(right.x)} ${r1(right.y)} H${r1(lx - 10)}`} />
          <circle className="csl-ld" cx={r1(right.x)} cy={r1(right.y)} r="3.5" />
        </g>,
      );
      marks.push(
        <span key={l.key} className="csl-lab" style={lab(lx, right.y, w - lx - 20)}>
          <b className="csl-n" style={{ fontSize: font(22) }}>
            {pad(i)}
          </b>
          <span className="flex flex-col gap-0.5">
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
      lines.push(<path key={l.key} className="csl-ll" d={`M${r1(left.x)} ${r1(left.y)} h-16`} />);
      marks.push(
        <span
          key={l.key}
          className="csl-num"
          style={{ insetInlineStart: pctX(left.x - 40), top: pctY(left.y), fontSize: font(15) }}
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
