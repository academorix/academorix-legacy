import { useEffect, useRef, type ReactNode } from "react";
import { View, type ViewInstance } from "react-native";

import { notifyGuideTargetPressed, registerGuideTarget } from "./guide-targets";

/**
 * A guide anchor on mobile: the control inside carries `guideId` as its `nativeID` / `testID` and
 * the guide player can spotlight it. `packages/academorix/cli/src/core/scripts/gen/guide-anchors-gen.script.mjs` collects every
 * `guideId="…"` literal into the manifest the Sidekick composes guides from.
 */
export function GuideTarget({
  guideId,
  children,
  className,
}: {
  guideId: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<ViewInstance>(null);
  useEffect(() => registerGuideTarget(guideId, ref.current), [guideId]);
  return (
    <View
      ref={ref}
      className={className}
      collapsable={false}
      nativeID={guideId}
      testID={guideId}
      // A guide's press step goes on when the person presses the control inside (touches bubble).
      onTouchEnd={() => notifyGuideTargetPressed(guideId)}
    >
      {children}
    </View>
  );
}
