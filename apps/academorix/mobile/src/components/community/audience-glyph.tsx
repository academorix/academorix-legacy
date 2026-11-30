import type { CommunityAudience } from "@academorix/api";
import { Users } from "lucide-react-native";

import { Pictogram, type PictogramColor } from "@/src/components/brand/pictogram";
import { Icon } from "@/src/components/ui/icon";
import { sportPictogram } from "@/src/functions/programme.function";

/**
 * The glyph of an audience chip: the brand sport pictogram when the audience is a team with a
 * sport (`sportKey`, the same lookup as event cards), the generic people glyph otherwise.
 * Decorative: the chip's label already names the audience.
 */
export function AudienceGlyph({
  audience,
  color = "muted",
  rawColor,
}: {
  audience: Pick<CommunityAudience, "sportKey">;
  color?: PictogramColor;
  rawColor?: string;
}) {
  if (audience.sportKey)
    return (
      <Pictogram
        name={sportPictogram(audience.sportKey)}
        size={16}
        color={color}
        {...(rawColor ? { rawColor } : {})}
      />
    );
  return <Icon as={Users} size={12} color={color} {...(rawColor ? { rawColor } : {})} />;
}
