/*
 * The resolved colour of a programme tone (or the accent for an academy-wide thing), for the kit
 * pieces that take a colour string (`ProgressRing`, `SpeedBars`). One hook, so no screen resolves
 * `programmeTone(...).colorVar` itself. Falls back to the accent while the variable is unresolved.
 */
import { useThemeColor } from "heroui-native";
import { useCSSVariable } from "uniwind";

import { programmeTone } from "@/src/components/brand/programme-tone";

/** A sport key or a programme name; none = the accent. */
export function useToneColour(key?: string | null): string {
  const accent = useThemeColor("accent");
  const resolved = useCSSVariable(programmeTone(key).colorVar);
  return typeof resolved === "string" ? resolved : accent;
}
