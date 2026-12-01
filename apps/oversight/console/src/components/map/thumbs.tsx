import { ListCheck, MapPin as PlaceIcon } from "@gravity-ui/icons";
import type { ReactNode } from "react";

/*
 * The small pictures of the Layers panel (apps/academorix/help/src/internal/standards/ui.md "Choosing how something looks:
 * picture choices"): what a view or a figures layer draws on the map, and the mark a place or
 * marker layer puts there. Each is drawn from the theme tokens, so it follows light and dark;
 * figures use the data colour (`--brand-mark`), never the authority's accent. They are
 * decorative: the card or the row beside them carries the name. A map does not mirror, so
 * neither do these.
 */

const W = 96;
const H = 60;

export type ViewThumbKind = "pins" | "heat" | "coverage";
export type FigureThumbKind =
  | "none"
  | "overdue"
  | "expiries"
  | "incidents"
  | "safeguarding"
  | "participation"
  | "coverage"
  | "children";
export type LayerMarkKind =
  | "academies"
  | "branches"
  | "venues"
  | "offices"
  | "areas"
  | "zones"
  | "findings"
  | "corrective"
  | "inspections"
  | "cases";

/** The ground every thumbnail shares: water, land, a coast road and one area boundary. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden className="block h-auto w-full" focusable="false" viewBox={`0 0 ${W} ${H}`}>
      <rect className="fill-(--surface-tertiary)" height={H} width={W} />
      <path className="fill-surface-secondary" d="M0 14 C14 6 26 12 40 8 S70 2 96 10 V60 H0 Z" />
      <path
        className="fill-none stroke-separator"
        d="M0 34 C22 28 40 40 60 32 S84 30 96 36 M46 9 C44 24 52 40 48 60"
        strokeWidth={1}
      />
      {children}
    </svg>
  );
}

const circumference = (r: number) => 2 * Math.PI * r;

/** A group's ring: the count on a dark disc, the band mix round it. */
function BandRing({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const c = circumference(r);
  return (
    <g transform={`rotate(-90 ${cx} ${cy})`}>
      <circle className="fill-foreground" cx={cx} cy={cy} r={r - 1.5} />
      <circle className="fill-none stroke-success" cx={cx} cy={cy} r={r} strokeWidth={3} />
      <circle
        className="fill-none stroke-warning"
        cx={cx}
        cy={cy}
        r={r}
        strokeDasharray={`${c * 0.28} ${c}`}
        strokeDashoffset={-c * 0.55}
        strokeWidth={3}
      />
      <circle
        className="fill-none stroke-danger"
        cx={cx}
        cy={cy}
        r={r}
        strokeDasharray={`${c * 0.17} ${c}`}
        strokeDashoffset={-c * 0.83}
        strokeWidth={3}
      />
    </g>
  );
}

/** A ring that prints one figure and no band mix: a count by area or by office. */
function FigureRing({
  cx,
  cy,
  r,
  pill = false,
}: {
  cx: number;
  cy: number;
  r: number;
  /** A rate has a decimal, so its ring widens to a pill. */
  pill?: boolean;
}) {
  const w = pill ? r * 3.2 : r * 2;
  return (
    <g>
      <rect className="fill-muted" height={r * 2} rx={r} width={w} x={cx - w / 2} y={cy - r} />
      <rect
        className="fill-foreground"
        height={r * 2 - 4}
        rx={r - 2}
        width={w - 4}
        x={cx - w / 2 + 2}
        y={cy - r + 2}
      />
      <rect
        className="fill-background"
        height={1.6}
        rx={0.8}
        width={w - 9}
        x={cx - w / 2 + 4.5}
        y={cy - 0.8}
      />
    </g>
  );
}

/** A branch pin: a light disc with the dark edge and the band's shape inside. */
function BranchPin({
  cx,
  cy,
  shape,
}: {
  cx: number;
  cy: number;
  shape: "meets" | "improving" | "below";
}) {
  return (
    <g>
      <circle className="fill-overlay stroke-foreground" cx={cx} cy={cy} r={4.5} strokeWidth={1} />
      {shape === "meets" ? (
        <circle className="fill-success" cx={cx} cy={cy} r={2} />
      ) : shape === "improving" ? (
        <rect
          className="fill-warning"
          height={3.6}
          rx={0.6}
          width={3.6}
          x={cx - 1.8}
          y={cy - 1.8}
        />
      ) : (
        <rect
          className="fill-danger"
          height={3.2}
          rx={0.5}
          transform={`rotate(45 ${cx} ${cy})`}
          width={3.2}
          x={cx - 1.6}
          y={cy - 1.6}
        />
      )}
    </g>
  );
}

const hexagon = (cx: number, cy: number, r: number) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(" ");

const HEX_R = 7;
const HEX_DX = HEX_R * Math.sqrt(3);
const HEX_DY = HEX_R * 1.5;

/** A hexagon grid in the data colour: the stronger the fill, the higher the figure. */
function Hexagons({ cells }: { cells: readonly (readonly [number, number, number])[] }) {
  return (
    <g>
      {cells.map(([col, row, strength]) => {
        const cx = 16 + col * HEX_DX + (row % 2 ? HEX_DX / 2 : 0);
        const cy = 18 + row * HEX_DY;
        return (
          <polygon
            key={`${col}-${row}`}
            className="fill-(--brand-mark) stroke-surface-secondary"
            fillOpacity={strength}
            points={hexagon(cx, cy, HEX_R)}
            strokeWidth={1}
          />
        );
      })}
    </g>
  );
}

/** Where children take part: a few strong cells where the academies are. */
const PARTICIPATION_CELLS = [
  [1, 0, 0.3],
  [2, 0, 0.55],
  [3, 0, 0.3],
  [0, 1, 0.3],
  [1, 1, 0.8],
  [2, 1, 1],
  [3, 1, 0.55],
  [1, 2, 0.55],
  [2, 2, 0.8],
  [3, 2, 0.3],
  [4, 2, 0.15],
] as const;

/** Where children live: the whole ground is covered, evenly graded. */
const CHILDREN_CELLS = [
  [0, 0, 0.3],
  [1, 0, 0.45],
  [2, 0, 0.6],
  [3, 0, 0.45],
  [4, 0, 0.3],
  [0, 1, 0.45],
  [1, 1, 0.6],
  [2, 1, 0.8],
  [3, 1, 0.6],
  [4, 1, 0.3],
  [0, 2, 0.3],
  [1, 2, 0.45],
  [2, 2, 0.6],
  [3, 2, 0.45],
  [4, 2, 0.3],
] as const;

/** A venue with the ground a drive reaches round it. */
function Reach({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <g>
      <circle className="fill-(--brand-mark)" cx={cx} cy={cy} fillOpacity={0.14} r={r} />
      <circle
        className="fill-(--brand-mark) stroke-(--brand-mark)"
        cx={cx}
        cy={cy}
        fillOpacity={0.2}
        r={r * 0.6}
        strokeOpacity={0.6}
        strokeWidth={0.8}
      />
      <circle
        className="fill-foreground stroke-surface-secondary"
        cx={cx}
        cy={cy}
        r={2.4}
        strokeWidth={1}
      />
    </g>
  );
}

/** A place outside every venue's reach: the dashed square the map ranks. */
function Gap({ x, y }: { x: number; y: number }) {
  return (
    <rect
      className="fill-overlay stroke-foreground"
      height={9}
      rx={1.5}
      strokeDasharray="2.4 1.6"
      strokeWidth={1.4}
      width={9}
      x={x}
      y={y}
    />
  );
}

function PinsScene() {
  return (
    <>
      <BandRing cx={26} cy={30} r={9} />
      <BandRing cx={66} cy={24} r={7} />
      <BranchPin cx={46} cy={46} shape="meets" />
      <BranchPin cx={80} cy={44} shape="improving" />
      <BranchPin cx={60} cy={48} shape="below" />
    </>
  );
}

function CoverageScene() {
  return (
    <>
      <Reach cx={30} cy={32} r={17} />
      <Reach cx={58} cy={24} r={13} />
      <Gap x={76} y={40} />
    </>
  );
}

/** One of the map's three views, as the toolbar and the Layers panel offer them. */
export function ViewThumb({ kind }: { kind: ViewThumbKind }) {
  return (
    <Frame>
      {kind === "pins" ? (
        <PinsScene />
      ) : kind === "heat" ? (
        <Hexagons cells={PARTICIPATION_CELLS} />
      ) : (
        <CoverageScene />
      )}
    </Frame>
  );
}

/** One figures layer, drawn in the shape the map gives it. */
export function FigureThumb({ kind }: { kind: FigureThumbKind }) {
  return (
    <Frame>
      {kind === "none" ? (
        <>
          <BranchPin cx={24} cy={30} shape="meets" />
          <BranchPin cx={44} cy={22} shape="improving" />
          <BranchPin cx={58} cy={42} shape="meets" />
          <BranchPin cx={76} cy={28} shape="below" />
        </>
      ) : kind === "overdue" ? (
        <>
          <FigureRing cx={22} cy={30} r={8} />
          <FigureRing cx={48} cy={22} r={5.5} />
          <FigureRing cx={60} cy={44} r={6.5} />
          <FigureRing cx={80} cy={28} r={5} />
        </>
      ) : kind === "expiries" ? (
        <>
          <FigureRing cx={26} cy={38} r={6.5} />
          <FigureRing cx={52} cy={24} r={8} />
          <FigureRing cx={78} cy={40} r={5.5} />
          {/* The run of months a licence still has: what the count looks ahead over. */}
          <path
            className="fill-none stroke-warning"
            d="M10 54 H86"
            strokeDasharray="10 4"
            strokeLinecap="round"
            strokeWidth={2}
          />
        </>
      ) : kind === "incidents" ? (
        <>
          <FigureRing pill cx={24} cy={28} r={6} />
          <FigureRing pill cx={56} cy={20} r={5} />
          <FigureRing pill cx={64} cy={44} r={6} />
        </>
      ) : kind === "safeguarding" ? (
        <>
          <path
            className="fill-none stroke-foreground"
            d="M46 9 C44 24 52 40 48 60"
            strokeDasharray="3 2"
            strokeWidth={1.2}
          />
          <FigureRing cx={24} cy={34} r={10} />
          <FigureRing cx={72} cy={30} r={10} />
        </>
      ) : kind === "participation" ? (
        <Hexagons cells={PARTICIPATION_CELLS} />
      ) : kind === "coverage" ? (
        <CoverageScene />
      ) : (
        <Hexagons cells={CHILDREN_CELLS} />
      )}
    </Frame>
  );
}

/**
 * The mark a place or marker layer draws on the map, at the size of a row's icon. It is the
 * same shape, edge and fill the map uses (components/map/oversight-map.tsx), so the row is the
 * legend.
 */
export function LayerMark({ kind }: { kind: LayerMarkKind }) {
  return (
    <span aria-hidden className="grid size-5 shrink-0 place-items-center" dir="ltr">
      {kind === "academies" ? (
        <span
          className="grid size-4.5 place-items-center rounded-full"
          style={{
            background:
              "conic-gradient(var(--success) 0 55%, var(--warning) 0 83%, var(--danger) 0 100%)",
          }}
        >
          <span className="block size-2.5 rounded-full bg-foreground" />
        </span>
      ) : kind === "branches" ? (
        <span className="grid size-4 place-items-center rounded-full bg-overlay ring-[1.5px] ring-foreground">
          <span className="block size-2 rounded-full bg-success" />
        </span>
      ) : kind === "venues" ? (
        <span className="block size-2.5 rounded-full bg-foreground ring-2 ring-surface" />
      ) : kind === "offices" ? (
        <span className="grid size-4.5 place-items-center rounded-control bg-foreground text-background">
          <PlaceIcon className="size-3" />
        </span>
      ) : kind === "areas" ? (
        <span className="flex h-3 w-5 items-center justify-center rounded-mark border border-muted bg-overlay">
          <span className="block h-0.5 w-3 rounded-full bg-muted" />
        </span>
      ) : kind === "zones" ? (
        // Your own boundaries are drawn as a dashed outline with no fill.
        <span className="block h-3 w-5 rounded-mark border border-dashed border-foreground" />
      ) : kind === "inspections" ? (
        <span className="grid size-4.5 place-items-center rounded-control bg-overlay text-foreground ring-[1.5px] ring-foreground">
          <ListCheck className="size-3" />
        </span>
      ) : (
        // Findings, corrective actions and cases are counted in a line under each group.
        <span className="flex flex-col items-center gap-0.5">
          <span className="block size-2 rounded-full bg-muted" />
          <span className="block h-1 w-4.5 rounded-mark bg-muted" />
        </span>
      )}
    </span>
  );
}
