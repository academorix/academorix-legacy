import { initialsOf } from "@academorix/ui/names";
import { Image, Text, View } from "react-native";

/**
 * The academy's letters on its brand colour, or its logo — the app's Crest has the shield frame. An
 * academy is not a person, so it keeps letters, from the one shared rule (`initialsOf`,
 * `@academorix/ui/names`).
 */
export function TenantMark({
  name,
  color,
  logoUrl,
  size = 36,
}: {
  name: string;
  color: string;
  logoUrl: string | null;
  size?: number;
}) {
  if (logoUrl)
    return (
      <Image
        accessibilityIgnoresInvertColors
        source={{ uri: logoUrl }}
        style={{ width: size, height: size, borderRadius: 8 }}
      />
    );
  const initials = initialsOf(name);
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      className="items-center justify-center rounded-md"
      style={{ width: size, height: size, backgroundColor: color }}
    >
      <Text className="font-body-bold text-white" style={{ fontSize: size * 0.38 }}>
        {initials}
      </Text>
    </View>
  );
}

/** A plain check mark (✓) — colour is never the only signal; the row also says "current". */
export function Check() {
  return (
    <Text accessible={false} className="font-body-bold text-base text-success">
      ✓
    </Text>
  );
}
