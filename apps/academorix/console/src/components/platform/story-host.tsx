import { MODULE_KEYS } from "@academorix/api";
import { useFlag, usePlatformGuides } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { isStoryDue, pickStory, type Viewer } from "@academorix/domain";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  lazy,
  Suspense,
} from "react";
import { useLocation, useNavigate } from "react-router";

import { useCanOpen } from "@/functions/access.function";
import { moduleOn } from "@/functions/config.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useDeferredCatalog, useI18n } from "@/components/i18n/i18n";
import { runStoryAction, storyActionAvailable } from "@/components/walkthroughs/actions";
import {
  consoleFirstVisitHeld,
  consoleSectionOf,
  FIRST_VISIT_OUTCOME_ON_OPEN,
  storyEndWrites,
} from "@/components/walkthroughs/first-visit";
import type { ConsoleRoleKey, ConsoleStory } from "@/components/walkthroughs/model";
import type * as StoriesExports from "@/components/walkthroughs/stories";
import { useConsoleTours } from "@/components/walkthroughs/use-console-tours";

import { OPEN_HELP_EVENT } from "./events";
import { modalOverlayOpen } from "./overlay-open";
import type { StoryEnd } from "./story-dialog";

type StoriesModule = typeof StoriesExports;

// Loaded on demand (spec 053 Req 10.2): the dialog is not in the shell chunk.
const StoryDialog = lazy(() => import("./story-dialog").then((m) => ({ default: m.StoryDialog })));

/*
 * Walkthrough stories on the console (spec 053), behind the `walkthroughs` flag. The provider
 * (mounted once in the shell) opens a section's story on the first visit, lets the page-title
 * info button replay it, and records what happened (Seen Record + analytics).
 *
 * A visit opens at most one story per page load, never over another dialog, and a story that is
 * skipped or finished is not shown again until its `version` is bumped. A first-visit story is
 * recorded the moment it opens (ACA-2646), so a reload or a closed tab mid-story never brings it
 * back on page load; the page-title info button still replays it.
 */

export type StoryTrigger = "first_visit" | "info_button" | "settings";

interface StoriesApi {
  /** The flag is on: the info button and Preferences → Tours show. */
  enabled: boolean;
  /** The story that explains `pathname`'s section for this viewer, or null. */
  storyFor(pathname: string): ConsoleStory | null;
  open(story: ConsoleStory, trigger: StoryTrigger): void;
}

const Ctx = createContext<StoriesApi | null>(null);

/** The stories API, or null outside the shell. */
export const useStories = () => useContext(Ctx);

/** Any open drawer, sheet or modal (the Assistant included) holds a story back (ACA-2188). */
const blocked = () => modalOverlayOpen();

export function StoryProvider({ children }: { children: ReactNode }) {
  const enabled = useFlag("walkthroughs");
  const tours = useConsoleTours();
  const canOpen = useCanOpen();
  const role = useConsoleSession().me?.consoleRole ?? null;
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const track = useTrack();
  const [active, setActive] = useState<{
    story: ConsoleStory;
    trigger: StoryTrigger;
    startedAt: number;
  } | null>(null);
  const shownThisLoad = useRef(false);
  // The story copy (`story.*`) is its own catalogue chunk, fetched with the definitions.
  const storyCopy = useDeferredCatalog("story", enabled);
  const { locale } = useI18n();
  // The platform tours Ops manages (`/assistant/guides/platform`); an error or no answer leaves the code's stories.
  const platform = usePlatformGuides("console", enabled);

  const viewer = (): Viewer<ConsoleRoleKey, ConsoleStory["module"] & string> => ({
    roles: role ? [role as ConsoleRoleKey] : [],
    modulesEnabled: new Set(MODULE_KEYS.filter((k) => moduleOn(k))),
    canOpen,
    autoplay: tours.autoplay,
  });

  // The story definitions load once walkthroughs are on, not with the console's first page
  // (row 30, bundle budget). Until they arrive no story is due, as during the settle delay.
  const [storiesModule, setStoriesModule] = useState<StoriesModule | null>(null);
  useEffect(() => {
    if (!enabled || storiesModule) return;
    let live = true;
    void import("@/components/walkthroughs/stories").then((m) => {
      if (live) setStoriesModule(m);
    });
    return () => {
      live = false;
    };
  }, [enabled, storiesModule]);
  const platformTours = platform.data?.tours;
  const stories = useMemo(
    () => (storiesModule ? storiesModule.consoleStoriesWith(platformTours, locale) : null),
    [storiesModule, platformTours, locale],
  );

  const storyFor = useCallback(
    (path: string) => {
      const section = consoleSectionOf(path);
      return enabled && section && stories ? pickStory(stories, section, viewer()) : null;
    },
    // viewer() reads the live module set on purpose; role / canOpen / autoplay are its inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, stories, role, canOpen, tours.autoplay],
  );

  const open = useCallback(
    (story: ConsoleStory, trigger: StoryTrigger) => {
      setActive({ story, trigger, startedAt: Date.now() });
      track("story_shown", {
        story_id: story.id,
        surface: "console",
        trigger,
        version: story.version,
        slide_count: story.slides.length,
      });
    },
    [track],
  );

  // First visit to a section: open its story once the page has had a moment to settle. Opening it
  // is seeing it: the Seen Record (settings, user scope) is written at once, so it opens once.
  const { ready, seen, accountCreatedAt, markSeen } = tours;
  useEffect(() => {
    if (!enabled || !ready || active || shownThisLoad.current) return;
    const story = storyFor(pathname);
    if (!story || !stories || !isStoryDue(stories, story, viewer(), seen)) return;
    // A brand-new account's first dashboard belongs to the onboarding (ACA-2229).
    if (consoleFirstVisitHeld(story.surface, accountCreatedAt, Date.now())) return;
    const timer = window.setTimeout(() => {
      if (blocked()) return;
      shownThisLoad.current = true;
      open(story, "first_visit");
      void markSeen(story.id, story.version, FIRST_VISIT_OUTCOME_ON_OPEN);
    }, 900);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ready, active, pathname, seen, accountCreatedAt, storyFor, open, markSeen]);

  // Retry a write that failed earlier, whenever the tab comes back to the front.
  const { sync } = tours;
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [sync]);

  const onEnd = (end: StoryEnd) => {
    if (!active) return;
    const { story, trigger, startedAt } = active;
    setActive(null);
    const completed = end.method === "done" || end.method === "learn" || end.method === "cta";
    if (end.method === "skip" || end.method === "close" || end.method === "escape")
      track("story_skipped", {
        story_id: story.id,
        surface: "console",
        trigger,
        slide_index: end.slideIndex,
        method: end.method,
      });
    else
      track("story_completed", {
        story_id: story.id,
        surface: "console",
        trigger,
        version: story.version,
        seconds: Math.round((Date.now() - startedAt) / 1000),
      });
    // A replay of an already-seen version writes nothing (no history or audit noise); a first-visit
    // story recorded on opening is upgraded when the member finishes it.
    if (
      storyEndWrites({
        prior: tours.seen[story.id],
        version: story.version,
        firstVisit: trigger === "first_visit",
        completed,
      })
    )
      void tours.markSeen(story.id, story.version, completed ? "completed" : "skipped");

    // After the dialog has gone, so focus lands on the destination, not on a closing modal.
    window.setTimeout(() => {
      if (end.method === "learn")
        window.dispatchEvent(new CustomEvent(OPEN_HELP_EVENT, { detail: { category: "story" } }));
      if (end.method !== "cta") return;
      const cta = story.slides[end.slideIndex]?.cta;
      if (!cta) return;
      track("story_cta_tapped", {
        story_id: story.id,
        surface: "console",
        cta_id: cta.id,
        cta_kind: cta.kind,
      });
      if (cta.kind === "route") void navigate(cta.href);
      else runStoryAction(cta.action, (path) => void navigate(path));
    }, 0);
  };

  const api = useMemo<StoriesApi>(() => ({ enabled, storyFor, open }), [enabled, storyFor, open]);

  return (
    <Ctx.Provider value={api}>
      {children}
      {active && storyCopy ? (
        <Suspense fallback={null}>
          <StoryDialog
            key={active.story.id}
            ctaAvailable={(c) =>
              c.kind === "route" ? canOpen(c.href) : storyActionAvailable(c.action, canOpen)
            }
            story={active.story}
            onEnd={onEnd}
            onSlide={(index, advance) =>
              track("story_slide_viewed", {
                story_id: active.story.id,
                surface: "console",
                slide_index: index,
                advance,
              })
            }
          />
        </Suspense>
      ) : null}
    </Ctx.Provider>
  );
}
