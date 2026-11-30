/*
 * StoryRing: the ring around a 64 face in a story tray, a profile head or a team header
 * (kit: `mk-sr`; apps/academorix/docs/src/internal/standards/ui.md 5g.2 faces and community stories). States: unseen (thick
 * programme-toned ring), seen (thin hairline), live (red ring and a tag under it), own (dashed ring
 * and a plus: add yours). Colour is never the only signal: thickness, dash, tag and plus differ too,
 * and `stateLabel` tells assistive tech which one it is.
 *
 * The live state carries the shared live pulse (`LivePulseRing`: one loop per screen, settled under
 * reduced motion). The face is the caller's (staff photo, athlete tile, avatar), 64 wide.
 */
import { Plus } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { LivePulseRing } from "@/src/components/ui/live-pulse";
import {
  ringSpec,
  STORY_FACE,
  STORY_OUTER,
  type StoryRingState,
} from "@/src/components/ui/story-ring-state";
import { useReducedMotion } from "@/src/components/motion/motion";
import { PRESS_SCALE } from "@/src/constants/motion-tokens.constant";
import type { Programme } from "@/src/functions/programme.function";

export type { StoryRingState } from "@/src/components/ui/story-ring-state";

/** Static class names (Uniwind must see every one). */
const RING_TONE: Record<Programme | "academy", string> = {
  team: "border-programme-team",
  aquatic: "border-programme-aquatic",
  individual: "border-programme-individual",
  academic: "border-programme-academic",
  combat: "border-programme-combat",
  youth: "border-programme-youth",
  elite: "border-programme-elite",
  community: "border-programme-community",
  academy: "border-accent",
};

function ringColour(state: StoryRingState, programme?: Programme): string {
  if (state === "live") return "border-danger";
  if (state === "seen" || state === "own") return "border-border";
  return RING_TONE[programme ?? "academy"];
}

export interface StoryRingProps {
  state: StoryRingState;
  /** Spoken state and name, for example "Under 10s, 3 new stories". Required. */
  stateLabel: string;
  /** The 64 face. */
  children: ReactNode;
  /** The tone of an unseen ring; none = academy lime. */
  programme?: Programme | undefined;
  /** Visible word under the ring (a team or a person's first name). */
  caption?: string;
  /** Visible word on a live ring ("Live"). */
  liveTag?: string;
  onPress?: () => void;
  testID: string;
}

export function StoryRing({
  state,
  stateLabel,
  children,
  programme,
  caption,
  liveTag,
  onPress,
  testID,
}: StoryRingProps) {
  const reduced = useReducedMotion();
  const spec = ringSpec(state);
  const ring = (
    <View className="items-center">
      {state === "live" ? (
        <View
          pointerEvents="none"
          className="absolute top-0 rounded-full"
          style={{ width: STORY_OUTER, height: STORY_OUTER }}
        >
          <LivePulseRing />
        </View>
      ) : null}
      <View
        className={`rounded-full ${ringColour(state, programme)}`}
        style={{
          width: STORY_OUTER,
          height: STORY_OUTER,
          borderWidth: spec.ringWidth,
          borderStyle: spec.dashed ? "dashed" : "solid",
          padding: spec.gap,
        }}
      >
        <View
          className="items-center justify-center overflow-hidden rounded-full"
          style={{ width: STORY_FACE, height: STORY_FACE }}
        >
          {children}
        </View>
      </View>
      {spec.mark === "live" && liveTag ? (
        <View className="absolute -bottom-2 rounded-sm border-2 border-background bg-danger px-1.5">
          <Text className="font-body-bold text-xs uppercase text-danger-foreground">{liveTag}</Text>
        </View>
      ) : null}
      {spec.mark === "add" ? (
        <View className="absolute -bottom-0.5 end-0 size-6 items-center justify-center rounded-full border-2 border-background bg-accent">
          <Icon as={Plus} size={14} color="accent-foreground" strokeWidth={2.5} />
        </View>
      ) : null}
    </View>
  );
  const captionNode = caption ? (
    <Text
      numberOfLines={1}
      maxFontSizeMultiplier={1.4}
      className={`max-w-full text-sm text-foreground ${
        state === "unseen" || state === "live" ? "font-body-bold" : "font-body"
      }`}
    >
      {caption}
    </Text>
  ) : null;
  if (!onPress)
    return (
      <View
        testID={testID}
        accessible
        accessibilityLabel={stateLabel}
        className="w-20 items-center gap-2"
      >
        {ring}
        {captionNode}
      </View>
    );
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={stateLabel}
      onPress={onPress}
      className="w-20 items-center gap-2"
      style={({ pressed }) =>
        pressed ? { opacity: 0.7, transform: reduced ? [] : [{ scale: PRESS_SCALE }] } : undefined
      }
    >
      {ring}
      {captionNode}
    </Pressable>
  );
}
