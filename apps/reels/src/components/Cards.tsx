/**
 * Figentra file contract:
 * Purpose: the kit's video templates as components — LowerThird, TitleCard and the trial EndCard — with the kit's move
 *          (in 32 px from the reading start with ease-burst over 280 ms; out with ease-drive at 0.7×).
 * Scope: apps/reels components.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import type { Format } from "../brand/formats";
import { BrandSymbol, Lockup, Pattern } from "../brand/marks";
import { enterExit, leanSkew, slideStyle } from "../brand/motion";
import { bodyType, C, displayType, FONT, useLang } from "../brand/theme";
import { LAUNCH, STRINGS } from "../content/strings";
import { KineticHeadline } from "./KineticHeadline";

/** The kit's template move for one element; `delay` staggers siblings (frames). */
export function Anim({
  start = 0,
  end,
  delay = 0,
  children,
  style,
}: {
  start?: number;
  end?: number;
  delay?: number;
  children: ReactNode;
  style?: CSSProperties;
}) {
  const frame = useCurrentFrame();
  const { dir } = useLang();
  return (
    <div style={{ ...slideStyle(enterExit(frame, start + delay, end), dir), ...style }}>
      {children}
    </div>
  );
}

/** The volt speed bar used as a leading device (kit `.sb`). */
export function SpeedBar({
  width,
  height,
  style,
}: {
  width: number;
  height: number;
  style?: CSSProperties;
}) {
  const { dir, ground } = useLang();
  return (
    <span
      aria-hidden
      style={{
        flex: "none",
        display: "block",
        width,
        height,
        background: C.volt,
        // Volt on paper always carries a 1.5 px graphite keyline (brand rule).
        boxShadow: ground === "paper" ? `0 0 0 1.5px ${C.graphite}` : undefined,
        transform: leanSkew(dir),
        ...style,
      }}
    />
  );
}

/** Volt button — the one action in a layout. */
export function CtaButton({ children, size = 34 }: { children: ReactNode; size?: number }) {
  const { lang } = useLang();
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        height: size * 2.4,
        paddingInline: size * 1.3,
        borderRadius: 6,
        background: C.volt,
        color: C.ink,
        ...bodyType(lang, size, lang === "ar" ? 700 : 600),
        lineHeight: 1,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </span>
  );
}

/** Lower third (kit lower-third-*.html): a Night card, the speed bar, name and role. */
export function LowerThird({
  name,
  role,
  start = 0,
  end,
  scale = 1,
}: {
  name: string;
  role: string;
  start?: number;
  end?: number;
  scale?: number;
}) {
  const { lang } = useLang();
  return (
    <Anim start={start} end={end}>
      <div
        style={{
          display: "inline-grid",
          gridTemplateColumns: "auto 1fr",
          columnGap: 28 * scale,
          rowGap: 6 * scale,
          alignItems: "center",
          padding: `${28 * scale}px`,
          paddingInlineEnd: 44 * scale,
          background: C.background,
          color: C.foreground,
          borderRadius: 6,
        }}
      >
        <SpeedBar width={20 * scale} height={106 * scale} style={{ gridRow: "span 2" }} />
        <b style={{ ...displayType(lang, 62 * scale), lineHeight: lang === "ar" ? 1.3 : 0.95 }}>
          {name}
        </b>
        <span style={{ ...bodyType(lang, 31 * scale), color: C.muted }}>{role}</span>
      </div>
    </Anim>
  );
}

/** Title card (kit title-card-*.html): symbol, the kinetic headline, a muted standfirst. */
export function TitleCard({
  title,
  body,
  format,
  start = 0,
  end,
}: {
  title: string;
  body?: string;
  format: Format;
  start?: number;
  end?: number;
}) {
  const { lang } = useLang();
  const { safe, width } = format;
  const inner = width - safe.inline * 2;
  const big = format.id === "16x9" ? 150 : 136;
  return (
    <AbsoluteFill
      style={{
        paddingTop: safe.top,
        paddingBottom: safe.bottom,
        paddingInline: safe.inline,
        justifyContent: "center",
        gap: 56,
      }}
    >
      <Anim start={start} end={end}>
        <BrandSymbol size={format.id === "16x9" ? 72 : 96} />
      </Anim>
      <KineticHeadline
        text={title}
        width={inner * 0.88}
        maxSize={big}
        start={start + 2}
        end={end}
      />
      {body ? (
        <Anim start={start} end={end} delay={6}>
          <p style={{ ...bodyType(lang, 38, 400), color: C.muted, maxWidth: "30ch", margin: 0 }}>
            {body}
          </p>
        </Anim>
      ) : null}
    </AbsoluteFill>
  );
}

/**
 * The trial end card: endorsed lockup, the CTA line, the volt button, "15 days free, no card" and academorix.com.
 * The pattern sits behind; one volt action only.
 */
export function EndCard({
  cta,
  format,
  start = 0,
}: {
  cta: string;
  format: Format;
  start?: number;
}) {
  const { lang } = useLang();
  const { fps } = useVideoConfig();
  const s = STRINGS[lang];
  const { safe, width } = format;
  const wide = format.id === "16x9";
  const k = wide ? 0.85 : format.id === "9x16" ? 1 : 0.88;
  return (
    <AbsoluteFill>
      <Pattern kind="slash-field" fade="top" opacity={0.9} />
      <AbsoluteFill
        style={{
          paddingTop: safe.top,
          paddingBottom: safe.bottom,
          paddingInline: safe.inline,
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
          gap: 64 * k,
        }}
      >
        <Anim start={start}>
          <Lockup height={72 * k} />
        </Anim>
        <KineticHeadline
          text={cta}
          width={(width - safe.inline * 2) * (wide ? 0.6 : 0.82)}
          maxSize={120 * k}
          start={start + Math.round(fps * 0.15)}
          bar={false}
          style={{ justifyContent: "center", textAlign: "center" }}
        />
        <Anim
          start={start}
          delay={Math.round(fps * 0.3)}
          style={{ display: "grid", justifyItems: "center", gap: 28 * k }}
        >
          <CtaButton size={36 * k}>{s.trialCta}</CtaButton>
          <span style={{ ...bodyType(lang, 34 * k, 600), color: C.foreground }}>
            {s.trialTerms}
          </span>
        </Anim>
        <Anim start={start} delay={Math.round(fps * 0.45)}>
          <bdi
            dir="ltr"
            style={{
              fontFamily: FONT.body,
              fontWeight: 500,
              fontSize: 34 * k,
              color: C.muted,
              letterSpacing: "0.01em",
            }}
          >
            {LAUNCH.url}
          </bdi>
        </Anim>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
