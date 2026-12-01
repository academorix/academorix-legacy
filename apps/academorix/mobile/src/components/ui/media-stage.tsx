/*
 * MediaStage, GlassTag, Sticker: every photo, clip, product shot and album tile sits on a stage
 * (kit: `mk-media`, `mk-glass`, `mk-sticker`; apps/academorix/help/src/internal/standards/ui.md 5g.2 "Pictures sit on a stage",
 * 5g.11 motion and the glass rule: solid under reduced transparency).
 *
 * The stage reserves its box from the ratio alone, paints a programme-toned ground while the
 * picture loads, fails or has not been made yet (never a grey box, never an icon in a square), and
 * lets a sticker, a glass tag or a caption sit in any corner. The picture itself is the community
 * loader (`ImageSlot`: expo-image, disk-cache key for signed URLs).
 */
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Text, View } from "react-native";

import { ImageSlot } from "@/src/components/community/media";
import { GlassSurface, glassAvailable } from "@/src/components/ui/glass";
import { counterLeanSkew, leanSkew } from "@/src/components/ui/lean";
import { ratioValue, type MediaRatio } from "@/src/components/ui/media-stage-ratio";
import type { Programme } from "@/src/functions/programme.function";

export type { MediaRatio } from "@/src/components/ui/media-stage-ratio";

/**
 * Static class names (Uniwind must see every one): the programme's tone at a low opacity, stacked
 * in a few bands so the ground fades from the tone at the top to the night ground at the bottom
 * without a gradient colour string. No programme = academy lime.
 */
const TONE_BAND: Record<Programme | "academy", string> = {
  team: "bg-programme-team/20",
  aquatic: "bg-programme-aquatic/20",
  individual: "bg-programme-individual/20",
  academic: "bg-programme-academic/20",
  combat: "bg-programme-combat/20",
  youth: "bg-programme-youth/20",
  elite: "bg-programme-elite/20",
  community: "bg-programme-community/20",
  academy: "bg-volt/20",
};

/** Heights of the stacked tone bands, from the top edge down. */
const TONE_STEPS = ["h-full", "h-[75%]", "h-1/2", "h-1/4"] as const;

/** The deep tone ground of a stage: night, with the programme tone fading in from the top. */
export function ToneGround({ programme }: { programme?: Programme | undefined }) {
  const band = TONE_BAND[programme ?? "academy"];
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute inset-0 bg-night"
    >
      {TONE_STEPS.map((h) => (
        <View key={h} className={`absolute inset-x-0 top-0 ${h} ${band}`} />
      ))}
    </View>
  );
}

/** Dark bands that make white type readable over a picture: a short one on top, a tall one below. */
function Scrim() {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute inset-0"
    >
      {["h-1/4", "h-[19%]", "h-[12%]"].map((h) => (
        <View key={`t${h}`} className={`absolute inset-x-0 top-0 ${h} bg-ink/20`} />
      ))}
      {["h-[46%]", "h-[37%]", "h-[28%]", "h-[19%]", "h-[10%]"].map((h) => (
        <View key={`b${h}`} className={`absolute inset-x-0 bottom-0 ${h} bg-ink/25`} />
      ))}
    </View>
  );
}

export interface MediaStageProps {
  /** The reserved shape: 1:1, 4:5 (default), 16:9 or 9:16. Ignored when `fill`. */
  ratio?: MediaRatio;
  /** What the picture shows, in words. Required: the stage is announced as an image. Never a person's name. */
  label: string;
  /** The picture's signed URL as the server returned it; absent = the tone ground alone. */
  uri?: string | null | undefined;
  /** Tone of the ground while loading or absent; none = academy lime. */
  programme?: Programme | undefined;
  /** A personal picture (a receipt): kept out of the disk image cache. */
  noDiskCache?: boolean;
  /** Darken the top and the bottom so type on the picture stays readable. */
  scrim?: boolean;
  /** Fill the parent (full-screen stories) instead of reserving a ratio box. */
  fill?: boolean;
  /** Round the corners (a card or tile); a post goes edge to edge. */
  rounded?: boolean;
  topStart?: ReactNode;
  topEnd?: ReactNode;
  bottomStart?: ReactNode;
  bottomEnd?: ReactNode;
  /** The middle of the stage (a play button). */
  center?: ReactNode;
  className?: string;
  testID?: string;
}

/**
 * A picture on its stage. The box is always reserved; the ground shows until the picture is
 * there (and stays if it never is). Slots sit in the four corners on logical edges, so they swap
 * sides in right-to-left layouts.
 */
export function MediaStage({
  ratio = "4:5",
  label,
  uri,
  programme,
  noDiskCache = false,
  scrim = false,
  fill = false,
  rounded = false,
  topStart,
  topEnd,
  bottomStart,
  bottomEnd,
  center,
  className = "",
  testID,
}: MediaStageProps) {
  return (
    <View
      testID={testID}
      className={`${fill ? "absolute inset-0" : "w-full"} overflow-hidden ${
        rounded ? "rounded-lg" : ""
      } ${className}`}
      style={fill ? undefined : { aspectRatio: ratioValue(ratio) }}
    >
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        className="absolute inset-0"
      >
        <ToneGround programme={programme} />
        {uri ? (
          <ImageSlot
            url={uri}
            label={label}
            className="absolute inset-0 h-full w-full"
            adaptive={false}
            noDiskCache={noDiskCache}
          />
        ) : null}
        {scrim ? <Scrim /> : null}
      </View>
      {center ? (
        <View pointerEvents="box-none" className="absolute inset-0 items-center justify-center">
          {center}
        </View>
      ) : null}
      {topStart ? (
        <View pointerEvents="box-none" className="absolute start-3 top-3">
          {topStart}
        </View>
      ) : null}
      {topEnd ? (
        <View pointerEvents="box-none" className="absolute end-3 top-3">
          {topEnd}
        </View>
      ) : null}
      {bottomStart ? (
        <View pointerEvents="box-none" className="absolute bottom-3 start-3">
          {bottomStart}
        </View>
      ) : null}
      {bottomEnd ? (
        <View pointerEvents="box-none" className="absolute bottom-3 end-3">
          {bottomEnd}
        </View>
      ) : null}
    </View>
  );
}

/** The device's "reduce transparency" setting (iOS; false elsewhere), live. */
export function useReduceTransparency(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    try {
      void AccessibilityInfo.isReduceTransparencyEnabled()
        .then((v) => {
          if (live) setOn(v);
        })
        .catch(() => undefined);
    } catch {
      // not available on this platform: transparency stays as is.
    }
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setOn);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return on;
}

/**
 * A small tag on a picture ("Live", "12 photos", a date): liquid glass where the system has it,
 * a solid dark chip everywhere else and whenever the member asked for reduced transparency. The
 * words carry the meaning; `leading` takes an optional glyph or dot.
 */
export function GlassTag({
  label,
  leading,
  testID,
}: {
  label: string;
  leading?: ReactNode;
  testID?: string;
}) {
  const reduced = useReduceTransparency();
  const content = (
    <>
      {leading}
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.4}
        className="font-body-semibold text-sm text-chalk"
      >
        {label}
      </Text>
    </>
  );
  return (
    <View testID={testID} accessible accessibilityLabel={label} className="self-start">
      {glassAvailable() && !reduced ? (
        <GlassSurface
          style={{ borderRadius: 999, overflow: "hidden" }}
          className="flex-row items-center gap-1.5 px-2.5 py-1"
        >
          {content}
        </GlassSurface>
      ) : (
        <View className="flex-row items-center gap-1.5 rounded-full bg-ink/80 px-2.5 py-1">
          {content}
        </View>
      )}
    </View>
  );
}

/**
 * A slanted accent word on a picture (a score, an award, "Player of the week"): the brand lean,
 * graphite on lime, mirrored in right-to-left layouts. `dark` is the same on the ink ground.
 */
export function Sticker({
  label,
  tone = "accent",
  size = "md",
  testID,
}: {
  label: string;
  tone?: "accent" | "dark";
  size?: "md" | "sm";
  testID?: string;
}) {
  const small = size === "sm";
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={label}
      className={`self-start ${tone === "dark" ? "bg-ink" : "bg-accent"} ${
        small ? "px-2.5 py-1" : "px-3 py-1.5"
      }`}
      style={{ transform: [{ skewX: leanSkew() }] }}
    >
      <View style={{ transform: [{ skewX: counterLeanSkew() }] }}>
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.4}
          className={`font-display uppercase ${small ? "text-lg" : "text-[26px] leading-[28px]"} ${
            tone === "dark" ? "text-chalk" : "text-accent-foreground"
          }`}
        >
          {label}
        </Text>
      </View>
    </View>
  );
}
