import { useApprovals, useMessageInbox, useReceptionBoard } from "@academorix/api/react";
import { useActiveScope } from "@academorix/tenancy";
import { useEffect, useMemo, useRef } from "react";

import { useCanOpen } from "@/lib/access";
import { useConsoleSession } from "@/lib/console-session";
import { MENU_IDS, notifyDesktop, setAttention, setMenuText, type MenuText } from "@/lib/desktop";
import {
  arrivedCount,
  createSignalTracker,
  getNotifyPrefs,
  type SignalKind,
} from "@/lib/desktop-signals";
import { useT } from "@/lib/i18n";

/*
 * Desktop app only (mounted by the shell when `isDesktop()`): feeds the native shell with what
 * this person can act on. It reads the same queries the pages use (the live feed invalidates
 * them; the polling below is the fallback), so nothing extra hits the API for a role that
 * cannot open the page behind a signal.
 *
 *   - Approvals waiting for me → dock / taskbar badge, tray tooltip, tray + Go menu item.
 *   - New approvals, check-ins and messages → a native notification, only while the window is
 *     in the background and the kind is switched on in Preferences (per computer).
 *   - The native menu's labels (the page's language) and which items this role may use.
 *
 * Notifications carry a count, never a name: they outlive the screen on a shared machine.
 */

const APPROVALS_POLL_MS = 60_000;

export function DesktopSignals() {
  const t = useT();
  const canOpen = useCanOpen();
  const { me } = useConsoleSession();
  const scope = useActiveScope();
  const canApprovals = canOpen("/front-desk/approvals");
  const canDesk = canOpen("/front-desk");
  const canMessages = canOpen("/communication/messages");
  const canRegister = canOpen("/people/athletes/new");

  const approvals = useApprovals(undefined, {
    enabled: canApprovals,
    refetchInterval: APPROVALS_POLL_MS,
  });
  const board = useReceptionBoard(undefined, canDesk);
  const inbox = useMessageInbox({ enabled: canMessages });

  const waiting = canApprovals ? (approvals.data?.counts.decidable ?? null) : 0;
  const arrived = canDesk && board.data ? arrivedCount(board.data.totals) : null;
  const boardDay = board.data?.date ?? null;
  const unread = canMessages ? (inbox.data?.unread ?? null) : null;

  // --- native menu: language + what this role may open ---------------------------------------------
  const menu = useMemo<MenuText[]>(
    () => [
      { id: MENU_IDS.file, label: t("console.desktop.menu.file") },
      { id: MENU_IDS.edit, label: t("console.desktop.menu.edit") },
      { id: MENU_IDS.go, label: t("console.desktop.menu.go") },
      { id: MENU_IDS.view, label: t("console.desktop.menu.view") },
      { id: MENU_IDS.window, label: t("console.desktop.menu.window") },
      { id: MENU_IDS.help, label: t("console.desktop.menu.help") },
      { id: MENU_IDS.palette, label: t("console.desktop.menu.palette") },
      { id: MENU_IDS.search, label: t("console.desktop.menu.search") },
      {
        id: MENU_IDS.newAthlete,
        label: t("console.desktop.menu.newAthlete"),
        enabled: canRegister,
      },
      { id: MENU_IDS.preferences, label: t("console.desktop.menu.preferences") },
      { id: MENU_IDS.shortcuts, label: t("console.desktop.menu.shortcuts") },
      { id: MENU_IDS.helpItem, label: t("console.desktop.menu.helpItem") },
      { id: MENU_IDS.signOut, label: t("console.desktop.menu.signOut") },
      { id: MENU_IDS.trayOpen, label: t("console.desktop.tray.open") },
    ],
    [t, canRegister],
  );
  useEffect(() => setMenuText(menu), [menu]);

  // --- badge + tray ----------------------------------------------------------------------------------
  const count = waiting ?? 0;
  useEffect(() => {
    setAttention({
      count,
      tooltip:
        count > 0
          ? t("console.desktop.tray.tooltip", { n: count })
          : t("console.desktop.tray.tooltipNone"),
      approvalsLabel:
        count > 0
          ? t("console.desktop.tray.approvals", { n: count })
          : t("console.desktop.tray.approvalsNone"),
    });
  }, [count, t]);
  // The badge is cleared when the page goes away (sign-out unmounts the shell).
  useEffect(
    () => () =>
      setAttention({
        count: 0,
        tooltip: "",
        approvalsLabel: t("console.desktop.tray.approvalsNone"),
      }),
    [],
  );

  // --- notifications ---------------------------------------------------------------------------------
  const tracker = useRef(createSignalTracker());
  const who = `${me?.user.id ?? ""}:${me?.activeTenantId ?? ""}:${scope.path ?? ""}`;
  useEffect(() => {
    tracker.current.reset();
  }, [who]);

  const tell = (kind: SignalKind, fresh: number) => {
    if (fresh <= 0 || !getNotifyPrefs()[kind]) return;
    // In front of the person, the page itself shows it.
    if (typeof document !== "undefined" && document.hasFocus()) return;
    notifyDesktop(
      t(`console.desktop.notify.${kind}.title`),
      t(`console.desktop.notify.${kind}.body`, { n: fresh }),
    );
  };

  useEffect(() => {
    if (waiting !== null) tell("approvals", tracker.current.newSince("approvals", waiting));
  }, [waiting, who]);
  useEffect(() => {
    if (arrived === null) return;
    // A new day starts the count again: the first reading of a day seeds it.
    tell("checkins", tracker.current.newSince(`checkins:${boardDay}`, arrived));
  }, [arrived, boardDay, who]);
  useEffect(() => {
    if (unread !== null) tell("messages", tracker.current.newSince("messages", unread));
  }, [unread, who]);

  return null;
}
