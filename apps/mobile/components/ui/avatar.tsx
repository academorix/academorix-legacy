import { Text, View } from "react-native";

import { Image } from "./styled";

const SIZES = {
  sm: { box: "size-8", text: "text-xs" },
  md: { box: "size-11", text: "text-sm" },
  lg: { box: "size-16", text: "text-xl" },
  xl: { box: "size-24", text: "text-3xl" },
} as const;

/** Photo when we have one (and photo consent allows), else deterministic initials. */
export function Avatar({
  firstName,
  lastName,
  photoUrl,
  size = "md",
  seed,
}: {
  firstName: string;
  lastName: string;
  photoUrl?: string | null;
  size?: keyof typeof SIZES;
  seed?: string;
}) {
  const s = SIZES[size];
  const label = `${firstName} ${lastName}`;
  if (photoUrl)
    return (
      <Image
        source={{ uri: photoUrl }}
        accessibilityLabel={label}
        className={`${s.box} rounded-full bg-surface-secondary`}
      />
    );
  // Initials stay neutral: programme colours are for tags, calendar tabs and chart series only.
  void seed;
  return (
    <View
      accessible
      accessibilityLabel={label}
      className={`${s.box} items-center justify-center rounded-full border border-border bg-surface-tertiary`}
    >
      <Text className={`font-body-semibold text-foreground ${s.text}`}>
        {firstName.charAt(0)}
        {lastName.charAt(0)}
      </Text>
    </View>
  );
}
