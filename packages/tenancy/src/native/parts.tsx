import { Image, Text, View } from "react-native";

/** Initials on the tenant's brand colour, or its logo — the app's Crest has the shield frame. */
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
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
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
