import { LinkButton, useThemeColor } from "heroui-native";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PanResponder, Text, View, type LayoutChangeEvent } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useI18n } from "@/src/components/i18n/i18n";

import { createSignaturePad } from "./signature-model";

/**
 * Drawn signature, captured as SVG path data in a 300×100 box (the same shape the web
 * console captures) — no image, no native module beyond react-native-svg. `onChange`
 * receives the path ("M… L…") or "" when cleared.
 */
export function SignaturePad({ onChange }: { onChange: (path: string) => void }) {
  const { t } = useI18n();
  const ink = useThemeColor("foreground");
  // The drawing lives in a small store outside React (`signature-model.ts`); the screen subscribes.
  const [pad] = useState(createSignaturePad);
  const path = useSyncExternalStore(pad.subscribe, pad.getPath);
  useEffect(() => {
    pad.onRelease(onChange);
  }, [pad, onChange]);
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => pad.grant(e.nativeEvent.locationX, e.nativeEvent.locationY),
      onPanResponderMove: (e) => pad.move(e.nativeEvent.locationX, e.nativeEvent.locationY),
      onPanResponderRelease: () => pad.release(),
    }),
  );
  const onLayout = (e: LayoutChangeEvent) => {
    pad.setSize(e.nativeEvent.layout.width, e.nativeEvent.layout.height);
  };
  return (
    <View className="gap-2">
      <View
        {...responder.panHandlers}
        onLayout={onLayout}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t("mobile.care.signature.boxLabel")}
        className="h-36 overflow-hidden rounded-md border border-border bg-surface-secondary"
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
            {t("mobile.care.signature.signHere")}
          </Text>
        ) : null}
      </View>
      <LinkButton
        size="sm"
        testID="signaturePad.clear"
        accessibilityLabel={t("mobile.care.signature.clearLabel")}
        hitSlop={8}
        onPress={() => {
          pad.clear();
          onChange("");
        }}
        className="h-auto min-h-11 self-end px-0"
      >
        <LinkButton.Label className="font-body-semibold text-sm text-link">
          {t("settings.fw.secret.clear")}
        </LinkButton.Label>
      </LinkButton>
    </View>
  );
}
