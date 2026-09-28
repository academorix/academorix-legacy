import { Spinner, useThemeColor } from "heroui-native";

/** Pending spinner inside a primary (accent) button — takes the accent's paired foreground. */
export function ButtonSpinner() {
  const color = useThemeColor("accent-foreground");
  return <Spinner size="sm" color={color} />;
}
