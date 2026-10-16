/**
 * Figentra file contract:
 * Purpose: FeatureCallout (a pictogram + one short line on a Night card), Countdown (numbers swap behind the sweep and
 *          hold a static 2 px volt underline — they never count) and PricingCard (AED plans + the founding offer).
 * Scope: apps/reels components.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { Pictogram } from "../brand/marks";
import { DUR, enterExit, leanSkew, msToFrames, slideStyle } from "../brand/motion";
import { bodyType, C, displayType, FONT, useLang } from "../brand/theme";
import { LAUNCH, type PlanKey, STRINGS } from "../content/strings";
import { SpeedBar } from "./Cards";
import { SweepBar, sweepProgress } from "./Sweep";

/** A pictogram tile + one short line; enters from the reading start, the step index ("01") leads. */
export function FeatureCallout({
  pictogram,
  text,
  step,
  start = 0,
  end,
  size = 1,
  maxWidth = 860,
}: {
  pictogram?: string;
  text: string;
  step?: number;
  start?: number;
  end?: number;
  size?: number;
  maxWidth?: number;
}) {
  const frame = useCurrentFrame();
  const { lang, dir } = useLang();
  const p = enterExit(frame, start, end, DUR.sprint);
  return (
    <div
      style={{
        ...slideStyle(p, dir, 40),
        display: "flex",
        alignItems: "center",
        gap: 28 * size,
        maxWidth,
        padding: 26 * size,
        paddingInlineEnd: 40 * size,
        background: C.surface,
        borderRadius: 6,
        boxShadow: "0 24px 48px -16px oklch(0 0 0 / 0.6)",
      }}
    >
      <div
        style={{
          flex: "none",
          width: 96 * size,
          height: 96 * size,
          display: "grid",
          placeItems: "center",
          borderRadius: 6,
          background: C.background,
        }}
      >
        {pictogram ? (
          <Pictogram name={pictogram} size={56 * size} />
        ) : (
          <SpeedBar width={18 * size} height={56 * size} />
        )}
      </div>
      <div style={{ display: "grid", gap: 6 * size }}>
        {step !== undefined ? (
          <span
            style={{
              fontFamily: FONT.display,
              fontWeight: 800,
              fontStyle: "italic",
              fontSize: 26 * size,
              color: C.volt,
              letterSpacing: "0.04em",
            }}
          >
            {String(step).padStart(2, "0")}
          </span>
        ) : null}
        <span
          style={{
            ...bodyType(lang, 40 * size, lang === "ar" ? 700 : 600),
            lineHeight: lang === "ar" ? 1.45 : 1.18,
          }}
        >
          {text}
        </span>
      </div>
    </div>
  );
}

/**
 * Countdown: the number of days left, set huge. When `previous` is given the number swaps behind one sweep at
 * `start` (never counts); a static 2 px volt underline then holds for 2000 ms (motion rule).
 */
export function Countdown({
  days,
  previous,
  start = 0,
  size = 520,
}: {
  days: number;
  previous?: number;
  start?: number;
  size?: number;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { lang, dir } = useLang();
  const s = STRINGS[lang];
  const mid = start + Math.round(msToFrames(DUR.sweep) / 2);
  const shown = previous !== undefined && frame < mid ? previous : days;
  const underline = frame >= mid && frame < mid + msToFrames(2000, fps);
  const labelIn = interpolate(frame, [mid, mid + msToFrames(DUR.sprint)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <div style={{ position: "relative", display: "grid", justifyItems: "start", gap: 24 }}>
      <div style={{ position: "relative", overflow: "hidden", paddingInline: size * 0.08 }}>
        <span
          dir="ltr"
          style={{
            ...displayType("en", size),
            display: "block",
            lineHeight: 0.8,
            fontVariantNumeric: "tabular-nums",
            color: C.foreground,
          }}
        >
          {shown}
        </span>
        <span
          aria-hidden
          style={{
            display: "block",
            height: 2 * (size / 260),
            marginTop: size * 0.04,
            background: C.volt,
            transform: leanSkew(dir),
            opacity: underline ? 1 : 0,
          }}
        />
        <SweepBar progress={sweepProgress(frame, start, DUR.sweep)} />
      </div>
      <span style={{ ...displayType(lang, size * 0.2), opacity: labelIn, color: C.foreground }}>
        {s.dayLabel(days)}
      </span>
    </div>
  );
}

/** One plan card. `highlight` = volt keyline (the one accent); `founding` shows the founding offer on Pro. */
export function PricingCard({
  plan,
  highlight = false,
  founding = false,
  start = 0,
  delay = 0,
  scale = 1,
}: {
  plan: PlanKey;
  highlight?: boolean;
  founding?: boolean;
  start?: number;
  delay?: number;
  scale?: number;
}) {
  const frame = useCurrentFrame();
  const { lang, dir } = useLang();
  const s = STRINGS[lang];
  const price = LAUNCH.plans.find((p) => p.key === plan)?.price ?? 0;
  const offer = founding && plan === LAUNCH.founding.plan ? LAUNCH.founding.price : undefined;
  const p = enterExit(frame, start + delay);
  const k = scale;
  const money = (n: number, big: number) => (
    <span style={{ display: "inline-flex", alignItems: "baseline", gap: 12 * k }}>
      <span style={{ ...bodyType(lang, 30 * k, 600), color: C.muted }}>
        {lang === "en" ? s.currency : ""}
      </span>
      <span dir="ltr" style={{ ...displayType("en", big), lineHeight: 0.9 }}>
        {n}
      </span>
      {lang === "ar" ? (
        <span style={{ ...bodyType(lang, 30 * k, 600), color: C.muted }}>{s.currency}</span>
      ) : null}
    </span>
  );
  return (
    <div
      style={{
        ...slideStyle(p, dir, 40),
        display: "grid",
        gap: 20 * k,
        padding: 44 * k,
        borderRadius: 6,
        background: C.surface,
        boxShadow: highlight ? `0 0 0 ${3 * k}px var(--volt)` : `0 0 0 1px var(--border)`,
        minWidth: 300 * k,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16 * k,
        }}
      >
        <span
          style={{ ...displayType("en", 54 * k), fontStyle: lang === "ar" ? "normal" : "italic" }}
        >
          {s.plan[plan]}
        </span>
        {offer !== undefined ? (
          <span
            style={{
              ...bodyType(lang, 22 * k, 700),
              lineHeight: 1,
              padding: `${10 * k}px ${14 * k}px`,
              borderRadius: 4,
              background: C.amber,
              color: C.ink,
            }}
          >
            {s.foundingTag}
          </span>
        ) : highlight ? (
          <span style={{ ...bodyType(lang, 22 * k, 600), color: C.volt }}>{s.mostPopular}</span>
        ) : null}
      </div>
      {offer !== undefined ? (
        <div style={{ display: "grid", gap: 8 * k }}>
          <span
            dir="ltr"
            style={{
              ...bodyType("en", 34 * k, 600),
              color: C.muted,
              textDecoration: "line-through",
              justifySelf: "start",
            }}
          >
            {price}
          </span>
          {money(offer, 120 * k)}
        </div>
      ) : (
        money(price, 120 * k)
      )}
      <span style={{ ...bodyType(lang, 26 * k), color: C.muted }}>
        {offer !== undefined ? s.foundingTerms : s.perMonth}
      </span>
    </div>
  );
}
