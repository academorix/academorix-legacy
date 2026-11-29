import { useCoachToday, useFlag, useNotificationCounts } from "@academorix/api/react";
import { useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router";

import { OPEN_PALETTE_EVENT } from "@/components/platform/events";
import { useCanOpen } from "@/lib/access";
import { useDesktopT } from "@/lib/desktop-i18n";
import {
  LAUNCHER_OFF,
  SCHEDULE_PATH,
  launcherModel,
  navigatePath,
  type LauncherModel,
  type LauncherSession,
  type LauncherWords,
} from "@/lib/electron-launcher-model";
import { electronShell, type ElectronShell } from "@/lib/electron-shell";

import { formatTime } from "./datetime";

/*
 * The Electron app's launcher, the console's half (K2, ACA-1201; apps/desktop README "The launcher").
 * Main's global shortcut and the menu bar's "Open the launcher" send `desktop:palette`: this opens
 * the console's one ⌘K command center (OPEN_PALETTE_EVENT, the K1 palette; ACA-703 ruling: one
 * implementation). A menu bar row or a console link followed in the window sends
 * `desktop:navigate`. With `desktop.launcher` on for the academy, the console sends main today's
 * sessions (time and team, never a child's name) and what waits for the person, from the hooks it
 * already reads; main never fetches. Flag off, or leaving the signed-in shell: the model is
 * `{ enabled: false }` (no icon, no shortcut). Desktop-only (build/desktop.ts), loaded lazily.
 */

function useLauncherWords(): LauncherWords {
  const dt = useDesktopT();
  return useMemo(
    () => ({
      tooltip: dt("console.desktop.launcher.tooltip"),
      openLauncher: dt("console.desktop.launcher.open"),
      openApp: dt("console.desktop.launcher.show"),
      sessionsHeading: dt("console.desktop.launcher.sessions"),
      noSessions: dt("console.desktop.launcher.noSessions"),
      session: (time, team) => dt("console.desktop.launcher.session", { time, team }),
      waitingHeading: dt("console.desktop.launcher.waiting"),
      nothingWaiting: dt("console.desktop.launcher.nothingWaiting"),
      waiting: (count) => dt("console.desktop.launcher.waitingCount", { count }),
    }),
    [dt],
  );
}

/**
 * Sends the model when it changes (each model is memoised on the data it is made from, so a
 * re-render sends nothing), and the off model when this part unmounts.
 */
function useSendModel(shell: ElectronShell, model: LauncherModel): void {
  useEffect(() => {
    // A refused model leaves the menu bar as it was; nothing to tell the person.
    shell.invoke("launcher.set_today", model).catch(() => undefined);
  }, [shell, model]);
  useEffect(
    () => () => {
      shell.invoke("launcher.set_today", LAUNCHER_OFF).catch(() => undefined);
    },
    [shell],
  );
}

/** What waits for the person: the Activity badge's count (never a name). */
function useWaiting(): number | null {
  const counts = useNotificationCounts();
  return counts.data ? counts.data.needsYou : null;
}

function TodayWithSessions({ shell }: { shell: ElectronShell }) {
  const words = useLauncherWords();
  const waiting = useWaiting();
  const today = useCoachToday();
  const sessions = useMemo<LauncherSession[] | null>(
    () =>
      today.data
        ? today.data.today.map((e) => ({
            id: e.event.id,
            startsAt: e.event.startsAt,
            teamName: e.team.name,
            cancelled: e.event.status === "cancelled",
          }))
        : null,
    [today.data],
  );
  const model = useMemo(
    () => launcherModel({ enabled: true, sessions, waiting, words, time: formatTime }),
    [sessions, waiting, words],
  );
  useSendModel(shell, model);
  return null;
}

function TodayWithoutSessions({ shell }: { shell: ElectronShell }) {
  const words = useLauncherWords();
  const waiting = useWaiting();
  const model = useMemo(
    () => launcherModel({ enabled: true, sessions: null, waiting, words, time: formatTime }),
    [waiting, words],
  );
  useSendModel(shell, model);
  return null;
}

function LauncherOff({ shell }: { shell: ElectronShell }) {
  useSendModel(shell, LAUNCHER_OFF);
  return null;
}

/** In the console shell (a ready session), inside the Electron app only. */
export default function ElectronLauncher() {
  const shell = useMemo(() => electronShell(), []);
  const on = useFlag("desktop.launcher");
  const canOpen = useCanOpen();
  const navigate = useNavigate();
  const latest = useRef(navigate);
  useEffect(() => {
    latest.current = navigate;
  });

  useEffect(() => {
    if (!shell) return;
    const offPalette = shell.on("desktop:palette", () =>
      window.dispatchEvent(new Event(OPEN_PALETTE_EVENT)),
    );
    const offNavigate = shell.on("desktop:navigate", (payload) => {
      const path = navigatePath(payload);
      if (path) void latest.current(path);
    });
    return () => {
      offPalette();
      offNavigate();
    };
  }, [shell]);

  if (!shell) return null;
  if (!on) return <LauncherOff shell={shell} />;
  // Today's sessions only for someone whose schedule the server lets them open.
  return canOpen(SCHEDULE_PATH) ? (
    <TodayWithSessions shell={shell} />
  ) : (
    <TodayWithoutSessions shell={shell} />
  );
}
