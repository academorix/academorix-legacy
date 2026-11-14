import { useAssistantAvailability, useSavedGuides } from "@academorix/api/react";
import { router } from "expo-router";
import { Button, ListGroup } from "heroui-native";
import { Text } from "react-native";

import { assistantGuideSteps, playGuide } from "@/components/guides/guide-host";
import { GuideTarget } from "@/components/guides/guide-target";
import { AiMark } from "@/components/ui/ai-mark";
import { Screen } from "@/components/ui/screen";
import type { AcademorixMessageKey } from "@/lib/message";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { useStories } from "@/walkthroughs/use-stories";

/**
 * Settings → Replay tours: the persona's available tab stories; tapping one plays it. "Show me
 * around" walks this screen with the one guide player (plan §15), and the academy's saved guides
 * (`ai.guides`, narrowed by the server to this person) play the same way.
 */
export default function Tours() {
  const { t } = useI18n();
  const { replayable } = useStories();
  const { persona } = useSession();
  const availability = useAssistantAvailability(true);
  const guidesOn = availability.data?.features?.guides === true;
  const saved = useSavedGuides("mobile", guidesOn);

  const showAround = () =>
    playGuide([
      {
        kind: "spotlight",
        pathname: null,
        anchor: "tours.welcome",
        title: t("mobile.guides.anchor.welcome"),
        body: t("mobile.tours.welcomeBody"),
      },
      {
        kind: "spotlight",
        pathname: null,
        anchor: "tours.list",
        title: t("mobile.guides.anchor.tours"),
        body: t("mobile.guides.replayHint"),
      },
    ]);

  return (
    <Screen contentClassName="gap-4">
      <Button
        accessibilityLabel={t("mobile.guides.start")}
        size="sm"
        variant="secondary"
        onPress={showAround}
      >
        <Button.Label>{t("mobile.guides.start")}</Button.Label>
      </Button>
      <GuideTarget guideId="tours.welcome">
        <ListGroup className="rounded-md">
          <ListGroup.Item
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
      </GuideTarget>
      <GuideTarget guideId="tours.list">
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
                    <ListGroup.ItemTitle className="font-body-semibold">
                      {title}
                    </ListGroup.ItemTitle>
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
      </GuideTarget>
      {guidesOn && saved.data?.guides.length ? (
        <ListGroup className="rounded-md">
          {saved.data.guides.map((g) => (
            <ListGroup.Item
              key={g.id}
              testID={`tours.guide.${g.id}`}
              accessibilityRole="button"
              accessibilityLabel={`${g.title}. ${t("mobile.guides.start")}`}
              onPress={() =>
                playGuide(
                  assistantGuideSteps(
                    g.guide,
                    persona,
                    (k) => t.dynamic(k, ""),
                    (place) => t("mobile.guides.goTo", { place }),
                  ),
                )
              }
            >
              <ListGroup.ItemPrefix>
                <AiMark size={16} />
              </ListGroup.ItemPrefix>
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle className="font-body-semibold">{g.title}</ListGroup.ItemTitle>
              </ListGroup.ItemContent>
              <ListGroup.ItemSuffix />
            </ListGroup.Item>
          ))}
        </ListGroup>
      ) : null}
    </Screen>
  );
}
