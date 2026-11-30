import { Button } from "heroui-native";
import { X } from "lucide-react-native";
import { Text, View } from "react-native";

import { Face } from "@/src/components/ui/staff-avatar";
import { Icon } from "@/src/components/ui/icon";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Eyebrow } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The head of the assessment sheet (kit: tone pool, face): the programme's tone pool behind the
 * top, the athlete's drawn character on the programme-toned kit tile, the sport and team as the
 * eyebrow, "Assess <name>" as the title and a close target. The athlete is hidden from assistive
 * tech as a picture: the name is read once, in the title.
 */
export function AssessHead({
  athleteId,
  athleteName,
  sportKey,
  sportName,
  teamName,
  onClose,
}: {
  athleteId: string;
  athleteName: string;
  sportKey: string;
  sportName: string;
  teamName: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [first = "", ...rest] = athleteName.split(" ");
  return (
    <View className="overflow-hidden border-b border-border">
      <ToneGlow testID="coach.assess.glow" programme={sportKey} height={112} />
      <View className="flex-row items-center gap-3 px-4 pb-4 pt-4">
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Face
            kind="athlete"
            size="lg"
            firstName={first}
            lastName={rest.join(" ")}
            seed={athleteId}
            sportKey={sportKey}
          />
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Eyebrow numberOfLines={1}>{`${sportName} · ${teamName}`}</Eyebrow>
          <Text
            accessibilityRole="header"
            numberOfLines={2}
            maxFontSizeMultiplier={1.6}
            className="font-heading-semibold text-xl text-foreground"
          >
            {t("mobile.coach.assess.title", { name: athleteName })}
          </Text>
        </View>
        <Button
          isIconOnly
          size="sm"
          variant="secondary"
          testID="coach.assess.close"
          accessibilityLabel={t("mobile.coach.assess.closeLabel")}
          onPress={onClose}
          className="size-11"
        >
          <Icon as={X} size={18} />
        </Button>
      </View>
    </View>
  );
}
