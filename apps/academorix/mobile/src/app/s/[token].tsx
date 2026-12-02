import type { ShareSnapshot } from "@academorix/api";
import { usePublicShare } from "@academorix/api/react";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Flag, Target, Trophy, type LucideIcon } from "lucide-react-native";
import { Text } from "react-native";

import { SharePicture } from "@/src/components/share/share-picture";
import { Empty } from "@/src/components/ui/empty";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { useI18n } from "@/src/components/i18n/i18n";

const ICON: Record<ShareSnapshot["kind"], LucideIcon> = {
  card: Trophy,
  award: Trophy,
  goal: Target,
  match: Flag,
};

/**
 * A shared link opened in the app (`https://academorix.com/s/<token>` or `/ar/s/<token>` —
 * universal / app links; `+native-intent.tsx` folds the Arabic path onto this route). Public
 * like the landing's page: it shows the server's snapshot and nothing else, signed in or not.
 * An unknown, expired or revoked token answers `null`, with no reason given.
 */
export default function SharedScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const q = usePublicShare(token || null);
  const { t, format } = useI18n();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.shared")}>
      {(s) => (
        <Screen>
          <Stack.Screen options={{ title: t("mobile.share.page.title") }} />
          {s ? (
            <>
              <SharePicture
                icon={ICON[s.kind]}
                eyebrow={s.sportName}
                headline={s.headline}
                detail={s.detail}
                name={s.displayName}
                date={format.date(s.achievedOn, "medium")}
              />
              <Text className="font-body text-xs text-muted">
                {t("mobile.share.page.expires", { date: format.date(s.expiresAt, "medium") })}
              </Text>
            </>
          ) : (
            <Empty illustration="team-pennant" title={t("mobile.share.page.expired")} />
          )}
          <Button variant="secondary" onPress={() => router.replace("/")}>
            <Button.Label>{t("mobile.share.page.home")}</Button.Label>
          </Button>
        </Screen>
      )}
    </QueryState>
  );
}
