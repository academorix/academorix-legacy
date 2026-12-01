import { useOperatorTenants } from "@academorix/api/react";
import { Cubes3, FileText, Magnifier } from "@gravity-ui/icons";
import { Command } from "@heroui-pro/react/command";
import { Kbd } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { commandMenu, menuTarget, opensMenu, type MenuPage } from "@/functions/command-menu";
import { useI18n } from "@/components/i18n/i18n";
import { visibleSections } from "@/functions/nav.function";

/*
 * The Ops command menu (ui.md 5g.3 "Command menu"; board OpsHome rail search "Find an academy ⌘K"):
 * one dialog that finds an academy by name or address, or a page of Ops the operator can see.
 * ⌘K / Ctrl+K opens it anywhere and `/` outside a field (`lib/command-menu.ts`). The academies are
 * the operator academies list the shell already reads (names and addresses only); the menu filters
 * them itself, so the library's own filter keeps every row it is given.
 */

/** Whether the keyboard is in a field, where `/` types a slash instead of opening the menu. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** ⌘ on Apple keyboards, Ctrl elsewhere: the key cap drawn beside "K". */
export const usesCommandKey = (): boolean =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** The menu's key cap (⌘K / Ctrl K), decoration beside a label that names the action. */
export function MenuKeys({ className }: { className?: string }) {
  return (
    <Kbd aria-hidden className={className}>
      <Kbd.Abbr keyValue={usesCommandKey() ? "command" : "ctrl"} />
      <Kbd.Content>K</Kbd.Content>
    </Kbd>
  );
}

/** Opens the menu on ⌘K / Ctrl+K anywhere and on `/` outside a field. */
export function useCommandMenuKeys(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !opensMenu(e, isTyping(e.target))) return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

const keepEveryRow = () => true;

export function CommandMenu({
  caps,
  isOpen,
  onOpenChange,
}: {
  caps: readonly string[];
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [input, setInput] = useState("");
  // Read only while the menu is open; the Academies page and the dashboard share the cache.
  const academies = useOperatorTenants({ enabled: isOpen });
  const pages = useMemo<MenuPage[]>(
    () =>
      visibleSections(caps).flatMap((s) =>
        s.items.map((i) => ({
          id: i.id,
          to: i.to,
          label: t(i.crumbKey ?? i.labelKey),
          section: t(s.labelKey),
        })),
      ),
    [caps, t],
  );
  const found = commandMenu(input, academies.data ?? [], pages);

  const close = (open: boolean) => {
    if (!open) setInput("");
    onOpenChange(open);
  };
  const go = (key: string) => {
    const to = menuTarget(key, pages);
    if (!to) return;
    close(false);
    void navigate(to);
  };

  const status = academies.isPending
    ? t("ops.menu.loading")
    : academies.isError
      ? t("ops.menu.academiesUnavailable")
      : found.moreAcademies > 0
        ? t("ops.menu.more", { count: found.moreAcademies })
        : null;

  return (
    <Command>
      <Command.Backdrop isOpen={isOpen} onOpenChange={close}>
        <Command.Container className="max-sm:p-0" size="lg">
          <Command.Dialog
            aria-label={t("ops.shell.searchLabel")}
            className="glass is-floating border max-sm:flex max-sm:h-dvh max-sm:!max-h-none max-sm:w-screen max-sm:!max-w-none max-sm:flex-col max-sm:rounded-none max-sm:pt-[env(safe-area-inset-top)]"
            filter={keepEveryRow}
            inputValue={input}
            onInputChange={setInput}
          >
            <Command.InputGroup aria-label={t("ops.shell.searchLabel")}>
              <Command.InputGroup.Prefix>
                <Magnifier aria-hidden className="size-4 text-muted" />
              </Command.InputGroup.Prefix>
              <Command.InputGroup.Input placeholder={t("ops.menu.placeholder")} />
              <Command.InputGroup.ClearButton />
            </Command.InputGroup>
            <Command.List
              aria-label={t("ops.shell.searchLabel")}
              className="max-sm:min-h-0 max-sm:flex-1 max-sm:overflow-y-auto"
              renderEmptyState={() => t("ops.menu.empty")}
              onAction={(key) => go(String(key))}
            >
              {found.academies.length > 0 ? (
                <Command.Group heading={t("ops.tenants.title")}>
                  {found.academies.map((a) => (
                    <Command.Item
                      key={a.id}
                      id={`academy:${a.id}`}
                      textValue={`${a.name} ${a.slug}`}
                    >
                      <Cubes3 aria-hidden className="size-4 shrink-0 text-muted" />
                      <span className="flex-1 truncate">{a.name}</span>
                      <span className="truncate text-xs text-muted" dir="ltr">
                        {a.slug}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
              {found.pages.length > 0 ? (
                <Command.Group heading={t("ops.menu.pages")}>
                  {found.pages.map((p) => (
                    <Command.Item
                      key={p.id}
                      id={`page:${p.id}`}
                      textValue={`${p.label} ${p.section}`}
                    >
                      <FileText aria-hidden className="size-4 shrink-0 text-muted" />
                      <span className="flex-1 truncate">{p.label}</span>
                      <span className="truncate text-xs text-muted">{p.section}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
            </Command.List>
            <Command.Footer className="flex items-center gap-4 max-sm:pb-[env(safe-area-inset-bottom)]">
              <span aria-live="polite" className="me-auto text-xs text-muted" role="status">
                {status}
              </span>
              <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex">
                <Kbd aria-hidden>
                  <Kbd.Abbr keyValue="up" />
                </Kbd>
                <Kbd aria-hidden>
                  <Kbd.Abbr keyValue="down" />
                </Kbd>
                {t("ops.menu.navigate")}
              </span>
              <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex">
                <Kbd aria-hidden>
                  <Kbd.Abbr keyValue="enter" />
                </Kbd>
                {t("ops.menu.open")}
              </span>
              <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex">
                <Kbd aria-hidden>
                  <Kbd.Abbr keyValue="escape" />
                </Kbd>
                {t("ops.menu.close")}
              </span>
            </Command.Footer>
          </Command.Dialog>
        </Command.Container>
      </Command.Backdrop>
    </Command>
  );
}
