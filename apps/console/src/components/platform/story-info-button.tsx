import { CircleInfo } from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
import { useLocation } from "react-router";

import { useI18n } from "@/lib/i18n";

import { OPEN_HELP_EVENT } from "./events";
import { useStories } from "./story-host";

/*
 * The info / replay icon beside a page title (spec 053): replays the section's story, or opens
 * the page help when the section has none. Hidden while the `walkthroughs` flag is off.
 */
export function StoryInfoButton({ title }: { title: string }) {
  const { t } = useI18n();
  const stories = useStories();
  const { pathname } = useLocation();
  if (!stories?.enabled) return null;
  const story = stories.storyFor(pathname);
  return (
    <Tooltip delay={200}>
      <Tooltip.Trigger>
        <Button
          isIconOnly
          aria-label={t("tours.info.label", { page: title })}
          className="size-8 shrink-0 text-muted"
          data-testid="story-info-button"
          size="sm"
          variant="ghost"
          onPress={() =>
            story
              ? stories.open(story, "info_button")
              : window.dispatchEvent(new Event(OPEN_HELP_EVENT))
          }
        >
          <CircleInfo aria-hidden className="size-4" />
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Content placement="bottom">{t("tours.info.label", { page: title })}</Tooltip.Content>
    </Tooltip>
  );
}
