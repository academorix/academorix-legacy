import { useFlag } from "@academorix/api/react";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { Icon } from "@/components/ui/icon";
import { Rise } from "@/components/ui/rise";
import { StripeRow } from "@/components/ui/stripe-row";
import { useI18n } from "@/lib/i18n";
import { programmeOf } from "@/lib/programme";

/**
 * The way into skills challenges (AI scope wave 2): on the coach's Today and on a child's
 * development screen. Renders nothing while `video.skillsChallenges` is off. A stripe row in the
 * child's programme when the screen knows it (a sport key), else the accent.
 */
export function SkillsLink({
  programme,
  index,
}: {
  programme?: string | null;
  /** Position in the screen's arrival order; given, the row rises in (nothing is drawn while the flag is off). */
  index?: number;
}) {
  const { t } = useI18n();
  const on = useFlag("video.skillsChallenges") === true;
  if (!on) return null;
  const row = (
    <StripeRow
      testID="skills.link"
      programme={programme ? programmeOf(programme) : undefined}
      title={t("mobile.skills.title")}
      subtitle={t("mobile.skills.linkSub")}
      accessibilityLabel={t("mobile.skills.linkA11y")}
      leading={<Pictogram name="report" size={24} color="muted" />}
      trailing={<Icon as={ChevronRight} mirror size={18} color="muted" />}
      onPress={() => router.push("/development/skills")}
    />
  );
  return index === undefined ? row : <Rise index={index}>{row}</Rise>;
}
