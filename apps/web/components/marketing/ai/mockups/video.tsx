import { Status } from "../../badge";
import { BasedOn, MockFrame, MockHeading } from "./parts";

const METRICS = [
  { label: "Stroke rate", value: "42", unit: "spm" },
  { label: "25 m split", value: "21.4", unit: "s" },
  { label: "Elbow at catch", value: "118", unit: "°" },
];

/** Highlight markers along the clip timeline (percent of clip length). */
const MARKS = [12, 38, 61, 84];

/**
 * Video analysis preview (later): an abstract figure over lane lines — never a photo of a
 * child — with pose points, a highlight timeline and swim metrics.
 */
export function VideoMockup() {
  return (
    <div
      aria-label="Illustrative video analysis: an abstract swimmer figure with pose points over lane lines, four highlight markers on a timeline, and metrics: stroke rate 42 per minute, 25 metre split 21.4 seconds, elbow angle 118 degrees. Consented athletes only."
      role="img"
    >
      <div aria-hidden className="flex flex-col">
        <MockFrame
          badge="Later"
          context="Swim squad · Leo · 50 m freestyle"
          icon="video"
          title="Video analysis"
        >
          <div className="dark relative aspect-video overflow-hidden rounded-(--radius) bg-background">
            {/* Lane lines */}
            <svg
              className="absolute inset-0 size-full"
              preserveAspectRatio="none"
              viewBox="0 0 320 180"
            >
              {[45, 90, 135].map((y) => (
                <line
                  key={y}
                  stroke="currentColor"
                  strokeDasharray="6 6"
                  strokeOpacity="0.18"
                  strokeWidth="2"
                  x1="0"
                  x2="320"
                  y1={y}
                  y2={y}
                  className="text-foreground"
                />
              ))}
            </svg>
            {/* Abstract pose skeleton */}
            <svg className="absolute inset-0 size-full text-mark" viewBox="0 0 320 180">
              <g fill="none" stroke="currentColor" strokeLinecap="square" strokeWidth="3">
                <polyline points="70,100 120,92 170,95 215,90" />
                <polyline points="120,92 150,70 190,62" />
                <polyline points="170,95 200,110 235,112" />
                <polyline points="70,100 45,108" />
              </g>
              <g fill="currentColor">
                {[
                  [215, 90],
                  [120, 92],
                  [170, 95],
                  [150, 70],
                  [190, 62],
                  [200, 110],
                  [235, 112],
                  [45, 108],
                ].map(([x, y]) => (
                  <circle key={`${x}-${y}`} cx={x} cy={y} r="4" />
                ))}
              </g>
              <path
                className="text-foreground"
                d="M150 70 A 18 18 0 0 1 132 86"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.6"
                strokeWidth="1.5"
              />
            </svg>
            <span className="absolute top-2 left-2 rounded-(--radius) bg-surface/80 px-2 py-0.5 text-[11px] font-semibold text-foreground tabular-nums">
              00:14 / 00:38
            </span>
          </div>

          <div className="flex flex-col gap-2">
            <MockHeading>Highlights</MockHeading>
            <div className="relative h-2 rounded-full bg-default">
              <div className="absolute inset-y-0 left-0 w-[37%] rounded-full bg-mark/40" />
              {MARKS.map((m) => (
                <span
                  key={m}
                  className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-mark"
                  style={{ left: `${m}%` }}
                />
              ))}
            </div>
          </div>

          <dl className="grid grid-cols-3 gap-2">
            {METRICS.map((m) => (
              <div
                key={m.label}
                className="flex flex-col gap-0.5 rounded-(--radius) border border-separator p-2 sm:p-3"
              >
                <dt className="type-caption text-muted">{m.label}</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {m.value}
                  <span className="ml-0.5 text-xs font-normal text-muted">{m.unit}</span>
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <BasedOn>38 s clip from Tuesday&apos;s session, lane 3.</BasedOn>
            <Status kind="ok">Consent on file</Status>
          </div>
        </MockFrame>
      </div>
    </div>
  );
}
