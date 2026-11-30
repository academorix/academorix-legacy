import type { LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { Wordmark } from "@/src/components/brand/wordmark";
import { Icon } from "@/src/components/ui/icon";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { useT } from "@/src/components/i18n/i18n";

/**
 * The branded picture for an award, a goal achieved or a match result — what `ShareSheet`
 * snapshots. It takes only safe, already-decided strings: the public name ("Omar K."), never a
 * full name, academy, branch, group, venue or school. The player card uses its own design.
 */
export function SharePicture({
  icon,
  eyebrow,
  headline,
  detail,
  name,
  date,
}: {
  icon: LucideIcon;
  /** The sport ("Football"). */
  eyebrow: string | null;
  headline: string;
  detail: string | null;
  /** The public name; null for a team share. */
  name: string | null;
  date: string;
}) {
  const t = useT();
  return (
    <View className="gap-4 overflow-hidden rounded-lg border border-border bg-surface p-5">
      <View className="h-1.5 w-16 rounded-full bg-accent" />
      <View className="flex-row items-center gap-3">
        <View className="size-12 items-center justify-center rounded-full bg-accent">
          <Icon as={icon} size={24} color="accent-foreground" />
        </View>
        <View className="flex-1 gap-0.5">
          {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
          {name ? (
            <Text className="font-heading-semibold text-lg text-foreground">{name}</Text>
          ) : null}
        </View>
      </View>
      <View className="gap-1">
        <Title className="text-[26px] leading-[28px]">{headline}</Title>
        {detail ? <Text className="font-body text-base text-foreground">{detail}</Text> : null}
        <Text className="font-body text-sm text-muted">{date}</Text>
      </View>
      <View className="flex-row items-center justify-between">
        <Text className="font-body text-xs text-muted">{t("mobile.share.madeWith")}</Text>
        <Wordmark height={20} />
      </View>
    </View>
  );
}
