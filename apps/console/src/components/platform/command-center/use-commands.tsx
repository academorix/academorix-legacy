import {
  ArrowRightFromSquare,
  CircleQuestion,
  Gear,
  Keyboard,
  LayoutSideContentLeft,
  Moon,
  Plus,
  Sparkles,
} from "@gravity-ui/icons";
import { useMemo } from "react";
import { useNavigate } from "react-router";

import { useAssistant } from "@/components/dashboard/assistant";
import { MODULES, NAV, NAV_ITEMS, type NavItem } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import {
  SETTINGS_ITEMS,
  settingsItemAllowed,
  useSettingsFlags,
} from "@/components/dashboard/settings/registry";
import { useCanOpen } from "@/lib/access";
import { useConsoleSession } from "@/lib/console-session";
import { useLabel, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";

import { OPEN_HELP_EVENT } from "../events";
import type { Command } from "./registry";

const icon = "size-4 shrink-0 text-muted";

export interface BuiltInHandlers {
  /** Each is optional: the command is listed only when the host can honour it. */
  onOpenPreferences?: () => void;
  onOpenShortcuts?: () => void;
  onToggleSidebar?: () => void;
}

/**
 * Every command the console itself offers, as typed data: navigation (one group per nav
 * section), create, settings, actions and help. Gated by what the caller may open; the
 * server still has the last word.
 */
export function useBuiltInCommands({
  onOpenPreferences,
  onOpenShortcuts,
  onToggleSidebar,
}: BuiltInHandlers): { commands: Command[]; navHeadings: ReadonlyMap<string, string> } {
  const navigate = useNavigate();
  const t = useT();
  const label = useLabel();
  const canOpen = useCanOpen();
  const assistant = useAssistant();
  const { me, signOut } = useConsoleSession();
  const { resolvedTheme, setTheme, modeLocked } = useTheme();
  const role = me?.consoleRole ?? null;
  const flagOn = useSettingsFlags();

  return useMemo(() => {
    const out: Command[] = [];
    const navHeadings = new Map<string, string>();
    const headingOf = (e: (typeof NAV)[number]) =>
      e.kind === "link" ? t("console.palette.console") : label("nav.group", e.id, e.label);

    for (const e of NAV) {
      const heading = headingOf(e);
      const items = (e.kind === "link" ? [e] : e.items).filter((i) => canOpen(i.href));
      for (const i of items) {
        navHeadings.set(`nav.${i.id}`, heading);
        out.push(navCommand(i, heading));
      }
    }

    function navCommand(i: NavItem, heading: string): Command {
      const title = label("nav.item", i.id, i.label);
      return {
        id: `nav.${i.id}`,
        title,
        description: t("console.palette.goTo", { page: title }),
        group: "navigate",
        keywords: [heading, i.label, ...(i.keywords ?? [])],
        icon: <Pictogram className="shrink-0 text-muted" name={i.pictogram} size={16} />,
        hint:
          i.status === "soon"
            ? t("common.comingSoon")
            : i.status === "planned"
              ? t("console.palette.planned", { module: MODULES[i.module].label })
              : i.status !== "live"
                ? MODULES[i.module].label
                : undefined,
        run: () => void navigate(i.href),
      };
    }

    for (const i of NAV_ITEMS) {
      if (!i.create || !canOpen(i.create.href)) continue;
      const href = i.create.href;
      const title = t.dynamic(`nav.create.${i.id}`, i.create.label);
      out.push({
        id: `create.${i.id}`,
        title,
        description: t("console.palette.createIn", { page: label("nav.item", i.id, i.label) }),
        group: "create",
        keywords: [t("console.palette.create"), i.label],
        icon: <Plus aria-hidden className={icon} />,
        run: () => void navigate(href),
      });
    }

    for (const i of SETTINGS_ITEMS) {
      if (!canOpen(`/settings/${i.id}`) || !settingsItemAllowed(i, role) || !flagOn(i)) continue;
      const title = label("settings.item", i.id, i.label);
      out.push({
        id: `settings.${i.id}`,
        title,
        description: i.description,
        group: "settings",
        keywords: [t("console.palette.settings"), i.label, i.description, ...(i.keywords ?? [])],
        icon: <i.icon aria-hidden className={icon} />,
        hint: i.level === "tenant" ? t("scope.academy.one") : t("scope.branch.one"),
        run: () => void navigate(`/settings/${i.id}`),
      });
    }

    out.push({
      id: "action.assistant",
      title: t("console.palette.askAssistant"),
      description: t("console.palette.assistantKeywords"),
      group: "action",
      keywords: [t("console.palette.assistantKeywords")],
      icon: <Sparkles aria-hidden className="size-4 shrink-0 text-(--mark)" />,
      shortcut: { mod: true, key: "J" },
      run: () => assistant.open(),
    });
    if (onOpenPreferences)
      out.push({
        id: "action.preferences",
        title: t("console.palette.cmd.preferences"),
        group: "action",
        icon: <Gear aria-hidden className={icon} />,
        run: onOpenPreferences,
      });
    if (!modeLocked)
      out.push({
        id: "action.theme",
        title: t("console.palette.cmd.theme"),
        group: "action",
        icon: <Moon aria-hidden className={icon} />,
        run: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
      });
    if (onToggleSidebar)
      out.push({
        id: "action.sidebar",
        title: t("console.palette.cmd.sidebar"),
        group: "action",
        icon: <LayoutSideContentLeft aria-hidden className={`${icon} rtl:-scale-x-100`} />,
        shortcut: { mod: true, key: "B" },
        run: onToggleSidebar,
      });
    out.push({
      id: "action.signOut",
      title: t("console.palette.cmd.signOut"),
      group: "action",
      icon: <ArrowRightFromSquare aria-hidden className={`${icon} rtl:-scale-x-100`} />,
      run: () => void signOut().then(() => navigate("/signed-out", { replace: true })),
    });

    out.push({
      id: "help.center",
      title: t("console.palette.cmd.helpCenter"),
      group: "help",
      icon: <CircleQuestion aria-hidden className={icon} />,
      run: () => window.dispatchEvent(new Event(OPEN_HELP_EVENT)),
    });
    if (onOpenShortcuts)
      out.push({
        id: "help.shortcuts",
        title: t("console.palette.cmd.shortcuts"),
        group: "help",
        icon: <Keyboard aria-hidden className={icon} />,
        shortcut: { key: "?" },
        run: onOpenShortcuts,
      });
    return { commands: out, navHeadings };
  }, [
    t,
    label,
    canOpen,
    navigate,
    assistant,
    signOut,
    resolvedTheme,
    setTheme,
    modeLocked,
    role,
    flagOn,
    onOpenPreferences,
    onOpenShortcuts,
    onToggleSidebar,
  ]);
}
