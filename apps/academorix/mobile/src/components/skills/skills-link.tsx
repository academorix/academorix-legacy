import { useFlag } from "@academorix/api/react";

import { Pictogram } from "@/src/components/brand/pictogram";
import { LinkCard } from "@/src/components/ui/link-card";
import { Rise } from "@/src/components/ui/rise";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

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
    <LinkCard
      testID="skills.link"
      stripe
      programme={programme ? programmeOf(programme) : undefined}
      title={t("mobile.skills.title")}
      description={t("mobile.skills.linkSub")}
      accessibilityLabel={t("mobile.skills.linkA11y")}
      leading={<Pictogram name="report" size={24} color="muted" />}
      href="/development/skills"
    />
  );
  return index === undefined ? row : <Rise index={index}>{row}</Rise>;
}
