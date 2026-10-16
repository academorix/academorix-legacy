/**
 * Figentra file contract:
 * Purpose: scenes shared by the feature and launch compositions — the hook (kinetic headline on a pattern) and the
 *          device beat (device footage + a feature callout), laid out inside each format's safe area.
 * Scope: apps/reels compositions.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { AbsoluteFill } from "remotion";
import type { Format } from "../brand/formats";
import { BrandSymbol, Pattern, type PatternKind } from "../brand/marks";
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

/**
 * A beat: device footage centred in the safe area with a callout. On 9:16 the callout sits at the top of the safe
 * area; on 16:9 it sits at the reading start beside the device.
 */
export function BeatScene({
  media,
  text,
  step,
  pictogram,
  format,
  durationInFrames,
  pattern = "tick-rows",
}: {
  media: BeatMedia;
  text: string;
  step?: number;
  pictogram?: string;
  format: Format;
  durationInFrames: number;
  pattern?: PatternKind;
}) {
  const { safe, width, height } = format;
  const wide = format.id === "16x9";
  const phone = media.device === "phone";
  const availH = height - safe.top - safe.bottom;
  const scale = wide
    ? phone
      ? (availH * 0.98) / 872
      : 0.66
    : phone
      ? Math.min(1.12, (availH - 230) / 872)
      : (width - safe.inline) / 1683; // the laptop may run into the inline margins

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
          <div style={{ flex: "0 0 36%", display: "grid" }}>
            <FeatureCallout
              text={text}
              step={step}
              pictogram={pictogram}
              start={8}
              end={durationInFrames}
              size={1.05}
            />
          </div>
          <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
            <DeviceFrame
              device={media.device}
              media={media}
              scale={scale}
              durationInFrames={durationInFrames}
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
      </AbsoluteFill>
      <AbsoluteFill
        style={{
          top: safe.top + (phone ? 230 : 200),
          bottom: phone ? 0 : safe.bottom + 120,
          height: "auto",
          alignItems: "center",
          justifyContent: phone ? "flex-start" : "center",
        }}
      >
        <DeviceFrame
          device={media.device}
          media={media}
          scale={scale}
          durationInFrames={durationInFrames}
        />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
