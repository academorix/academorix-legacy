import { useTrack } from "@academorix/analytics/react";
import { useResolveRecord } from "@academorix/api/react";
import { parseDisplayId } from "@academorix/domain";
import {
  ArrowRightFromSquare,
  CircleQuestion,
  ClockArrowRotateLeft,
  Gear,
  Keyboard,
  LayoutSideContentLeft,
  Magnifier,
  Hashtag,
  Moon,
  Plus,
  LayoutRows3,
  Sparkles,
} from "@gravity-ui/icons";
import { Kbd } from "@heroui/react";
import { Command } from "@heroui-pro/react/command";
import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { useAssistant } from "@/components/dashboard/assistant";
import { MODULES, NAV, NAV_ITEMS, type NavItem } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import { SETTINGS_ITEMS, settingsItemAllowed } from "@/components/dashboard/settings/registry";
import { useCanOpen } from "@/lib/access";
import { useConsoleSession } from "@/lib/console-session";
import { useLabel, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";

import { OPEN_HELP_EVENT } from "../events";
import { notify } from "../notify";
import { recordHref } from "../records/record-links";
import { usePreferences, type Density } from "../preferences";
import { readRecents } from "./recents";

/*
 * The command center (spec 051 D7, plan §6): ⌘K / Ctrl+K from anywhere. Groups, in order:
 * Recent · Create · the nav sections · Settings · Commands · Help. Entity search (§93 "Global
 * search") is Phase 2 (task 2.4); nothing server-side exists for it yet.
 */

const NEXT_DENSITY: Record<Density, Density> = {
  comfortable: "compact",
  compact: "dense",
  dense: "comfortable",
};

export interface CommandCenterProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenPreferences: () => void;
  onOpenShortcuts: () => void;
  onToggleSidebar: () => void;
}

function Shortcut({ children }: { children: ReactNode }) {
  return <Kbd className="ms-auto">{children}</Kbd>;
}

export function CommandCenter({
  isOpen,
  onOpenChange,
  onOpenPreferences,
  onOpenShortcuts,
  onToggleSidebar,
}: CommandCenterProps) {
  const navigate = useNavigate();
  const track = useTrack();
  const t = useT();
  const label = useLabel();
  const canOpen = useCanOpen();
  const assistant = useAssistant();
  const { me, signOut } = useConsoleSession();
  const { resolvedTheme, setTheme, modeLocked } = useTheme();
  const { prefs, setPreference } = usePreferences();
  const userId = me?.user.id ?? null;
  // A display id typed or pasted (ATH-000123) opens that record (spec 056 §16).
  const [query, setQuery] = useState("");
  const displayId = parseDisplayId(query) ? query.trim().toUpperCase() : null;
  const resolve = useResolveRecord();

  // One palette group per nav group (top-level links share "Console"), headings translated.
  const groups = useMemo(() => {
    const m = new Map<string, { heading: string; items: NavItem[] }>();
    for (const e of NAV) {
      const key = e.kind === "link" ? "" : e.id;
      const heading =
        e.kind === "link" ? t("console.palette.console") : label("nav.group", e.id, e.label);
      const g = m.get(key) ?? { heading, items: [] };
      g.items.push(...(e.kind === "link" ? [e] : e.items).filter((i) => canOpen(i.href)));
      m.set(key, g);
    }
    return [...m.values()].filter((g) => g.items.length);
  }, [t, label, canOpen]);

  // Recent is read when the palette opens (it changes on every navigation).
  const recents = useMemo(
    () =>
      isOpen
        ? readRecents(userId)
            .map((id) => NAV_ITEMS.find((i) => i.id === id))
            .filter((i): i is (typeof NAV_ITEMS)[number] => !!i && canOpen(i.href))
            .slice(0, 5)
        : [],
    [isOpen, userId, canOpen],
  );
  const creates = NAV_ITEMS.filter(
    (i): i is (typeof NAV_ITEMS)[number] & { create: NonNullable<NavItem["create"]> } =>
      i.create !== undefined && canOpen(i.create.href),
  );
  const role = me?.consoleRole ?? null;
  const settingsItems = SETTINGS_ITEMS.filter(
    (i) => canOpen(`/settings/${i.id}`) && settingsItemAllowed(i, role),
  );

  const go = (href: string, target: string) => {
    track("click", { target, area: "palette", href });
    onOpenChange(false);
    void navigate(href);
  };

  const run = (key: string) => {
    if (key === "record" && displayId) {
      resolve.mutate(displayId, {
        onSuccess: (r) => go(recordHref(r.type, r.publicId), "record"),
        onError: (e) => notify.apiError(e),
      });
      return;
    }
    const [kind, id = ""] = key.split(":");
    switch (kind) {
      case "nav":
      case "recent": {
        const href = NAV_ITEMS.find((i) => i.id === id)?.href;
        if (href) go(href, `nav.${id}`);
        return;
      }
      case "create": {
        const href = NAV_ITEMS.find((i) => i.id === id)?.create?.href;
        if (href) go(href, `create.${id}`);
        return;
      }
      case "settings":
        go(`/settings/${id}`, `nav.settings.${id}`);
        return;
    }
    onOpenChange(false);
    if (key === "assistant") assistant.open();
    if (key === "cmd:theme") setTheme(resolvedTheme === "dark" ? "light" : "dark");
    if (key === "cmd:density") setPreference("density", NEXT_DENSITY[prefs.density]);
    if (key === "cmd:sidebar") onToggleSidebar();
    if (key === "cmd:preferences") onOpenPreferences();
    if (key === "cmd:shortcuts") onOpenShortcuts();
    if (key === "cmd:help") window.dispatchEvent(new Event(OPEN_HELP_EVENT));
    if (key === "cmd:signOut")
      void signOut().then(() => navigate("/signed-out", { replace: true }));
  };

  const navRow = (i: NavItem, id: string, heading: string) => (
    <Command.Item
      key={id}
      id={id}
      textValue={[label("nav.item", i.id, i.label), heading, i.label, ...(i.keywords ?? [])].join(
        " ",
      )}
    >
      <Pictogram className="shrink-0 text-muted" name={i.pictogram} size={16} />
      <span className="flex-1 truncate">{label("nav.item", i.id, i.label)}</span>
      {i.status === "soon" ? (
        <span className="type-small text-muted">{t("common.comingSoon")}</span>
      ) : i.status !== "live" ? (
        <span className="type-small text-muted tabular-nums">
          {i.status === "planned"
            ? t("console.palette.planned", { module: MODULES[i.module].label })
            : MODULES[i.module].label}
        </span>
      ) : null}
    </Command.Item>
  );

  const command = (id: string, text: string, icon: ReactNode, kbd?: ReactNode, disabled = false) =>
    disabled ? null : (
      <Command.Item key={id} id={id} textValue={text}>
        {icon}
        <span className="flex-1 truncate">{text}</span>
        {kbd}
      </Command.Item>
    );

  const icon = "size-4 shrink-0 text-muted";
  return (
    <Command>
      <Command.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
        <Command.Container>
          <Command.Dialog
            aria-label={t("console.palette.dialog")}
            inputValue={query}
            onInputChange={setQuery}
          >
            <Command.InputGroup aria-label={t("console.palette.search")}>
              <Command.InputGroup.Prefix>
                <Magnifier aria-hidden className="size-4 text-muted" />
              </Command.InputGroup.Prefix>
              <Command.InputGroup.Input placeholder={t("console.palette.placeholder")} />
              <Command.InputGroup.ClearButton />
            </Command.InputGroup>
            <Command.List
              aria-label={t("console.palette.sections")}
              renderEmptyState={() => t("console.palette.empty")}
              onAction={(key) => run(String(key))}
            >
              {displayId ? (
                <Command.Group heading={t("console.palette.records")}>
                  <Command.Item id="record" textValue={query}>
                    <Hashtag aria-hidden className="size-4 shrink-0 text-muted" />
                    <span className="flex-1 truncate">
                      {t("console.palette.openRecord", { id: displayId })}
                    </span>
                  </Command.Item>
                </Command.Group>
              ) : null}
              {recents.length ? (
                <Command.Group heading={t("console.palette.recent")}>
                  {recents.map((i) => (
                    <Command.Item
                      key={`recent:${i.id}`}
                      id={`recent:${i.id}`}
                      textValue={`${t("console.palette.recent")} ${label("nav.item", i.id, i.label)}`}
                    >
                      <ClockArrowRotateLeft aria-hidden className={icon} />
                      <span className="flex-1 truncate">{label("nav.item", i.id, i.label)}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
              {creates.length ? (
                <Command.Group heading={t("console.palette.create")}>
                  {creates.map((i) => {
                    const text = t.dynamic(`nav.create.${i.id}`, i.create.label);
                    return (
                      <Command.Item
                        key={`create:${i.id}`}
                        id={`create:${i.id}`}
                        textValue={`${t("console.palette.create")} ${text} ${i.label}`}
                      >
                        <Plus aria-hidden className={icon} />
                        <span className="flex-1 truncate">{text}</span>
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              ) : null}
              {groups.map(({ heading, items }) => (
                <Command.Group key={heading} heading={heading}>
                  {items.map((i) => navRow(i, `nav:${i.id}`, heading))}
                </Command.Group>
              ))}
              {settingsItems.length ? (
                <Command.Group heading={t("console.palette.settings")}>
                  {settingsItems.map((i) => (
                    <Command.Item
                      key={i.id}
                      id={`settings:${i.id}`}
                      textValue={[
                        t("console.palette.settings"),
                        label("settings.item", i.id, i.label),
                        i.label,
                        i.description,
                        ...(i.keywords ?? []),
                      ].join(" ")}
                    >
                      <i.icon aria-hidden className={icon} />
                      <span className="flex-1 truncate">
                        {label("settings.item", i.id, i.label)}
                      </span>
                      <span className="type-small text-muted">
                        {i.level === "tenant" ? t("scope.academy.one") : t("scope.branch.one")}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
              <Command.Group heading={t("console.palette.commands")}>
                {[
                  command(
                    "assistant",
                    t("console.palette.askAssistant"),
                    <Sparkles aria-hidden className="size-4 shrink-0 text-(--mark)" />,
                    <Shortcut>
                      <Kbd.Abbr keyValue="command" />
                      <Kbd.Content>J</Kbd.Content>
                    </Shortcut>,
                  ),
                  command(
                    "cmd:preferences",
                    t("console.palette.cmd.preferences"),
                    <Gear aria-hidden className={icon} />,
                  ),
                  command(
                    "cmd:theme",
                    t("console.palette.cmd.theme"),
                    <Moon aria-hidden className={icon} />,
                    undefined,
                    modeLocked,
                  ),
                  command(
                    "cmd:density",
                    `${t("console.palette.cmd.density")} · ${t.dynamic(`setting.option.density.${NEXT_DENSITY[prefs.density]}`, NEXT_DENSITY[prefs.density])}`,
                    <LayoutRows3 aria-hidden className={icon} />,
                  ),
                  command(
                    "cmd:sidebar",
                    t("console.palette.cmd.sidebar"),
                    <LayoutSideContentLeft aria-hidden className={icon} />,
                    <Shortcut>
                      <Kbd.Abbr keyValue="command" />
                      <Kbd.Content>B</Kbd.Content>
                    </Shortcut>,
                  ),
                  command(
                    "cmd:signOut",
                    t("console.palette.cmd.signOut"),
                    <ArrowRightFromSquare aria-hidden className={`${icon} rtl:-scale-x-100`} />,
                  ),
                ]}
              </Command.Group>
              <Command.Group heading={t("console.palette.help")}>
                {[
                  command(
                    "cmd:help",
                    t("console.palette.cmd.helpCenter"),
                    <CircleQuestion aria-hidden className={icon} />,
                  ),
                  command(
                    "cmd:shortcuts",
                    t("console.palette.cmd.shortcuts"),
                    <Keyboard aria-hidden className={icon} />,
                    <Shortcut>
                      <Kbd.Content>?</Kbd.Content>
                    </Shortcut>,
                  ),
                ]}
              </Command.Group>
            </Command.List>
          </Command.Dialog>
        </Command.Container>
      </Command.Backdrop>
    </Command>
  );
}
