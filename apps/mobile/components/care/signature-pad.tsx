import { useThemeColor } from "heroui-native";
import { useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, Text, View, type LayoutChangeEvent } from "react-native";
import Svg, { Path } from "react-native-svg";

/**
 * Drawn signature, captured as SVG path data in a 300×100 box (the same shape the web
 * console captures) — no image, no native module beyond react-native-svg. `onChange`
 * receives the path ("M… L…") or "" when cleared.
 */
export function SignaturePad({ onChange }: { onChange: (path: string) => void }) {
  const ink = useThemeColor("foreground");
  const [path, setPath] = useState("");
  const size = useRef({ w: 300, h: 100 });
  const current = useRef("");
  const scale = (x: number, y: number) =>
    `${((x / size.current.w) * 300).toFixed(1)} ${((y / size.current.h) * 100).toFixed(1)}`;
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          const { locationX, locationY } = e.nativeEvent;
          current.current = `${current.current} M${scale(locationX, locationY)}`.trim();
          setPath(current.current);
        },
        onPanResponderMove: (e) => {
          const { locationX, locationY } = e.nativeEvent;
          current.current = `${current.current} L${scale(locationX, locationY)}`;
          setPath(current.current);
        },
        onPanResponderRelease: () => onChange(current.current),
      }),
    [onChange],
  );
  const onLayout = (e: LayoutChangeEvent) => {
    size.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
  };
  return (
    <View className="gap-2">
      <View
        {...responder.panHandlers}
        onLayout={onLayout}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Signature box. Draw your signature with your finger."
        className="h-36 overflow-hidden rounded-md border border-border bg-surface"
      >
        <Svg width="100%" height="100%" viewBox="0 0 300 100" preserveAspectRatio="none">
          <Path
            d={path || "M0 0"}
            stroke={ink}
            strokeWidth={2.2}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
        {!path ? (
          <Text
            pointerEvents="none"
            className="absolute bottom-3 start-4 font-body text-sm text-muted"
          >
            Sign here
          </Text>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Clear signature"
        hitSlop={8}
        onPress={() => {
          current.current = "";
          setPath("");
          onChange("");
        }}
        className="self-end"
      >
        <Text className="font-body-semibold text-sm text-link">Clear</Text>
      </Pressable>
    </View>
  );
}
