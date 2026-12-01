import { useAssistantAvailability, useSavedGuides } from "@academorix/api/react";
import { Button, ListGroup } from "heroui-native";

import { assistantGuideSteps, playGuide } from "@/src/components/guides/guide-host";
import { GuideTarget } from "@/src/components/guides/guide-target";
import { Empty } from "@/src/components/ui/empty";
import { AiMark } from "@/src/components/ui/ai-mark";
import { NavRow } from "@/src/components/ui/nav-row";
import { Screen } from "@/src/components/ui/screen";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSession } from "@/src/components/session/session";
import { useStories } from "@/src/components/walkthroughs/use-stories";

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
    <Screen
      contentClassName="gap-4"
      onRefresh={() => Promise.all([availability.refetch(), guidesOn ? saved.refetch() : null])}
    >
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
          <NavRow
            title={t("mobile.tours.welcome")}
            description={t("mobile.tours.welcomeBody")}
            labelJoin="period"
            chevron="heroui"
            href={{ pathname: "/welcome", params: { replay: "1" } }}
          />
        </ListGroup>
      </GuideTarget>
      <GuideTarget guideId="tours.list">
        {replayable.length ? (
          <ListGroup className="rounded-md">
            {replayable.map((s) => {
              const title = t(`mobile.tab.${s.surface.split(":")[2]}` as AcademorixMessageKey);
              const slides = t("mobile.tours.slides", { count: s.slides.length });
              return (
                <NavRow
                  key={s.id}
                  testID={`tours.play.${s.id}`}
                  title={title}
                  description={slides}
                  labelJoin="period"
                  chevron="heroui"
                  href={{
                    pathname: "/story/[id]",
                    params: { id: s.id, trigger: "settings" },
                  }}
                />
              );
            })}
          </ListGroup>
        ) : (
          <Empty compact pictogram="next" title={t("mobile.tours.empty")} />
        )}
      </GuideTarget>
      {guidesOn && saved.data?.guides.length ? (
        <ListGroup className="rounded-md">
          {saved.data.guides.map((g) => (
            <NavRow
              key={g.id}
              testID={`tours.guide.${g.id}`}
              title={g.title}
              leading={<AiMark size={16} />}
              chevron="heroui"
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
            />
          ))}
        </ListGroup>
      ) : null}
    </Screen>
  );
}
