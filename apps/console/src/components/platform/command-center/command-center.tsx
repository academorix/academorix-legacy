import type { SearchHit } from "@academorix/api";
import { useEntitySearch, useResolveRecord, MIN_SEARCH_LENGTH } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { parseDisplayId } from "@academorix/domain";
import { useActiveScope, useScopeLabel } from "@academorix/tenancy";
import {
  ArrowUpFromLine,
  Calendar,
  Compass,
  Cube,
  FileText,
  Gear,
  Hashtag,
  MapPin,
  Person,
  PersonPlus,
  Persons,
  Magnifier,
  Plus,
  Receipt,
  Sparkles,
  ClockArrowRotateLeft,
  CircleQuestion,
  Star,
  Layers,
  Sliders,
} from "@gravity-ui/icons";
import { Kbd } from "@heroui/react";
import { Command as CommandUi } from "@heroui-pro/react/command";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { useAssistant } from "@/components/dashboard/assistant";
import { useDebounced } from "@/components/dashboard/filters";
import { formatDateTime } from "@/components/dashboard/format";
import { useStaffLabels } from "@/components/dashboard/staff/staff-labels";
import { useCanOpen } from "@/lib/access";
import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";

import { notify } from "../notify";
import { recordHref } from "../records/record-links";

import {
  assistantPrompt,
  commandCategory,
  groupByCategory,
  type PaletteCategory,
} from "./grouping";
import { parseQuery, type EntityKind, KIND_PREFIX } from "./query";
import { ALWAYS_MATCH, matchesInput } from "./quick-links";
import { readFrequent, readRecents, rememberFrequent, topFrequent } from "./recents";
import { usePageCommandGroups, type Command, type CommandShortcut } from "./registry";
import { ShortcutKbd } from "./shortcut-kbd";
import { useBuiltInCommands, type BuiltInHandlers } from "./use-commands";

/*
 * The command center (spec 051 D7, spec 056 §3, X.5): ⌘K / Ctrl+K from anywhere. Raycast-like:
 * contextual commands of the open page first, then Recent and Frequent (empty input), live
 * entity search (athletes, guardians, teams, documents from the server; branches from the
 * caller's scope tree), Create, the nav sections, Settings, Actions and Help. Everything is a
 * typed `Command` (./registry), so the same list can be offered to the assistant.
 */

export interface CommandCenterProps extends BuiltInHandlers {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Entity rows come from the server already matched: the list's own filter must not drop them. */
const ALWAYS = ALWAYS_MATCH;

function Shortcut({ shortcut }: { shortcut: CommandShortcut }) {
  return <ShortcutKbd className="ms-auto" shortcut={shortcut} />;
}

const ENTITY_ICON: Partial<Record<string, ReactNode>> = {
  athlete: <Person aria-hidden className="size-4 shrink-0 text-muted" />,
  guardian: <Persons aria-hidden className="size-4 shrink-0 text-muted" />,
  team: <Cube aria-hidden className="size-4 shrink-0 text-muted" />,
  document: <FileText aria-hidden className="size-4 shrink-0 text-muted" />,
  staff: <Person aria-hidden className="size-4 shrink-0 text-muted" />,
  invoice: <FileText aria-hidden className="size-4 shrink-0 text-muted" />,
  order: <FileText aria-hidden className="size-4 shrink-0 text-muted" />,
  session: <Calendar aria-hidden className="size-4 shrink-0 text-muted" />,
  lead: <PersonPlus aria-hidden className="size-4 shrink-0 text-muted" />,
  branch: <MapPin aria-hidden className="size-4 shrink-0 text-muted" />,
};

const DEFAULT_ENTITY_ICON = <Hashtag aria-hidden className="size-4 shrink-0 text-muted" />;

function hitHref(h: SearchHit): string | null {
  switch (h.kind) {
    case "athlete":
      return `/people/athletes/${h.id}`;
    case "guardian":
      return `/people/athletes/${h.athleteId}?tab=guardians`;
    case "document":
      return `/people/athletes/${h.athleteId}?tab=documents`;
    case "team":
      return `/teams/rosters?team=${h.id}`;
    case "staff":
      return `/people/staff/${h.id}`;
    case "invoice":
      return `/finance/invoices?q=${encodeURIComponent(h.title)}`;
    case "order":
      return `/commerce/orders/${h.id}`;
    case "session":
      return recordHref("session", h.id);
    case "lead":
      return `/enrollment/leads/${encodeURIComponent(h.id)}`;
    default:
      return null;
  }
}

export function CommandCenter({ isOpen, onOpenChange, ...handlers }: CommandCenterProps) {
  const navigate = useNavigate();
  const track = useTrack();
  const t = useT();
  const canOpen = useCanOpen();
  const scopeLabel = useScopeLabel();
  const staffLabels = useStaffLabels();
  const { me } = useConsoleSession();
  const { options: scopeOptions, setScope } = useActiveScope();
  const pageGroups = usePageCommandGroups();
  const { commands, navHeadings } = useBuiltInCommands(handlers);
  const assistant = useAssistant();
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

  // Recent and Frequent are read when the palette opens (they change on every run).
  const [stamp, setStamp] = useState(0);
  const byId = useMemo(() => new Map(commands.map((c) => [c.id, c])), [commands]);
  const recents = useMemo(
    () =>
      isOpen
        ? readRecents(userId)
            .map((id) => byId.get(`nav.${id}`))
            .filter((c): c is Command => !!c)
            .slice(0, 5)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `stamp` re-reads after a run
    [isOpen, userId, byId, stamp],
  );
  const frequent = useMemo(() => {
    if (!isOpen) return [];
    const recentIds = new Set(recents.map((c) => c.id));
    return topFrequent(readFrequent(userId), 8)
      .map((id) => byId.get(id))
      .filter((c): c is Command => !!c && !recentIds.has(c.id))
      .slice(0, 4);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `stamp` re-reads after a run
  }, [isOpen, userId, byId, recents, stamp]);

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
      const sub =
        h.kind === "athlete" && h.subtitle
          ? t.dynamic(`console.athletes.status.${h.subtitle}`, h.subtitle)
          : h.kind === "staff" && h.subtitle
            ? staffLabels.title(h.subtitle)
            : h.kind === "session" && h.subtitle
              ? formatDateTime(h.subtitle)
              : h.kind === "lead" && h.subtitle
                ? t.dynamic(`console.enrollment.domain.leadStage.${h.subtitle}`, h.subtitle)
                : (h.subtitle ?? undefined);
      return {
        id: `entity.${h.kind}.${h.id}`,
        title: h.title,
        description: sub,
        group: "navigate",
        hint: sub,
        icon: ENTITY_ICON[h.kind] ?? DEFAULT_ENTITY_ICON,
        run: () => {
          const href = hitHref(h);
          if (href) void navigate(href);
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
    staffLabels,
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

  const kindLabels: Record<EntityKind, string> = useMemo(
    () => ({
      athlete: t("console.palette.entity.athlete"),
      guardian: t("console.palette.entity.guardian"),
      team: t("console.palette.entity.team"),
      document: t("console.palette.entity.document"),
      staff: t("console.palette.entity.staff"),
      invoice: t("console.palette.entity.invoice"),
      order: t("console.palette.entity.order"),
      session: t("console.palette.entity.session"),
      lead: t("console.palette.entity.lead"),
      branch: scopeLabel("branch", { plural: true }),
    }),
    [t, scopeLabel],
  );

  const run = (key: string, source: Map<string, Command>) => {
    const c = source.get(key);
    if (!c) return;
    const entity = c.id.startsWith("entity.");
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
        <span className="flex-1 truncate">{c.title}</span>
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
    frequent: {
      title: t("console.palette.frequent"),
      icon: <Star aria-hidden className={catIcon} />,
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
      icon: <Sparkles aria-hidden className={`${catIcon} text-(--mark)`} />,
    },
  };
  const catHeading = (c: PaletteCategory, title = category[c].title) => (
    <span className="flex items-center gap-2 text-muted">
      {category[c].icon}
      {title}
    </span>
  );

  // Rows the live search found (narrowed by the kind chip) plus every built-in command, folded
  // into categories. Typed text turns the assistant command into the "Ask …" row below.
  const typed = assistantPrompt(input);
  const pool: Command[] = [
    ...hits.filter((h) => !parsed.kind || h.id.startsWith(`entity.${parsed.kind}.`)),
    ...commands.filter((c) => !(typed && c.id === "action.assistant")),
  ];
  const sections = groupByCategory(pool, commandCategory);
  const assistantRow: Command | null = typed
    ? {
        id: "entity.assistant.ask",
        title: t("console.palette.askAbout", { text: typed }),
        description: t("console.palette.askAboutHint"),
        group: "action",
        icon: <Sparkles aria-hidden className="size-4 shrink-0 text-(--mark)" />,
        shortcut: undefined,
        run: () => assistant.open({ prompt: typed, send: true }),
      }
    : null;

  return (
    <CommandUi>
      <CommandUi.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
        <CommandUi.Container className="max-sm:p-0" size="lg">
          <CommandUi.Dialog
            aria-label={t("console.palette.dialog")}
            filter={matchesInput}
            inputValue={input}
            onInputChange={setInput}
            className="max-sm:h-dvh max-sm:!max-h-none max-sm:w-screen max-sm:!max-w-none max-sm:rounded-none max-sm:pt-[env(safe-area-inset-top)] max-sm:flex max-sm:flex-col"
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
                  className="rounded-full px-3 py-1 type-small transition-colors aria-pressed:bg-accent aria-pressed:text-accent-foreground hover:bg-surface-hover"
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
                    className="rounded-full px-3 py-1 type-small transition-colors aria-pressed:bg-accent aria-pressed:text-accent-foreground hover:bg-surface-hover"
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
                entities.isFetching && searching
                  ? t("console.palette.searching")
                  : t("console.palette.empty")
              }
              onAction={(key) => run(String(key), lookup)}
            >
              {group(catHeading("record"), "record", recordCommands, input)}
              {pageGroups.map((g, i) => group(g.heading, `page${i}`, g.commands))}
              {!input ? (
                <>
                  {group(
                    catHeading("recent"),
                    "recent",
                    recents,
                    `${t("console.palette.recent")} `,
                  )}
                  {group(
                    catHeading("frequent"),
                    "frequent",
                    frequent,
                    `${t("console.palette.frequent")} `,
                  )}
                </>
              ) : null}
              {sections.map((sec) =>
                group(catHeading(sec.category), `cat-${sec.category}`, sec.items, ""),
              )}
              {assistantRow
                ? group(catHeading("assistant"), "assistant", [assistantRow], ALWAYS)
                : null}
            </CommandUi.List>
            <CommandUi.Footer className="flex items-center gap-4 max-sm:pb-[env(safe-area-inset-bottom)]">
              <span aria-live="polite" className="type-small me-auto text-muted" role="status">
                {searching && entities.isFetching
                  ? t("console.palette.searching")
                  : searching && entities.isError
                    ? t("console.palette.searchError")
                    : null}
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
        </CommandUi.Container>
      </CommandUi.Backdrop>
    </CommandUi>
  );
}
