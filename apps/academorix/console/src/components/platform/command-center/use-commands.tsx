import {
  ArrowRightFromSquare,
  ArrowUpFromLine,
  CircleQuestion,
  CreditCard,
  Gear,
  Keyboard,
  LayoutSideContentLeft,
  ListCheck,
  Moon,
  Plus,
  Pulse,
} from "@gravity-ui/icons";
import { STATUS_URL } from "@academorix/domain";
import { useMemo } from "react";
import { useNavigate } from "react-router";

import { useAssistant } from "@/components/dashboard/assistant";
import { NAV, NAV_ITEMS, type NavItem } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import {
  SETTINGS_ITEMS,
  settingsHref,
  useSettingsFlags,
} from "@/components/dashboard/settings/registry";
import { useCanOpen } from "@/functions/access.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useLabel, useT } from "@/components/i18n/i18n";
import { useTheme } from "@/components/theme/theme";

import { OPEN_HELP_EVENT, openJobs } from "../events";
import { IMPORT_LINKS, JOBS_LINK, SETTINGS_SUBPAGE_LINKS } from "./quick-links";
import { launcherCommands } from "./command-registry";
import { clearRecents } from "./recents";
import type { Command } from "./registry";
import { SHORTCUTS } from "./shortcuts";
import { useCommandRegistry } from "./use-command-registry";
import { AiMark } from "../ai-mark";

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
  const { signOut } = useConsoleSession();
  const { resolvedTheme, setTheme, modeLocked } = useTheme();
  const flagOn = useSettingsFlags();
  // The modules' commands placed in ⌘K (ACA-2856), already kept to what the person may use.
  const registry = useCommandRegistry();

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
      if (!canOpen(settingsHref(i)) || !flagOn(i)) continue;
      const title = label("settings.item", i.id, i.label);
      out.push({
        id: `settings.${i.id}`,
        title,
        description: i.description,
        group: "settings",
        keywords: [t("console.palette.settings"), i.label, i.description, ...(i.keywords ?? [])],
        icon: <i.icon aria-hidden className={icon} />,
        hint: i.level === "tenant" ? t("scope.academy.one") : t("scope.branch.one"),
        run: () => void navigate(settingsHref(i)),
      });
    }

    // Imports live behind a button on each list: typing "import" finds them all (S1, S2).
    for (const l of IMPORT_LINKS) {
      if (!canOpen(l.href)) continue;
      out.push({
        id: l.id,
        title: t(l.titleKey),
        description: t("console.palette.importHint"),
        group: "action",
        keywords: [t("console.palette.importKeywords"), ...l.keywords],
        icon: <ArrowUpFromLine aria-hidden className={icon} />,
        run: () => void navigate(l.href),
      });
    }

    // Academorix Pay is a sub-page of Payments, not a registry row: offered with Payments.
    const payments = SETTINGS_ITEMS.find((i) => i.id === "payments");
    for (const l of SETTINGS_SUBPAGE_LINKS) {
      if (!payments || !flagOn(payments) || !canOpen(l.href)) continue;
      out.push({
        id: l.id,
        title: t(l.titleKey),
        description: t("console.palette.payHint"),
        group: "settings",
        keywords: [t("console.palette.payKeywords"), ...l.keywords],
        icon: <CreditCard aria-hidden className={icon} />,
        hint: label("settings.item", payments.id, payments.label),
        run: () => void navigate(l.href),
      });
    }

    // The jobs centre (V2): the person's own running and recent imports / exports.
    out.push({
      id: JOBS_LINK.id,
      title: t(JOBS_LINK.titleKey),
      description: t(JOBS_LINK.hintKey),
      group: "action",
      keywords: [t("console.jobs.paletteKeywords"), ...JOBS_LINK.keywords],
      icon: <ListCheck aria-hidden className={icon} />,
      run: () => openJobs(),
    });

    // The command registry's ⌘K commands, in its order and words. The palette ids stay as they were
    // (recents are kept by id); a command the console runs itself needs its handler here, one that
    // opens a route needs nothing.
    const own: Readonly<Record<string, Omit<Command, "title" | "group"> | null>> = {
      assistant: {
        id: "action.assistant",
        description: t("console.palette.assistantKeywords"),
        keywords: [t("console.palette.assistantKeywords")],
        icon: <AiMark size={16} />,
        run: () => assistant.open(),
      },
      settings: onOpenPreferences
        ? {
            id: "action.preferences",
            icon: <Gear aria-hidden className={icon} />,
            run: onOpenPreferences,
          }
        : null,
    };
    for (const { declaration: d, label: title } of launcherCommands(registry)) {
      const opens = d.opens;
      const entry = Object.hasOwn(own, d.id)
        ? own[d.id]
        : opens === null
          ? null
          : { id: `cmd.${d.id}`, run: () => void navigate(opens) };
      if (!entry || !title) continue;
      out.push({
        ...entry,
        title,
        group: "action",
        ...(d.shortcut === null ? {} : { shortcut: SHORTCUTS[d.shortcut] }),
      });
    }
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
        shortcut: SHORTCUTS.sidebar,
        run: onToggleSidebar,
      });
    out.push({
      id: "action.signOut",
      title: t("console.palette.cmd.signOut"),
      group: "action",
      icon: <ArrowRightFromSquare aria-hidden className={`${icon} rtl:-scale-x-100`} />,
      run: () =>
        void signOut().then(() => {
          clearRecents();
          return navigate("/sign-in", { replace: true });
        }),
    });

    out.push({
      id: "help.center",
      title: t("console.palette.cmd.helpCenter"),
      group: "help",
      icon: <CircleQuestion aria-hidden className={icon} />,
      run: () => window.dispatchEvent(new Event(OPEN_HELP_EVENT)),
    });
    // ACA-2938: the public status page.
    out.push({
      id: "help.systemStatus",
      title: t("support.help.systemStatus"),
      group: "help",
      icon: <Pulse aria-hidden className={icon} />,
      run: () => void window.open(STATUS_URL, "_blank", "noopener"),
    });
    if (onOpenShortcuts)
      out.push({
        id: "help.shortcuts",
        title: t("console.palette.cmd.shortcuts"),
        group: "help",
        icon: <Keyboard aria-hidden className={icon} />,
        shortcut: SHORTCUTS.shortcuts,
        run: onOpenShortcuts,
      });
    return { commands: out, navHeadings };
  }, [
    registry,
    t,
    label,
    canOpen,
    navigate,
    assistant,
    signOut,
    resolvedTheme,
    setTheme,
    modeLocked,
    flagOn,
    onOpenPreferences,
    onOpenShortcuts,
    onToggleSidebar,
  ]);
}
