import {
  useEntitySearch,
  useFlag,
  useResolveRecord,
  MIN_SEARCH_LENGTH,
} from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { parseDisplayId } from "@academorix/domain";
import { useActiveScope, useScopeLabel } from "@academorix/tenancy";
import {
  ArrowUpFromLine,
  Compass,
  Cube,
  FileText,
  Gear,
  Hashtag,
  MapPin,
  Megaphone,
  Persons,
  Magnifier,
  Plus,
  Receipt,
  ClockArrowRotateLeft,
  CircleQuestion,
  Layers,
  Sliders,
} from "@gravity-ui/icons";
import { Kbd } from "@heroui/react";
import { Command as CommandUi } from "@heroui-pro/react/command";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";

import { useAssistant } from "@/components/dashboard/assistant";
import { currentNavItem } from "@/components/dashboard/nav";
import { useDebounced } from "@/components/dashboard/filters";
import {
  handOffAnnouncementDraft,
  prefillFromTyped,
} from "@/components/dashboard/notifications/announcement-handoff";
import { useCanOpen } from "@/functions/access.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

import { OPEN_HELP_EVENT } from "../events";
import { notify } from "../notify";
import { usePageHelp } from "../page-info/use-page-help";
import { recordHref } from "../records/record-links";
import { Highlight } from "../search-results/highlight";
import { hitHref, searchHref } from "../search-results/hit-model";
import { kindIcon } from "../search-results/kind-icon";
import { useHitSubtitle } from "../search-results/use-hit-rows";

import {
  assistantPrompt,
  commandCategory,
  groupByCategory,
  type PaletteCategory,
} from "./grouping";
import { handOffAthleteName, handOffTeamName } from "./form-handoff";
import { parseQuery, type EntityKind, KIND_PREFIX } from "./query";
import { QUICK_ACTION_HREF, quickActionsFor, type QuickAction } from "./quick-actions";
import { ALWAYS_MATCH, matchesInput } from "./quick-links";
import {
  RECENT_MAX,
  readRecentItems,
  rememberFrequent,
  rememberRecentRecord,
  stillOpenable,
} from "./recents";
import { usePageCommandGroups, type Command, type CommandShortcut } from "./registry";
import { SHORTCUTS } from "./shortcuts";
import { ShortcutKbd } from "./shortcut-kbd";
import { useBuiltInCommands, type BuiltInHandlers } from "./use-commands";
import { AiMark } from "../ai-mark";
import { useSheetOverlays } from "../responsive-menu";
import { PhoneSheet } from "../shell/phone-sheet";

/*
 * The command center (spec 051 D7, ui.md 5g.3, R1-13): ⌘K / Ctrl+K from anywhere, the one command
 * menu. Typed text puts "Ask the Assistant" first and "See all results" under it, then the
 * records found (grouped by kind, matched words underlined), Navigation, Create, Commands and Help.
 * With nothing typed: the open page's commands under "On this page · <page>" with their keys, then
 * Recent (the last eight pages and records the person may still open, "Newest first"), and the foot
 * line says how many it keeps and that sign-out clears them (ACA-3906). Typed words can also
 * start a form with them filled in (K1, ACA-703,
 * `palette.actions`): "New athlete: “Sara Ali”", "New team", "Send an announcement", each only
 * where the person may open that form; nothing is saved until they finish it. Everything is a typed `Command` (./registry), so the same list can be
 * offered to the assistant.
 */

export interface CommandCenterProps extends BuiltInHandlers {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Entity rows come from the server already matched: the list's own filter must not drop them. */
const ALWAYS = ALWAYS_MATCH;

/** The words of each "start a form with this" row (K1). */
const QUICK_TITLE = {
  athlete: "console.palette.quick.athlete",
  team: "console.palette.quick.team",
  announce: "console.palette.quick.announce",
} as const;

/** Hands the typed words to the form a row opens (in memory, never in the address). */
function handOff(q: QuickAction): void {
  if (q.kind === "athlete") handOffAthleteName(q.text);
  else if (q.kind === "team") handOffTeamName(q.text);
  else handOffAnnouncementDraft(prefillFromTyped(q.text));
}

/** A found record (not the Assistant, See all or open-by-id rows): its matched words are underlined. */
const FOUND = /^entity\.(?!assistant\.|search\.|record\.)/;

function Shortcut({ shortcut }: { shortcut: CommandShortcut }) {
  return <ShortcutKbd className="ms-auto" shortcut={shortcut} />;
}

export function CommandCenter({ isOpen, onOpenChange, ...handlers }: CommandCenterProps) {
  const sheet = useSheetOverlays();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const track = useTrack();
  const t = useT();
  const canOpen = useCanOpen();
  const scopeLabel = useScopeLabel();
  const hitSubtitle = useHitSubtitle();
  const pageHelp = usePageHelp();
  const { me } = useConsoleSession();
  const { options: scopeOptions, setScope } = useActiveScope();
  const pageGroups = usePageCommandGroups();
  const { commands, navHeadings } = useBuiltInCommands(handlers);
  const assistant = useAssistant();
  const quickOn = useFlag("palette.actions");
  const userId = me?.user.id ?? null;
  const [input, setInput] = useState("");
  // A display id typed or pasted (ATH-000123) opens that record (spec 056 §16).
  const displayId = parseDisplayId(input) ? input.trim().toUpperCase() : null;
  const resolve = useResolveRecord();
  const recordCommands: Command[] = displayId
    ? [
        {
          id: "entity.record.open",
          title: t("console.palette.openRecord", { id: displayId }),
          group: "navigate",
          icon: <Hashtag aria-hidden className="size-4 shrink-0 text-muted" />,
          run: () =>
            resolve.mutate(displayId, {
              onSuccess: (r) => void navigate(recordHref(r.type, r.publicId)),
              onError: (e) => notify.apiError(e),
            }),
        },
      ]
    : [];
  useEffect(() => {
    if (!isOpen) setInput("");
  }, [isOpen]);
  const parsed = useMemo(() => parseQuery(input), [input]);
  const term = useDebounced(parsed.term, 250);
  const searching = parsed.term.length >= MIN_SEARCH_LENGTH;
  const entities = useEntitySearch(
    term,
    isOpen &&
      [
        "/people/athletes",
        "/finance/invoices",
        "/commerce/orders",
        "/schedule/calendar",
        "/enrollment/leads",
      ].some(canOpen),
  );

  // Recent is read when the palette opens (it changes on every run): the last eight pages and
  // records, dropping any the person may no longer open.
  const [stamp, setStamp] = useState(0);
  const byId = useMemo(() => new Map(commands.map((c) => [c.id, c])), [commands]);
  // The open page's name (its nav entry, already translated) for the "On this page" heading.
  const openNav = currentNavItem(pathname, search);
  const pageTitle = openNav ? byId.get(`nav.${openNav.id}`)?.title : undefined;
  const recents = useMemo<Command[]>(() => {
    if (!isOpen) return [];
    return stillOpenable(readRecentItems(userId), canOpen, (id) => byId.has(`nav.${id}`)).flatMap(
      (item): Command[] => {
        if ("page" in item) {
          const c = byId.get(`nav.${item.page}`);
          return c ? [{ ...c, id: `recent.${c.id}`, shortcut: undefined }] : [];
        }
        const { href, label, kind } = item.record;
        return [
          {
            id: `recent.record.${href}`,
            title: label,
            group: "navigate",
            hint: t.dynamic(`console.palette.entity.${kind}`, ""),
            icon: kindIcon(kind),
            run: () => {
              rememberRecentRecord(userId, item.record);
              void navigate(href);
            },
          },
        ];
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `stamp` re-reads after a run
  }, [isOpen, userId, byId, canOpen, navigate, t, stamp]);

  // Entities: server hits plus the branches the caller is granted (a view-scope switch).
  const hits = useMemo<Command[]>(() => {
    if (!searching) return [];
    const needle = parsed.term.toLowerCase();
    const branches = scopeOptions
      .filter((o) => o.id && o.level === "branch" && o.label.toLowerCase().includes(needle))
      .slice(0, 5)
      .map<Command>((o) => ({
        id: `entity.branch.${o.id}`,
        title: o.label,
        description: t("console.palette.entity.switchBranch", { name: o.label }),
        group: "navigate",
        hint: o.context ?? undefined,
        icon: <MapPin aria-hidden className="size-4 shrink-0 text-muted" />,
        run: () => setScope(o.id),
      }));
    const server = (term === parsed.term ? (entities.data ?? []) : []).map<Command>((h) => {
      const sub = hitSubtitle(h);
      return {
        id: `entity.${h.kind}.${h.id}`,
        title: h.title,
        description: sub,
        group: "navigate",
        hint: sub,
        icon: kindIcon(h.kind),
        run: () => {
          const href = hitHref(h);
          if (!href) return;
          rememberRecentRecord(userId, { href, label: h.title, kind: h.kind });
          void navigate(href);
        },
      };
    });
    return [...server, ...branches];
  }, [
    searching,
    parsed.term,
    term,
    entities.data,
    scopeOptions,
    setScope,
    navigate,
    t,
    hitSubtitle,
    userId,
  ]);

  const entityHeadings: [EntityKind, string][] = [
    ["athlete", t("console.palette.entity.athlete")],
    ["guardian", t("console.palette.entity.guardian")],
    ["team", t("console.palette.entity.team")],
    ["document", t("console.palette.entity.document")],
    ["staff", t("console.palette.entity.staff")],
    ["invoice", t("console.palette.entity.invoice")],
    ["order", t("console.palette.entity.order")],
    ["session", t("console.palette.entity.session")],
    ["lead", t("console.palette.entity.lead")],
    ["branch", scopeLabel("branch", { plural: true })],
  ];

  const run = (key: string, source: Map<string, Command>) => {
    const c = source.get(key);
    if (!c) return;
    const entity = c.id.startsWith("entity.") || c.id.startsWith("recent.");
    track("click", {
      target: entity ? `palette.${c.id.split(".")[1]}` : `palette.${c.id}`,
      area: "palette",
    });
    if (!entity) {
      rememberFrequent(userId, c.id);
      setStamp((s) => s + 1);
    }
    onOpenChange(false);
    c.run();
  };

  // One lookup for everything rendered; the item id is `<section>:<command id>`.
  const lookup = new Map<string, Command>();
  const row = (section: string, c: Command, extra = "") => {
    const key = `${section}:${c.id}`;
    lookup.set(key, c);
    // Search hits always match (the server already filtered them); a page also matches its area.
    const area = navHeadings.get(c.id);
    const prefix = c.id.startsWith("entity.")
      ? `${ALWAYS}${extra}`
      : `${extra}${area ? `${area} ` : ""}`;
    const hint = c.hint ?? area;
    return (
      <CommandUi.Item
        key={key}
        id={key}
        textValue={`${prefix}${c.title} ${[...(c.keywords ?? []), c.description ?? ""].join(" ")}`}
      >
        {c.icon}
        <span className="flex-1 truncate">
          {FOUND.test(c.id) ? <Highlight text={c.title} term={parsed.term} /> : c.title}
        </span>
        {hint ? <span className="type-small truncate text-muted">{hint}</span> : null}
        {c.shortcut ? <Shortcut shortcut={c.shortcut} /> : null}
      </CommandUi.Item>
    );
  };
  const group = (heading: ReactNode, section: string, list: readonly Command[], extra = "") =>
    list.length ? (
      <CommandUi.Group key={section} heading={heading}>
        {list.map((c) => row(section, c, extra))}
      </CommandUi.Group>
    ) : null;

  const catIcon = "size-4 shrink-0";
  const category: Record<PaletteCategory, { title: string; icon: ReactNode }> = {
    record: {
      title: t("console.palette.records"),
      icon: <Hashtag aria-hidden className={catIcon} />,
    },
    "page-commands": { title: "", icon: <Layers aria-hidden className={catIcon} /> },
    recent: {
      title: t("console.palette.recent"),
      icon: <ClockArrowRotateLeft aria-hidden className={catIcon} />,
    },
    people: {
      title: t("console.palette.cat.people"),
      icon: <Persons aria-hidden className={catIcon} />,
    },
    teams: {
      title: t("console.palette.entity.team"),
      icon: <Cube aria-hidden className={catIcon} />,
    },
    documents: {
      title: t("console.palette.entity.document"),
      icon: <FileText aria-hidden className={catIcon} />,
    },
    records: {
      title: t("console.palette.records"),
      icon: <Receipt aria-hidden className={catIcon} />,
    },
    branches: {
      title: scopeLabel("branch", { plural: true }),
      icon: <MapPin aria-hidden className={catIcon} />,
    },
    create: { title: t("console.palette.create"), icon: <Plus aria-hidden className={catIcon} /> },
    import: {
      title: t("console.palette.cat.import"),
      icon: <ArrowUpFromLine aria-hidden className={catIcon} />,
    },
    pages: {
      title: t("console.palette.cat.pages"),
      icon: <Compass aria-hidden className={catIcon} />,
    },
    settings: {
      title: t("console.palette.settings"),
      icon: <Gear aria-hidden className={catIcon} />,
    },
    actions: {
      title: t("console.palette.commands"),
      icon: <Sliders aria-hidden className={catIcon} />,
    },
    help: {
      title: t("console.palette.help"),
      icon: <CircleQuestion aria-hidden className={catIcon} />,
    },
    assistant: {
      title: t("console.palette.cat.assistant"),
      icon: <AiMark size={16} />,
    },
  };
  const catHeading = (c: PaletteCategory, title = category[c].title, aside?: ReactNode) => (
    <span className="flex w-full items-center gap-2 text-muted">
      {category[c].icon}
      {title}
      {aside ? <span className="type-small ms-auto font-normal">{aside}</span> : null}
    </span>
  );
  // The open page's commands (ui.md 5g.3): the innermost group is headed "On this page · <page>",
  // keeping its own heading beside it when that says more (an athlete's drawer); the rest keep theirs.
  const genericPageHeading = t("console.actions.pageHeading");
  const pageHeading = (heading: string, i: number) =>
    i === 0 && pageTitle
      ? catHeading(
          "page-commands",
          t("console.palette.shell.onPage", { page: pageTitle }),
          heading && heading !== genericPageHeading ? heading : undefined,
        )
      : catHeading("page-commands", heading);

  // Rows the live search found (narrowed by the kind chip) plus every built-in command, folded
  // into categories. Typed text turns the assistant command into the "Ask …" row below.
  const typed = assistantPrompt(input);
  // Help: the open page's own help record (the one the info card and Help panel read), and the
  // Help panel itself. Always offered, found by what the page says about itself.
  const helpCommands: Command[] =
    pageHelp.helpId || pageHelp.guide || pageHelp.summary
      ? [
          {
            id: "help.page",
            title: t("console.palette.help.page"),
            description: pageHelp.summary ?? undefined,
            group: "help",
            keywords: pageHelp.summary ? [pageHelp.summary] : [],
            icon: <CircleQuestion aria-hidden className="size-4 shrink-0 text-muted" />,
            run: () =>
              pageHelp.guide
                ? void navigate(pageHelp.guide)
                : window.dispatchEvent(new Event(OPEN_HELP_EVENT)),
          },
        ]
      : [];
  const pool: Command[] = [
    ...hits.filter((h) => !parsed.kind || h.id.startsWith(`entity.${parsed.kind}.`)),
    // The Assistant has its own first row, so its plain command is not listed twice.
    ...commands.filter((c) => c.id !== "action.assistant"),
    ...helpCommands,
  ];
  const sections = groupByCategory(pool, commandCategory);
  // The Assistant is always the first row: typed text goes to its draft (not sent), nothing typed opens it.
  const assistantRow: Command = {
    id: "entity.assistant.ask",
    title: typed
      ? t("console.palette.askAbout", { text: typed })
      : t("console.palette.askAssistant"),
    description: t("console.palette.askAboutHint"),
    group: "action",
    icon: <AiMark size={16} />,
    shortcut: typed ? undefined : SHORTCUTS.assistant,
    run: () => assistant.open(typed ? { prompt: typed, send: false } : undefined),
  };
  const seeAllRow: Command | null = searching
    ? {
        id: "entity.search.all",
        title: t("console.palette.seeAll", { text: parsed.term }),
        description: t("console.palette.seeAllHint"),
        group: "navigate",
        icon: <Magnifier aria-hidden className="size-4 shrink-0 text-muted" />,
        run: () => void navigate(searchHref(parsed.term, parsed.kind)),
      }
    : null;
  // Start a form with the typed words (K1): only the forms this person may open.
  const quickRows: Command[] = quickOn
    ? quickActionsFor({ input, kind: parsed.kind, displayId: displayId !== null })
        .filter((q) => canOpen(QUICK_ACTION_HREF[q.kind]))
        .map((q) => ({
          id: `quick.${q.kind}`,
          title: t(QUICK_TITLE[q.kind], { text: q.text }),
          description: t("console.palette.quick.hint"),
          group: "create",
          icon:
            q.kind === "announce" ? (
              <Megaphone aria-hidden className="size-4 shrink-0 text-muted" />
            ) : (
              <Plus aria-hidden className="size-4 shrink-0 text-muted" />
            ),
          run: () => {
            handOff(q);
            void navigate(QUICK_ACTION_HREF[q.kind]);
          },
        }))
    : [];
  const noRecords = searching && !entities.isFetching && !entities.isError && hits.length === 0;
  const status =
    searching && entities.isFetching
      ? t("console.palette.searching")
      : searching && entities.isError
        ? t("console.palette.searchError")
        : noRecords
          ? t("console.palette.noRecords", { text: parsed.term })
          : null;
  // With Recent showing: how many it keeps and that sign-out clears them (clearRecents, console-session).
  const recentFoot =
    !input && recents.length ? t("console.palette.shell.recentFoot", { count: RECENT_MAX }) : null;

  const dialog = (
    <CommandUi.Dialog
      aria-label={t("console.palette.dialog")}
      filter={matchesInput}
      inputValue={input}
      onInputChange={setInput}
      className={
        sheet
          ? "flex h-full min-h-0 flex-col !max-h-none !max-w-none rounded-none bg-transparent shadow-none"
          : "glass is-floating border max-sm:h-dvh max-sm:!max-h-none max-sm:w-screen max-sm:!max-w-none max-sm:rounded-none max-sm:pt-[env(safe-area-inset-top)] max-sm:flex max-sm:flex-col"
      }
    >
      <CommandUi.InputGroup aria-label={t("console.palette.search")}>
        <CommandUi.InputGroup.Prefix>
          <Magnifier aria-hidden className="size-4 text-muted" />
        </CommandUi.InputGroup.Prefix>
        <CommandUi.InputGroup.Input placeholder={t("console.palette.placeholder")} />
        <CommandUi.InputGroup.ClearButton />
      </CommandUi.InputGroup>
      {input.trim() ? (
        <div
          role="group"
          aria-label={t("console.palette.kinds")}
          className="flex flex-wrap gap-1.5 px-3 pb-2 pt-1"
        >
          <button
            type="button"
            aria-pressed={!parsed.kind}
            onClick={() => {
              setInput(parsed.term);
            }}
            className="rounded-full px-3 py-1 type-small transition-colors aria-pressed:bg-accent aria-pressed:text-accent-foreground hover:bg-surface-row-hover"
          >
            {t("console.palette.kind.all")}
          </button>
          {entityHeadings.map(([kind, heading]) => (
            <button
              key={kind}
              type="button"
              aria-pressed={parsed.kind === kind}
              onClick={() => {
                setInput(`${KIND_PREFIX[kind]} ${parsed.term}`);
              }}
              className="rounded-full px-3 py-1 type-small transition-colors aria-pressed:bg-accent aria-pressed:text-accent-foreground hover:bg-surface-row-hover"
            >
              {heading}
            </button>
          ))}
        </div>
      ) : null}
      <CommandUi.List
        aria-label={t("console.palette.sections")}
        className="max-sm:min-h-0 max-sm:flex-1 max-sm:overflow-y-auto"
        renderEmptyState={() =>
          entities.isFetching && searching ? (
            t("console.palette.searching")
          ) : (
            <span className="flex flex-col gap-1">
              <span>{t("console.palette.empty")}</span>
              <span className="type-small text-muted">{t("console.palette.emptyHint")}</span>
            </span>
          )
        }
        onAction={(key) => run(String(key), lookup)}
      >
        {group(catHeading("assistant"), "assistant", [assistantRow], ALWAYS)}
        {seeAllRow ? group(null, "seeall", [seeAllRow], ALWAYS) : null}
        {group(
          catHeading("create", t("console.palette.quick.heading")),
          "quick",
          quickRows,
          ALWAYS,
        )}
        {group(catHeading("record"), "record", recordCommands, input)}
        {pageGroups.map((g, i) => group(pageHeading(g.heading, i), `page${i}`, g.commands))}
        {!input
          ? group(
              catHeading(
                "recent",
                t("console.palette.recent"),
                t("console.palette.shell.recentOrder"),
              ),
              "recent",
              recents,
              `${t("console.palette.recent")} `,
            )
          : null}
        {sections.map((sec) =>
          group(catHeading(sec.category), `cat-${sec.category}`, sec.items, ""),
        )}
      </CommandUi.List>
      <CommandUi.Footer className="flex items-center gap-4 max-sm:pb-[env(safe-area-inset-bottom)]">
        {recentFoot && !status ? (
          <span className="type-small me-auto text-muted" data-testid="palette-recent-foot">
            {recentFoot}
          </span>
        ) : null}
        <span
          aria-live="polite"
          className={`type-small text-muted ${recentFoot && !status ? "" : "me-auto"}`}
          role="status"
        >
          {status}
        </span>
        <span className="type-small hidden items-center gap-1.5 text-muted sm:flex">
          <Kbd>
            <Kbd.Abbr keyValue="up" />
          </Kbd>
          <Kbd>
            <Kbd.Abbr keyValue="down" />
          </Kbd>
          {t("console.palette.footer.navigate")}
        </span>
        <span className="type-small hidden items-center gap-1.5 text-muted sm:flex">
          <Kbd>
            <Kbd.Abbr keyValue="enter" />
          </Kbd>
          {t("console.palette.footer.open")}
        </span>
        <span className="type-small hidden items-center gap-1.5 text-muted sm:flex">
          <Kbd>
            <Kbd.Abbr keyValue="escape" />
          </Kbd>
          {t("console.palette.footer.close")}
        </span>
      </CommandUi.Footer>
    </CommandUi.Dialog>
  );

  // A phone under the new shell: the palette is a full-height sheet, its field at the top (R1-15).
  if (sheet) {
    return (
      <CommandUi>
        <PhoneSheet
          fullHeight
          bare
          ariaLabel={t("console.palette.dialog")}
          isOpen={isOpen}
          testId="command-sheet"
          onOpenChange={onOpenChange}
        >
          {dialog}
        </PhoneSheet>
      </CommandUi>
    );
  }
  return (
    <CommandUi>
      <CommandUi.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
        <CommandUi.Container className="max-sm:p-0" size="lg">
          {dialog}
        </CommandUi.Container>
      </CommandUi.Backdrop>
    </CommandUi>
  );
}
