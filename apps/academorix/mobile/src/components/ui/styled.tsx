import { FlashList as ShopifyFlashList } from "@shopify/flash-list";
import { Image as ExpoImage } from "expo-image";
import { LinearGradient as ExpoLinearGradient } from "expo-linear-gradient";
import { Pressable } from "react-native";
import { createAnimatedComponent } from "react-native-reanimated";
import { SafeAreaView as RNSafeAreaView } from "react-native-safe-area-context";
import { withUniwind } from "uniwind";

export const SafeAreaView = withUniwind(RNSafeAreaView);
export const Image = withUniwind(ExpoImage);
export const LinearGradient = withUniwind(ExpoLinearGradient);

/** FlashList with `className` / `contentContainerClassName` (Uniwind does not patch it itself). */
export const FlashList = withUniwind(ShopifyFlashList, {
  contentContainerStyle: { fromClassName: "contentContainerClassName" },
}) as typeof ShopifyFlashList;

/**
 * A Reanimated `Pressable` with `className`. The pressed spring of `PressableScale` (src/components/ui/press.tsx)
 * runs on it; use `PressableScale` in screens, not this directly.
 */
export const AnimatedPressable = withUniwind(createAnimatedComponent(Pressable));
