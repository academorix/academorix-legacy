import { router } from "expo-router";
import { ListGroup } from "heroui-native";
import { Text } from "react-native";

import type { AcademorixMessageKey } from "@/lib/message";
import { Screen } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";
import { useStories } from "@/walkthroughs/use-stories";

/** Settings → Replay tours: the persona's available tab stories; tapping one plays it. */
export default function Tours() {
  const { t } = useI18n();
  const { replayable } = useStories();
  return (
    <Screen contentClassName="gap-4">
      <ListGroup className="rounded-md">
        <ListGroup.Item
          testID="tours.welcome"
          accessibilityRole="button"
          accessibilityLabel={`${t("mobile.tours.welcome")}. ${t("mobile.tours.welcomeBody")}`}
          onPress={() => router.push({ pathname: "/welcome", params: { replay: "1" } })}
        >
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">
              {t("mobile.tours.welcome")}
            </ListGroup.ItemTitle>
            <ListGroup.ItemDescription className="font-body">
              {t("mobile.tours.welcomeBody")}
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix />
        </ListGroup.Item>
      </ListGroup>
      {replayable.length ? (
        <ListGroup className="rounded-md">
          {replayable.map((s) => {
            const title = t(`mobile.tab.${s.surface.split(":")[2]}` as AcademorixMessageKey);
            const slides = t("mobile.tours.slides", { count: s.slides.length });
            return (
              <ListGroup.Item
                key={s.id}
                testID={`tours.play.${s.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${title}. ${slides}`}
                onPress={() =>
                  router.push({
                    pathname: "/story/[id]",
                    params: { id: s.id, trigger: "settings" },
                  })
                }
              >
                <ListGroup.ItemContent>
                  <ListGroup.ItemTitle className="font-body-semibold">{title}</ListGroup.ItemTitle>
                  <ListGroup.ItemDescription className="font-body">
                    {slides}
                  </ListGroup.ItemDescription>
                </ListGroup.ItemContent>
                <ListGroup.ItemSuffix />
              </ListGroup.Item>
            );
          })}
        </ListGroup>
      ) : (
        <Text className="px-1 font-body text-sm text-muted">{t("mobile.tours.empty")}</Text>
      )}
    </Screen>
  );
}
