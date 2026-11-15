import type { OversightSession } from "@academorix/oversight-api";
import { useGlobalSearch } from "@academorix/oversight-api/react";
import { Compass, Magnifier } from "@gravity-ui/icons";
import { Button, Kbd } from "@heroui/react";
import { Command } from "@heroui-pro/react/command";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { LicenceChip, OrgTile } from "@/components/kit";
import { useDrawers } from "@/lib/drawer";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { visibleNav } from "@/lib/nav";

/*
 * The top bar's search (design canvas, board CcRail: "Find an academy or licence", Command K).
 * HeroUI Pro's Command over its own scrim: Command K or Ctrl K opens it from any page, the arrows
 * move, Enter opens, Escape closes. It finds academies by name, place or licence number from the
 * register (read only, inside the official's reach, answered by the server) and the pages of the
 * rail. An academy opens its drawer, a page opens the page. The server's results are academies
 * only: there is no child, guardian or member of staff to find, whatever is typed, and what is
 * typed is not kept or sent anywhere else.
 */

/** A row the server already matched must not be dropped by the list's own filter. */
const ALWAYS = "\u0001";
const MIN_TYPED = 2;
const DEBOUNCE_MS = 200;

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase();

function matches(text: string, input: string): boolean {
  if (text.startsWith(ALWAYS)) return true;
  const words = fold(input).split(/\s+/).filter(Boolean);
  const hay = fold(text);
  return words.every((w) => hay.includes(w));
}

function useDebounced(value: string, ms: number): string {
  const [out, setOut] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setOut(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return out;
}

/** Whether the shortcut is Command K (Apple platforms) or Ctrl K. */
function useIsApple(): boolean {
  const [apple] = useState(() =>
    /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent),
  );
  return apple;
}

export function CommandSearch({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const navigate = useNavigate();
  const drawers = useDrawers();
  const apple = useIsApple();
  const [isOpen, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const typed = input.trim();
  const term = useDebounced(typed, DEBOUNCE_MS);
  const searching = term.length >= MIN_TYPED && typed.length >= MIN_TYPED;
  const found = useGlobalSearch(searching ? term : "");
  // The answer for the words now typed; the one before it stays up only while the next loads.
  const results = searching ? found.data : undefined;

  // Each opening starts empty; closing is the dialog's own (Escape, the scrim, a choice).
  const show = () => {
    setInput("");
    setOpen(true);
  };
  const change = (open: boolean) => (open ? show() : setOpen(false));

  // Command K / Ctrl K from anywhere on the page.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setInput("");
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const pages = useMemo(
    () =>
      visibleNav(session.can.sections)
        .flatMap((g) => g.items)
        .filter((i) => !i.panel)
        .map((i) => ({ key: `page:${i.section}`, to: i.to, label: t(i.labelKey) })),
    [session.can.sections, t],
  );

  const choose = (key: string) => {
    setOpen(false);
    if (key.startsWith("academy:")) drawers.open({ kind: "academy", id: key.slice(8) });
    else {
      const page = pages.find((p) => p.key === key);
      if (page) void navigate(page.to);
    }
  };

  const status = found.isError
    ? t("oversight.search.error")
    : searching && found.isFetching
      ? t("oversight.search.searching")
      : results && results.total > results.items.length
        ? t("oversight.search.more", { shown: n(results.items.length), total: n(results.total) })
        : null;

  return (
    <>
      <Button
        aria-keyshortcuts="Meta+K Control+K"
        aria-label={t("oversight.search.open")}
        className="justify-start max-md:min-w-0 md:min-w-64"
        size="sm"
        variant="secondary"
        onPress={show}
      >
        <Magnifier aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-start font-normal text-muted max-md:sr-only">
          {t("oversight.search.open")}
        </span>
        <Kbd className="max-md:hidden" dir="ltr">
          <Kbd.Content>{apple ? "⌘K" : "Ctrl K"}</Kbd.Content>
        </Kbd>
      </Button>
      <Command>
        <Command.Backdrop isOpen={isOpen} onOpenChange={change}>
          <Command.Container className="max-sm:p-0" size="lg">
            <Command.Dialog
              aria-label={t("oversight.search.dialog")}
              className="max-sm:flex max-sm:h-dvh max-sm:!max-h-none max-sm:w-screen max-sm:!max-w-none max-sm:flex-col max-sm:rounded-none max-sm:pt-[env(safe-area-inset-top)]"
              filter={matches}
              inputValue={input}
              onInputChange={setInput}
            >
              <Command.InputGroup aria-label={t("oversight.search.dialog")}>
                <Command.InputGroup.Prefix>
                  <Magnifier aria-hidden className="size-4 text-muted" />
                </Command.InputGroup.Prefix>
                <Command.InputGroup.Input placeholder={t("oversight.search.placeholder")} />
                <Command.InputGroup.ClearButton />
              </Command.InputGroup>
              {searching ? null : (
                <Command.Header className="px-3 pb-1 text-xs text-muted">
                  {t("oversight.search.hint")}
                </Command.Header>
              )}
              <Command.List
                aria-label={t("oversight.search.dialog")}
                className="max-sm:min-h-0 max-sm:flex-1 max-sm:overflow-y-auto"
                renderEmptyState={() =>
                  searching && found.isFetching
                    ? t("oversight.search.searching")
                    : t("oversight.search.empty")
                }
                onAction={(key) => choose(String(key))}
              >
                {results?.items.length ? (
                  <Command.Group heading={t("oversight.search.academies")}>
                    {results.items.map((r) => {
                      const name = text(r.academy.name);
                      const where = r.place ? text(r.place) : names.area(r.areaId);
                      return (
                        <Command.Item
                          key={r.academy.id}
                          id={`academy:${r.academy.id}`}
                          textValue={`${ALWAYS}${name} ${r.licence.number}`}
                        >
                          <OrgTile initials={r.initials} size="sm" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{name}</span>
                            <span className="block truncate text-xs text-muted">
                              {[where].filter(Boolean).join(" · ")}
                              {where ? " · " : ""}
                              <bdi
                                className={
                                  r.matched === "licence" ? "font-semibold text-foreground" : ""
                                }
                                dir="ltr"
                              >
                                {r.licence.number}
                              </bdi>
                            </span>
                          </span>
                          <LicenceChip status={r.licence.status} />
                        </Command.Item>
                      );
                    })}
                  </Command.Group>
                ) : null}
                <Command.Group heading={t("oversight.search.pages")}>
                  {pages.map((p) => (
                    <Command.Item key={p.key} id={p.key} textValue={p.label}>
                      <Compass aria-hidden className="size-4 shrink-0 text-muted" />
                      <span className="flex-1 truncate">{p.label}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              </Command.List>
              <Command.Footer className="flex items-center gap-4 max-sm:pb-[env(safe-area-inset-bottom)]">
                <span aria-live="polite" className="me-auto text-xs text-muted" role="status">
                  {status}
                </span>
                <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex">
                  <Kbd>
                    <Kbd.Abbr keyValue="up" />
                  </Kbd>
                  <Kbd>
                    <Kbd.Abbr keyValue="down" />
                  </Kbd>
                  {t("oversight.search.move")}
                </span>
                <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex">
                  <Kbd>
                    <Kbd.Abbr keyValue="enter" />
                  </Kbd>
                  {t("oversight.search.openRow")}
                </span>
                <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex">
                  <Kbd>
                    <Kbd.Abbr keyValue="escape" />
                  </Kbd>
                  {t("oversight.search.close")}
                </span>
              </Command.Footer>
            </Command.Dialog>
          </Command.Container>
        </Command.Backdrop>
      </Command>
    </>
  );
}
