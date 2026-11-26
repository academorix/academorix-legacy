import { Gesture } from "react-native-gesture-handler";

/*
 * Lower-case builders for the gesture-handler gestures. A screen builds its gestures while it
 * renders; calling `Gesture.Tap()` there reads as a component call to the React lint rules
 * (capitalized-calls), so the screens call these named functions instead. Same objects, same
 * options: each one is the library call and nothing else.
 */
export const tapGesture = () => Gesture.Tap();
export const panGesture = () => Gesture.Pan();
export const longPressGesture = () => Gesture.LongPress();
export const exclusiveGestures = (...g: Parameters<typeof Gesture.Exclusive>) =>
  Gesture.Exclusive(...g);
export const raceGestures = (...g: Parameters<typeof Gesture.Race>) => Gesture.Race(...g);
