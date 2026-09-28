import { Image as ExpoImage } from "expo-image";
import { LinearGradient as ExpoLinearGradient } from "expo-linear-gradient";
import { SafeAreaView as RNSafeAreaView } from "react-native-safe-area-context";
import { withUniwind } from "uniwind";

export const SafeAreaView = withUniwind(RNSafeAreaView);
export const Image = withUniwind(ExpoImage);
export const LinearGradient = withUniwind(ExpoLinearGradient);
