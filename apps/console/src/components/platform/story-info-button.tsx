import { useLocation } from "react-router";

import { OPEN_HELP_EVENT } from "./events";
import { InlineHelp } from "./inline-help";
import { useStories } from "./story-host";

/*
 * The info / replay icon beside a page title (spec 053): replays the section's story, or opens
 * the page help when the section has none. Hidden while the `walkthroughs` flag is off.
 */
export function StoryInfoButton({ title }: { title: string }) {
  const stories = useStories();
  const { pathname } = useLocation();
  if (!stories?.enabled) return null;
  const story = stories.storyFor(pathname);
  return (
    <InlineHelp
      label={title}
      learnMore={{
        onPress: () =>
          story
            ? stories.open(story, "info_button")
            : window.dispatchEvent(new Event(OPEN_HELP_EVENT)),
      }}
      testId="story-info-button"
    />
  );
}
