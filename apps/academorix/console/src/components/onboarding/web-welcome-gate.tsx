import { useTrack } from "@academorix/analytics/react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

import { deviceStationOwner } from "@/functions/kiosk-guard.function";
import { SUPPORT_SESSION_AT_LOAD } from "@/functions/support-session.function";
import {
  WELCOME_CAP_MS,
  WELCOME_DECIDE_MS,
  WELCOME_STORY_ID,
  WELCOME_VERSION,
  HEADING_RETRY_MS,
  HEADING_TRIES,
  clearLinkEntry,
  focusMainHeading,
  noteLinkEntry,
  welcomeDecision,
  welcomeEvent,
  welcomeOutcome,
  welcomeSeen,
  type MarkerStorage,
  type WelcomeEnd,
} from "@/functions/web-welcome-model";
import { useConsoleTours } from "@/components/walkthroughs/use-console-tours";

/*
 * The web console's first-open welcome (ACA-2835; `lib/web-welcome-model.ts` decides). Mounted
 * once inside the signed-in console, it covers the console for at most three seconds with the
 * desktop app's brand opening, silent, then records it in the member's `tours.seen`. The opening
 * itself is its own chunk, loaded only when it plays. When it closes, focus moves to the page's
 * main heading (`focusMainHeading`). The desktop build has its own welcome.
 */

const WebWelcome = __DESKTOP__ ? null : lazy(() => import("./web-welcome"));

function tabStorage(): MarkerStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Read once, when the console's code first runs: was this tab opened from a link? */
const LINK_ENTRY =
  !__DESKTOP__ && typeof window !== "undefined"
    ? noteLinkEntry(tabStorage(), window.location.pathname, window.location.search)
    : false;

const prefersReducedMotion = (): boolean => {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

type Phase = "deciding" | "playing" | "over";

export function WebWelcomeGate() {
  const tours = useConsoleTours();
  const track = useTrack();
  const { pathname, search } = useLocation();
  // Where the console was first shown in this page load: a home page's redirect does not count.
  const [first] = useState(() => ({ path: pathname, search }));
  const [phase, setPhase] = useState<Phase>("deciding");
  const [late, setLate] = useState(false);
  const shownAt = useRef(0);
  const ended = useRef(false);
  const played = useRef(false);
  const { ready, seen, autoplay, markSeen } = tours;

  const decision =
    phase === "deciding"
      ? welcomeDecision({
          desktop: __DESKTOP__,
          supportSession: SUPPORT_SESSION_AT_LOAD,
          stationOnDevice: deviceStationOwner() !== null,
          path: first.path,
          search: first.search,
          linkEntry: LINK_ENTRY,
          seen: ready ? welcomeSeen(seen) : null,
          autoplay,
        })
      : null;

  /** Records how it ended (once): the member's Seen Record and the event. */
  const record = useCallback(
    (how: WelcomeEnd) => {
      if (ended.current) return;
      ended.current = true;
      void markSeen(WELCOME_STORY_ID, WELCOME_VERSION, welcomeOutcome(how));
      const event = welcomeEvent(
        how,
        how === "link" ? 0 : performance.now() - shownAt.current,
        prefersReducedMotion(),
      );
      if (event.name === "welcome_seen") track(event.name, event.props);
      else track(event.name, event.props);
    },
    [markSeen, track],
  );
  const finish = useCallback(
    (how: WelcomeEnd) => {
      record(how);
      setPhase("over");
    },
    [record],
  );

  // Decided, once: play it, or let it be for this page load. A link's record (below) makes the
  // member's state "seen", which then decides "none".
  if (phase === "deciding" && (decision === "play" || decision === "none"))
    setPhase(decision === "play" && !late && WebWelcome ? "playing" : "over");

  // The member's seen state must arrive soon after the console opens, or not on this load.
  useEffect(() => {
    if (phase !== "deciding") return;
    const id = window.setTimeout(() => setLate(true), WELCOME_DECIDE_MS);
    return () => window.clearTimeout(id);
  }, [phase]);

  // A decision spends the tab's link marker; a link records the welcome as skipped, unplayed.
  useEffect(() => {
    if (decision === null || decision === "wait") return;
    clearLinkEntry(tabStorage());
    if (decision === "mark") record("link");
  }, [decision, record]);

  // Three seconds at most, counted from the moment it covers the console.
  useEffect(() => {
    if (phase !== "playing") return;
    shownAt.current = performance.now();
    played.current = true;
    const id = window.setTimeout(() => finish("end"), WELCOME_CAP_MS);
    return () => window.clearTimeout(id);
  }, [phase, finish]);

  // While it shows, nothing the console portals to <body> (a toast, a dialog) appears over it.
  useEffect(() => {
    if (phase !== "playing") return;
    document.documentElement.dataset.welcome = "";
    return () => {
      delete document.documentElement.dataset.welcome;
    };
  }, [phase]);

  // It played and has closed: focus lands on the page's main heading, so a screen reader says
  // where the member is. The page behind may still be loading, so it looks again for a moment.
  useEffect(() => {
    if (phase !== "over" || !played.current) return;
    let tries = 0;
    let id = 0;
    const land = () => {
      if (focusMainHeading(document) !== "none" || ++tries >= HEADING_TRIES) return;
      id = window.setTimeout(land, HEADING_RETRY_MS);
    };
    land();
    return () => window.clearTimeout(id);
  }, [phase]);

  if (phase !== "playing" || !WebWelcome) return null;
  return (
    <Suspense fallback={<div className="web-welcome fixed inset-0 bg-background" />}>
      <WebWelcome onDone={finish} />
    </Suspense>
  );
}
