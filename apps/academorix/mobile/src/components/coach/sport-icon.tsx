import { View } from "react-native";

import { Pictogram } from "@/src/components/brand/pictogram";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { sportPictogram } from "@/src/functions/programme.function";

/** The sport's brand pictogram on a neutral tile (sport selection, team and event headers). */
export function SportIcon({ sportKey, size = 24 }: { sportKey: string; size?: 24 | 32 | number }) {
  const { t } = useI18n();
  const cfg = localizedSport(t, sportKey);
  const glyph = size >= 28 ? 32 : 24;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={cfg.name}
      className="items-center justify-center rounded-md bg-surface-secondary"
      style={{ width: glyph + 16, height: glyph + 16 }}
    >
      <Pictogram name={sportPictogram(sportKey)} size={glyph} />
    </View>
  );
}
