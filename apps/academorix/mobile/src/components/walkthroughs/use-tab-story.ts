import { isStoryDue, pickStory, whatsNewDue, type Persona } from "@academorix/domain";
import { router, useSegments } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { storyGate } from "@/src/functions/story-gate.function";

import type { MobileTab } from "./stories";
import { useStories } from "./use-stories";

/** Route group (the tab's folder) → the tab a story belongs to. */
const TAB_OF_GROUP: Record<string, MobileTab> = {
  "(today)": "today",
  "(roster)": "roster",
  "(plans)": "plans",
  "(home)": "home",
  "(schedule)": "schedule",
  "(progress)": "progress",
  "(payments)": "payments",
  "(family)": "family",
  "(goals)": "goals",
  "(me)": "me",
};

// Foreground sessions for the presenter lock (Requirement 5.9).
AppState.addEventListener("change", (s) =>
  s === "active" ? storyGate.foreground(Date.now()) : storyGate.background(Date.now()),
);

/** Wait for the tab's first content to settle before a story covers it. */
// shortcut: fixed delay, not "first data rendered" (spec 053 5.1); upgrade when tabs expose a ready signal.
const SETTLE_MS = 1200;

/**
 * Mounted by each persona tab layout. When a tab of this persona is focused and its story is
 * Due, presents the Story Screen once the tab has settled — unless the presenter lock refuses.
 * The layout's segments name the tab, so a sheet, the onboarding run or any other route on top
 * (a different first segment) never gets a story over it (Requirement 5.10).
 */
export function usePersonaTabStory(persona: Persona) {
  const segments = useSegments() as string[];
  const { enabled, viewer, seen, ready, accountCreatedAt, catalogue, releaseNotes } = useStories();
  const tab = segments[0] === persona ? TAB_OF_GROUP[segments[1] ?? ""] : undefined;

  useEffect(() => {
    if (!enabled || !ready || !tab) return;
    const story = pickStory(catalogue, `mobile:${persona}:${tab}`, viewer);
    const due = story && isStoryDue(catalogue, story, viewer, seen) ? story : null;
    // Row 15.49: "What's new" takes a turn only when no story is due, under the same presenter lock.
    // A release that shipped before the account was made is not news (ACA-2229).
    if (!due && !whatsNewDue("mobile", seen, accountCreatedAt, releaseNotes)) return;
    const timer = setTimeout(() => {
      const now = Date.now();
      if (!storyGate.canPlay(now)) return;
      storyGate.markPlayed(now);
      if (due)
        router.push({ pathname: "/story/[id]", params: { id: due.id, trigger: "first_visit" } });
      else router.push("/whats-new");
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [enabled, ready, tab, persona, viewer, seen, accountCreatedAt, catalogue, releaseNotes]);
}
