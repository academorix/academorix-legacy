import { Spinner, useThemeColor } from "heroui-native";

import { busySpinnerColor, type BusyButtonVariant } from "@/src/components/ui/busy-button-model";

/**
 * Pending spinner inside a button, in the colour the button's variant gives its label (the accent's paired
 * foreground on the primary button, the default foreground on the neutral ones, the danger pair on the danger
 * ones), so it reads on every fill in light and dark. A button shows it through `BusyButton` (ACA-3100), which puts
 * it in place of the label and keeps the width; it is not placed beside or over a visible label.
 */
export function ButtonSpinner({ variant }: { variant?: BusyButtonVariant } = {}) {
  const color = useThemeColor(busySpinnerColor(variant));
  return <Spinner size="sm" color={color} />;
}
