/**
 * Figentra file contract:
 * Purpose: scenes shared by the feature and launch compositions — the hook (kinetic headline on a pattern) and the
 *          device beat (device footage + a feature callout), laid out inside each format's safe area.
 * Scope: apps/reels compositions.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { AbsoluteFill, Img, staticFile } from "remotion";
import type { Format } from "../brand/formats";
import { BrandSymbol, Pattern, type PatternKind, Pictogram } from "../brand/marks";
import { bodyType, C, FONT, useLang } from "../brand/theme";
import { STRINGS } from "../content/strings";
import { FeatureCallout } from "../components/Callouts";
import { Anim } from "../components/Cards";
import { DeviceFrame } from "../components/DeviceFrame";
import { KineticHeadline } from "../components/KineticHeadline";
import type { BeatMedia } from "../content/load";

/** Hook: the kinetic headline on a drifting pattern, symbol at the top of the safe area. */
export function HookScene({
  text,
  format,
  pattern = "slash-field",
  start = 0,
  end,
}: {
  text: string;
  format: Format;
  pattern?: PatternKind;
  start?: number;
  end?: number;
}) {
  const { safe, width } = format;
  const wide = format.id === "16x9";
  return (
    <AbsoluteFill>
      <Pattern kind={pattern} drift={24} />
      <AbsoluteFill
        style={{
          paddingTop: safe.top,
          paddingBottom: safe.bottom,
          paddingInline: safe.inline,
          justifyContent: "space-between",
        }}
      >
        <Anim start={start} end={end}>
          <BrandSymbol size={wide ? 64 : 80} />
        </Anim>
        <KineticHeadline
          text={text}
          width={(width - safe.inline * 2) * (wide ? 0.62 : 0.86)}
          maxSize={wide ? 170 : 168}
          maxChars={wide ? 18 : 12}
          start={start + 2}
          end={end}
          accentLast
        />
        <span />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** "Demo academy · sample data" — the brand rule wherever an app screen appears. */
export function SampleTag({ start = 0, end }: { start?: number; end?: number }) {
  const { lang } = useLang();
  return (
    <Anim start={start} end={end}>
      <span style={{ ...bodyType(lang, 26, 500), color: C.muted }}>{STRINGS[lang].sampleData}</span>
    </Anim>
  );
}

/** The beat index ("02") in display italics, volt. */
function StepTag({ step, start, end }: { step: number; start: number; end?: number }) {
  return (
    <Anim start={start} end={end}>
      <span
        style={{
          fontFamily: FONT.display,
          fontWeight: 800,
          fontStyle: "italic",
          fontSize: 44,
          color: C.volt,
          letterSpacing: "0.04em",
        }}
      >
        {String(step).padStart(2, "0")}
      </span>
    </Anim>
  );
}

/** No screen for this beat (not captured, or not built): the feature's illustration, else its pictogram, large. */
export function NoScreen({
  illustration,
  pictogram,
  size,
  start = 0,
  end,
}: {
  illustration?: string;
  pictogram?: string;
  size: number;
  start?: number;
  end?: number;
}) {
  return (
    <Anim start={start} end={end}>
      {illustration ? (
        <Img
          src={staticFile(`brand/illustrations/${illustration}-dark.svg`)}
          style={{ width: size, display: "block" }}
        />
      ) : pictogram ? (
        <Pictogram name={pictogram} size={size * 0.6} />
      ) : null}
    </Anim>
  );
}

/**
 * A beat: device footage centred in the safe area with a callout. On 9:16 the callout sits at the top of the safe
 * area; on 16:9 it sits at the reading start beside the device. With no media the device gives way to `NoScreen`.
 */
export function BeatScene({
  media,
  text,
  step,
  pictogram,
  illustration,
  format,
  durationInFrames,
  pattern = "tick-rows",
}: {
  media: BeatMedia | null;
  text: string;
  step?: number;
  pictogram?: string;
  illustration?: string;
  format: Format;
  durationInFrames: number;
  pattern?: PatternKind;
}) {
  const { safe, width, height } = format;
  const { lang } = useLang();
  const wide = format.id === "16x9";
  const phone = media?.device === "phone";
  const availH = height - safe.top - safe.bottom;
  const scale = wide
    ? phone
      ? ((availH - 60) * 0.98) / 872
      : 0.66
    : phone
      ? Math.min(1.12, (availH - 290 - 150) / 872) // ends above the caption band
      : (width - safe.inline) / 1683; // the laptop may run into the inline margins
  const empty = (
    <NoScreen
      illustration={illustration}
      pictogram={pictogram}
      size={wide ? 640 : 760}
      start={10}
      end={durationInFrames}
    />
  );

  if (wide) {
    return (
      <AbsoluteFill>
        <Pattern kind={pattern} drift={10} opacity={0.6} />
        <AbsoluteFill
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingInline: safe.inline * 2,
            paddingBlock: safe.top,
          }}
        >
          <div style={{ flex: "0 0 34%", display: "grid", gap: 24 }}>
            <FeatureCallout
              text={text}
              step={step}
              pictogram={pictogram}
              start={8}
              end={durationInFrames}
              size={1.05}
            />
            {media ? <SampleTag start={12} end={durationInFrames} /> : null}
          </div>
          <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
            {media ? (
              <DeviceFrame
                device={media.device}
                media={media}
                scale={scale}
                durationInFrames={durationInFrames}
              />
            ) : (
              empty
            )}
          </div>
        </AbsoluteFill>
      </AbsoluteFill>
    );
  }

  if (!media) {
    // No screen: the beat line is the picture — step, kinetic line, then the feature's illustration.
    return (
      <AbsoluteFill>
        <Pattern kind={pattern} drift={10} opacity={0.6} />
        <AbsoluteFill
          style={{
            paddingTop: safe.top,
            paddingBottom: safe.bottom,
            paddingInline: safe.inline,
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "grid", gap: 28 }}>
            {step !== undefined ? <StepTag step={step} start={4} end={durationInFrames} /> : null}
            <KineticHeadline
              text={text}
              width={(width - safe.inline * 2) * 0.9}
              maxSize={124}
              maxChars={lang === "ar" ? 16 : 15}
              start={6}
              end={durationInFrames}
            />
          </div>
          <div style={{ display: "grid", placeItems: "center", paddingBottom: 150 }}>
            <NoScreen
              illustration={illustration}
              pictogram={pictogram}
              size={560}
              start={12}
              end={durationInFrames}
            />
          </div>
        </AbsoluteFill>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill>
      <Pattern kind={pattern} drift={10} opacity={0.6} />
      <AbsoluteFill
        style={{
          paddingTop: safe.top,
          paddingInline: safe.inline,
          alignItems: "stretch",
          gap: 20,
        }}
      >
        <FeatureCallout
          text={text}
          step={step}
          pictogram={pictogram}
          start={6}
          end={durationInFrames}
          size={0.9}
        />
        {media ? <SampleTag start={10} end={durationInFrames} /> : null}
      </AbsoluteFill>
      <AbsoluteFill
        style={{
          top: safe.top + (media ? (phone ? 290 : 260) : 220),
          bottom: media && phone ? 0 : safe.bottom + 120,
          height: "auto",
          alignItems: "center",
          justifyContent: media && phone ? "flex-start" : "center",
        }}
      >
        {media ? (
          <DeviceFrame
            device={media.device}
            media={media}
            scale={scale}
            durationInFrames={durationInFrames}
          />
        ) : (
          empty
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
