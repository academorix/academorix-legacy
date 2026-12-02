/// <reference path="../../../apps/academorix/mobile/node_modules/uniwind/types.d.ts" />
// Types only: Uniwind's className props on react-native components, for the native entry.
//
// The full set comes from Uniwind's own `types.d.ts` in the mobile app's install, the file
// apps/academorix/mobile/src/uniwind-types.d.ts references. That file is part of the licensed Uniwind Pro payload,
// which an install without a Uniwind token (a build box, Encore's image) does not download; the
// reference then finds nothing. The mobile app still sees `className` on View and Text there through
// Expo's react-native-web declarations; this package has no Expo, so it declares the props its
// native entry uses itself, exactly as Uniwind declares them (`className?: string`), and the two
// declarations merge when the payload is present. Same pattern as packages/figentra/tenancy.
import "react-native";

declare module "react-native" {
  interface ViewProps {
    className?: string;
  }
  interface TextProps {
    className?: string;
  }
  interface PressableProps {
    className?: string;
  }
}
