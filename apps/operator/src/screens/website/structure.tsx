import type {
  WebsiteHeaderLabels,
  WebsiteStructure,
  WebsiteStructureChange,
  WebsiteStructureEdit,
  WebsiteStructureGroup,
  WebsiteStructurePage,
  WebsiteStructureProblem,
} from "@academorix/api";
import {
  useDiscardWebsiteStructure,
  usePublishWebsiteStructure,
  useSaveWebsiteStructure,
  useWebsiteStructure,
  useWebsiteStructureCheck,
} from "@academorix/api/react";
import {
  ArrowDown,
  ArrowRotateRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleExclamation,
  Ellipsis,
  Pencil,
  Plus,
  TrashBin,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  Button,
  Description,
  Disclosure,
  Dropdown,
  Input,
  Label,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@heroui/react";
import { useMemo, useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer";
import { ToneChip } from "@/components/tone-chip";
import { useI18n } from "@/lib/i18n";
import { useWebsiteT } from "@/lib/website/i18n";
import {
  canPublishStructure,
  draftsValid,
  filterGroups,
  flatPages,
  goesToValid,
  headerEdit,
  moveStep,
  moveToGroup,
  moveWithinGroup,
  pageCount,
  parseWhere,
  reorderDrafts,
  topicChips,
  topicProblems,
  topicsEdit,
  toDraft,
  newTopicKey,
  blockingProblems,
  type TopicDraft,
} from "@/lib/website/structure";
import { structureStrings } from "@/lib/website/structure-strings";
import { PageHeader, RefreshAction, SearchBox, StatusNote, Loading } from "@/ui";

import { Address, ContentError, copyText, NoAccess, useContentWords } from "./content-parts";
import {
  ActionDialog,
  FrameEmpty,
  isNoPermission,
  ReadOnlyNote,
  toastDone,
  WriteError,
} from "./ui";

/*
 * Website > Structure (board OpsStructure): the site map as a tree. Menu groups with their pages,
 * each page's product bar topics, its previous and next neighbours, its header button, and the
 * link checks. Drag a row to reorder it inside its group; edit a page's topics and header button
 * in a drawer; every edit is saved to a DRAFT of the navigation documents (capability only), and
 * publishing the structure checks every link first and asks for a fresh second factor. A broken
 * link blocks publishing; a page with no product bar only warns. Reads are open to every
 * operator; edits need the roster capability `website` (`canEdit`).
 */

type View = "tree" | "flat";
type Dialog = "publish" | "discard" | null;

export function WebsiteStructureScreen() {
  const w = useWebsiteT(structureStrings);
  const query = useWebsiteStructure();

  if (query.isPending) {
    return (
      <div className="space-y-4">
        <PageHeader title={w("title")} />
        <Loading rows={9} />
      </div>
    );
  }
  if (query.isError && !query.data) {
    return (
      <div className="space-y-4">
        <PageHeader title={w("title")} />
        {isNoPermission(query.error) ? (
          <NoAccess title={w("noAccessTitle")} />
        ) : (
          <ContentError error={query.error} what={w("what")} onRetry={() => void query.refetch()} />
        )}
      </div>
    );
  }
  if (!query.data) return null;
  return (
    <StructureBody
      data={query.data}
      isFetching={query.isFetching}
      onRefresh={() => void query.refetch()}
    />
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The screen                                                                                 */
/* ------------------------------------------------------------------------------------------ */

function StructureBody({
  data,
  isFetching,
  onRefresh,
}: {
  data: WebsiteStructure;
  isFetching: boolean;
  onRefresh: () => void;
}) {
  const w = useWebsiteT(structureStrings);
  const { when } = useContentWords();
  const save = useSaveWebsiteStructure();
  const checkQuery = useWebsiteStructureCheck();
  const [view, setView] = useState<View>("tree");
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<{
    page: WebsiteStructurePage;
    group: WebsiteStructureGroup;
  } | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState<{ text: string; kind: "success" | "default" } | null>(null);

  const { canEdit } = data;
  // The newest check wins: the one the map came with, or the one the button just ran.
  const check =
    checkQuery.data && checkQuery.data.checkedAt >= data.check.checkedAt
      ? checkQuery.data
      : data.check;
  const blocking = blockingProblems(check.problems);
  const groups = useMemo(() => filterGroups(data.groups, search), [data.groups, search]);
  const total = pageCount(data.groups);
  const searching = search.trim() !== "";
  const pagesWithoutBar = data.groups.flatMap((g) => g.pages).filter((pg) => !pg.hasBar);

  const saveEdits = (edits: WebsiteStructureEdit[], text: string, onDone?: () => void) => {
    if (edits.length === 0) return;
    save.mutate(
      { edits },
      {
        onSuccess: () => {
          setNotice({ text, kind: "success" });
          toastDone(text);
          onDone?.();
        },
      },
    );
  };

  const allCollapsed = data.groups.length > 0 && data.groups.every((g) => collapsed.has(g.key));

  return (
    <div className="space-y-4">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={isFetching} onRefresh={onRefresh} />
            <Button
              isPending={checkQuery.isFetching}
              size="sm"
              variant="secondary"
              onPress={() => void checkQuery.refetch()}
            >
              <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
              {w("checkLinks")}
            </Button>
            {canEdit ? (
              <Button
                isDisabled={!canPublishStructure(data, canEdit)}
                size="sm"
                variant="primary"
                onPress={() => setDialog("publish")}
              >
                {w("publishStructure")}
              </Button>
            ) : null}
          </>
        }
        badge={
          data.hasDraft ? (
            <ToneChip
              icon={Pencil}
              label={w("draftChip", { count: Math.max(1, data.changes.length) })}
              size="md"
              tone="accent"
            />
          ) : null
        }
        description={w("description", { count: total })}
        title={w("title")}
      />

      {!canEdit ? <ReadOnlyNote /> : null}
      {data.source === "fake" ? (
        <p className="text-sm text-muted" role="status">
          {w("sampleData")}
        </p>
      ) : null}
      {notice ? (
        <StatusNote
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={notice.text}
        />
      ) : null}
      <WriteError error={save.error} />

      {blocking.length > 0 ? <ProblemsBlock problems={blocking} groups={data.groups} /> : null}

      {pagesWithoutBar.length > 0 ? (
        <StatusNote
          body={
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>{w("warnNoBarNote")}</span>
              {canEdit ? (
                <Button
                  size="sm"
                  variant="tertiary"
                  onPress={() => {
                    const first = pagesWithoutBar[0];
                    const g = data.groups.find((x) =>
                      x.pages.some((pg) => pg.href === first?.href),
                    );
                    if (first && g) setEditing({ page: first, group: g });
                  }}
                >
                  {w("openPage")}
                </Button>
              ) : null}
            </span>
          }
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={w("warnNoBar", {
            count: pagesWithoutBar.length,
            pages: pagesWithoutBar.map((pg) => `${pg.name}, ${pg.href}`).join("; "),
          })}
        />
      ) : null}

      {data.hasDraft ? (
        <ChangesBlock
          canEdit={canEdit}
          changes={data.changes}
          groups={data.groups}
          onDiscard={() => setDialog("discard")}
          onPublish={() => setDialog("publish")}
          canPublish={canPublishStructure(data, canEdit)}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <SearchBox label={w("search")} value={search} onChange={setSearch} />
        <ToggleButtonGroup
          disallowEmptySelection
          aria-label={w("viewLabel")}
          selectedKeys={[view]}
          selectionMode="single"
          size="sm"
          onSelectionChange={(keys) => {
            const [next] = [...keys] as View[];
            if (next) setView(next);
          }}
        >
          <ToggleButton id="tree">{w("viewTree")}</ToggleButton>
          <ToggleButton id="flat">
            <ToggleButtonGroup.Separator />
            {w("viewFlat")}
          </ToggleButton>
        </ToggleButtonGroup>
        {view === "tree" && data.groups.length > 0 ? (
          <Button
            size="sm"
            variant="tertiary"
            onPress={() =>
              setCollapsed(allCollapsed ? new Set() : new Set(data.groups.map((g) => g.key)))
            }
          >
            {allCollapsed ? w("expandAll") : w("collapseAll")}
          </Button>
        ) : null}
        <p className="ms-auto text-xs text-muted" role="status">
          {check.links > 0 || check.checkedAt
            ? w("linksChecked", { when: when(check.checkedAt), count: check.links })
            : w("notChecked")}
        </p>
      </div>
      {canEdit && view === "tree" && !searching ? (
        <p className="text-xs text-muted">{w("dragHint")}</p>
      ) : null}
      {data.publishedAt ? (
        <p className="text-xs text-muted">
          {data.publishedBy?.name
            ? w("lastPublishedBy", { when: when(data.publishedAt), name: data.publishedBy.name })
            : w("lastPublished", { when: when(data.publishedAt) })}
        </p>
      ) : null}

      {data.groups.length === 0 ? (
        <FrameEmpty body={w("emptyAllBody")} title={w("emptyAllTitle")} />
      ) : groups.length === 0 ? (
        <FrameEmpty
          action={
            <Button size="sm" variant="secondary" onPress={() => setSearch("")}>
              {w("clearSearch")}
            </Button>
          }
          title={w("emptySearchTitle")}
        />
      ) : view === "flat" ? (
        <FlatList
          canEdit={canEdit}
          groups={groups}
          onEdit={(page, group) => setEditing({ page, group })}
        />
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <GroupBlock
              key={g.key}
              allGroups={data.groups}
              canEdit={canEdit}
              collapsed={collapsed.has(g.key)}
              group={g}
              reorderable={canEdit && !searching && !save.isPending}
              onEdit={(page) => setEditing({ page, group: g })}
              onSave={(edit, name) => saveEdits([edit], w("moved", { page: name }))}
              onToggle={() =>
                setCollapsed((s) => {
                  const next = new Set(s);
                  if (next.has(g.key)) next.delete(g.key);
                  else next.add(g.key);
                  return next;
                })
              }
            />
          ))}
        </div>
      )}

      {editing ? (
        <PageDrawer
          key={`${editing.page.href}:${editing.page.hasBar}:${editing.page.topics.length}`}
          error={save.error}
          group={editing.group}
          isPending={save.isPending}
          page={editing.page}
          problems={check.problems}
          onClose={() => setEditing(null)}
          onSave={(edits) =>
            saveEdits(edits, w("saved", { page: editing.page.name }), () => setEditing(null))
          }
        />
      ) : null}
      {dialog === "publish" ? (
        <PublishDialog
          data={data}
          onClose={() => setDialog(null)}
          onDone={(text) => {
            setDialog(null);
            setNotice({ text, kind: "success" });
            toastDone(text);
          }}
        />
      ) : null}
      {dialog === "discard" ? (
        <DiscardDialog
          onClose={() => setDialog(null)}
          onDone={(text) => {
            setDialog(null);
            setNotice({ text, kind: "default" });
            toastDone(text);
          }}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Problems and changes                                                                       */
/* ------------------------------------------------------------------------------------------ */

function whereText(
  w: ReturnType<typeof useWebsiteT<keyof (typeof structureStrings)["en"]>>,
  problem: WebsiteStructureProblem,
  groups: readonly WebsiteStructureGroup[],
): string {
  const where = parseWhere(problem.where);
  const name = (href: string | null) =>
    href ? (groups.flatMap((g) => g.pages).find((pg) => pg.href === href)?.name ?? href) : "";
  switch (where.kind) {
    case "menu": {
      const menu = groups.find((g) => g.key === where.ref)?.label ?? where.ref;
      return problem.label
        ? w("problemWhereMenu", { label: problem.label, menu })
        : w("problemWhereMenuOnly", { menu });
    }
    case "bar":
      return w("problemWhereBar", { page: name(where.ref) });
    case "footer":
      return w("problemWhereFooter");
    case "cta":
      return where.ref ? w("problemWhereCtaOf", { page: name(where.ref) }) : w("problemWhereCta");
    default:
      return w("problemWhereOther", { where: problem.where });
  }
}

function ProblemsBlock({
  problems,
  groups,
}: {
  problems: readonly WebsiteStructureProblem[];
  groups: readonly WebsiteStructureGroup[];
}) {
  const w = useWebsiteT(structureStrings);
  return (
    <StatusNote
      body={
        <ul className="space-y-2 text-sm">
          {problems.map((pr, i) => (
            <li key={`${pr.where}:${pr.href}:${i}`}>
              <span className="block font-medium" dir="auto">
                {whereText(w, pr, groups)}
              </span>
              <span className="block text-xs">
                {w("problemPoints", { href: pr.href })} {pr.blocking ? w("problemBlocks") : ""}
              </span>
            </li>
          ))}
        </ul>
      }
      icon={<CircleExclamation aria-hidden className="size-4" />}
      status="danger"
      title={w("problemsTitle", { count: problems.length })}
    />
  );
}

const CHANGE_TAG: Record<
  WebsiteStructureChange["kind"],
  "tagMoved" | "tagAdded" | "tagRemoved" | "tagChanged"
> = {
  moved: "tagMoved",
  topic_added: "tagAdded",
  topic_removed: "tagRemoved",
  topic_changed: "tagChanged",
  header_changed: "tagChanged",
  bar_added: "tagAdded",
};

function changeText(
  w: ReturnType<typeof useWebsiteT<keyof (typeof structureStrings)["en"]>>,
  c: WebsiteStructureChange,
  groups: readonly WebsiteStructureGroup[],
): string {
  const page = groups.flatMap((g) => g.pages).find((pg) => pg.href === c.href)?.name ?? c.href;
  const detail = c.detail ?? "";
  switch (c.kind) {
    case "moved":
      return detail ? w("cMovedAfter", { page, detail }) : w("cMoved", { page });
    case "topic_added":
      return w("cTopicAdded", { page, detail });
    case "topic_removed":
      return w("cTopicRemoved", { page, detail });
    case "topic_changed":
      return w("cTopicChanged", { page, detail });
    case "header_changed":
      return w("cHeaderChanged", { page });
    case "bar_added":
      return w("cBarAdded", { page });
  }
}

function ChangesBlock({
  changes,
  groups,
  canEdit,
  canPublish,
  onDiscard,
  onPublish,
}: {
  changes: readonly WebsiteStructureChange[];
  groups: readonly WebsiteStructureGroup[];
  canEdit: boolean;
  canPublish: boolean;
  onDiscard: () => void;
  onPublish: () => void;
}) {
  const w = useWebsiteT(structureStrings);
  return (
    <section
      aria-label={w("changesTitle")}
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-heading text-lg font-bold uppercase">{w("changesTitle")}</h2>
          <p className="text-sm text-muted">{w("changesBody")}</p>
        </div>
        {canEdit ? (
          <div className="flex gap-2">
            <Button size="sm" variant="tertiary" onPress={onDiscard}>
              <TrashBin aria-hidden className="size-4" />
              {w("discardAll")}
            </Button>
            <Button isDisabled={!canPublish} size="sm" variant="primary" onPress={onPublish}>
              {w("publishStructure")}
            </Button>
          </div>
        ) : null}
      </div>
      {changes.length > 0 ? (
        <ul className="space-y-2">
          {changes.map((c, i) => (
            <li
              key={`${c.kind}:${c.href}:${c.detail ?? ""}:${i}`}
              className="flex items-start gap-2 text-sm"
            >
              <span className="rounded-control bg-surface-secondary px-1.5 py-0.5 text-xs font-medium">
                {w(CHANGE_TAG[c.kind])}
              </span>
              <span dir="auto">{changeText(w, c, groups)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Groups and rows                                                                            */
/* ------------------------------------------------------------------------------------------ */

function useColumns(
  allGroups: readonly WebsiteStructureGroup[],
  canEdit: boolean,
  onEdit: (page: WebsiteStructurePage, group: WebsiteStructureGroup) => void,
  withGroup: boolean,
) {
  const w = useWebsiteT(structureStrings);
  const { formatLocale } = useI18n();
  const language = formatLocale.startsWith("ar")
    ? "ar"
    : formatLocale.startsWith("ru")
      ? "ru"
      : "en";
  const groupOf = (href: string) => allGroups.find((g) => g.pages.some((pg) => pg.href === href));

  type Row = WebsiteStructurePage & { groupKey: string };
  const columns: DataGridColumn<Row>[] = [
    {
      id: "page",
      header: w("colPage"),
      isRowHeader: true,
      width: "1.4fr",
      minWidth: 200,
      cell: (r) => (
        <div className="min-w-0 space-y-0.5 py-1">
          <p className="font-semibold" dir="auto">
            {r.name}
          </p>
          <Address>{r.href}</Address>
        </div>
      ),
    },
    ...(withGroup
      ? [
          {
            id: "group",
            header: w("colGroup"),
            width: 130,
            cell: (r: Row) => <span className="text-sm">{groupOf(r.href)?.label ?? ""}</span>,
          } satisfies DataGridColumn<Row>,
        ]
      : []),
    {
      id: "topics",
      header: w("colTopics"),
      width: "1.6fr",
      minWidth: 220,
      cell: (r) => {
        if (!r.hasBar) return <ToneChip label={w("noBar")} tone="warning" />;
        const { shown, more } = topicChips(r.topics, 3);
        return (
          <span className="flex flex-wrap items-center gap-1">
            {shown.map((t) => (
              <span
                key={`${t.id ?? t.href ?? t.label}`}
                className="rounded-control bg-surface-secondary px-1.5 py-0.5 text-xs"
                dir="auto"
              >
                {t.label}
                {t.coming ? ` · ${w("comingTopic")}` : ""}
              </span>
            ))}
            {more > 0 ? (
              <span className="rounded-control bg-surface-secondary px-1.5 py-0.5 text-xs text-muted">
                {w("moreTopics", { count: more })}
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      id: "neighbours",
      header: w("colNeighbours"),
      width: 210,
      cell: (r) => (
        <div className="space-y-0.5 text-xs text-muted">
          <p className="flex items-center gap-1">
            <ArrowUp aria-hidden className="size-3" />
            {r.previous ? <Address>{r.previous}</Address> : w("firstPage")}
          </p>
          <p className="flex items-center gap-1">
            <ArrowDown aria-hidden className="size-3" />
            {r.next ? <Address>{r.next}</Address> : w("lastPage")}
          </p>
        </div>
      ),
    },
    {
      id: "header",
      header: w("colHeader"),
      width: 160,
      cell: (r) => {
        const label = r.headerCta ? (r.headerCta.labels[language] ?? r.headerCta.labels.en) : null;
        return label ? (
          <span className="text-sm" dir="auto">
            {label}
          </span>
        ) : (
          <span className="text-sm text-muted">{w("noHeader")}</span>
        );
      },
    },
    {
      id: "links",
      header: w("colLinks"),
      width: 110,
      cell: (r) =>
        r.links === 0 ? (
          <span className="text-xs text-muted">{w("linksNone")}</span>
        ) : r.brokenLinks > 0 ? (
          <ToneChip label={w("linksBroken", { count: r.brokenLinks })} tone="danger" />
        ) : (
          <ToneChip label={w("linksOk", { count: r.links })} tone="success" />
        ),
    },
  ];
  return { columns, groupOf, canEdit, onEdit };
}

type RowWithGroup = WebsiteStructurePage & { groupKey: string };

function PageMenu({
  page,
  group,
  allGroups,
  canEdit,
  onEdit,
  onSave,
}: {
  page: WebsiteStructurePage;
  group: WebsiteStructureGroup;
  allGroups: readonly WebsiteStructureGroup[];
  canEdit: boolean;
  onEdit: () => void;
  onSave: (edit: WebsiteStructureEdit) => void;
}) {
  const w = useWebsiteT(structureStrings);
  const others = allGroups.filter((g) => g.key !== group.key && g.kind === "menu");
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={w("rowActions", { page: page.name })}
        size="sm"
        variant="tertiary"
      >
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={w("rowActions", { page: page.name })}
          onAction={(key) => {
            const k = String(key);
            if (k === "edit") onEdit();
            else if (k === "up" || k === "down") {
              const e = moveStep(group, page.href, k === "up" ? -1 : 1);
              if (e) onSave(e);
            } else if (k === "copy") void copyText(page.href);
            else if (k.startsWith("to:")) {
              const target = allGroups.find((g) => g.key === k.slice(3));
              if (target) onSave(moveToGroup(target, page.href));
            }
          }}
        >
          {canEdit ? (
            <Dropdown.Item id="edit" textValue={w("actEdit")}>
              {w("actEdit")}
            </Dropdown.Item>
          ) : null}
          {canEdit ? (
            <Dropdown.Item id="up" textValue={w("actUp")}>
              {w("actUp")}
            </Dropdown.Item>
          ) : null}
          {canEdit ? (
            <Dropdown.Item id="down" textValue={w("actDown")}>
              {w("actDown")}
            </Dropdown.Item>
          ) : null}
          {canEdit
            ? others.map((g) => (
                <Dropdown.Item
                  key={g.key}
                  id={`to:${g.key}`}
                  textValue={w("actTo", { group: g.label })}
                >
                  {w("actTo", { group: g.label })}
                </Dropdown.Item>
              ))
            : null}
          <Dropdown.Item id="copy" textValue={w("actCopy")}>
            {w("actCopy")}
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

function GroupBlock({
  group,
  allGroups,
  canEdit,
  reorderable,
  collapsed,
  onToggle,
  onEdit,
  onSave,
}: {
  group: WebsiteStructureGroup;
  allGroups: readonly WebsiteStructureGroup[];
  canEdit: boolean;
  reorderable: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onEdit: (page: WebsiteStructurePage) => void;
  onSave: (edit: WebsiteStructureEdit, pageName: string) => void;
}) {
  const w = useWebsiteT(structureStrings);
  const { columns } = useColumns(allGroups, canEdit, () => undefined, false);
  const rows: RowWithGroup[] = group.pages.map((pg) => ({ ...pg, groupKey: group.key }));
  const withActions: DataGridColumn<RowWithGroup>[] = [
    ...columns,
    {
      id: "actions",
      header: <span className="sr-only">{w("colActions")}</span>,
      width: 64,
      align: "end",
      cell: (r) => (
        <PageMenu
          allGroups={allGroups}
          canEdit={canEdit}
          group={group}
          page={r}
          onEdit={() => onEdit(r)}
          onSave={(edit) => onSave(edit, r.name)}
        />
      ),
    },
  ];
  const headingId = `group-${group.key}`;
  return (
    <Disclosure
      className="overflow-hidden rounded-surface border border-separator bg-surface"
      isExpanded={!collapsed}
      onExpandedChange={onToggle}
    >
      <Disclosure.Heading className="flex" id={headingId} level={2}>
        <Disclosure.Trigger
          aria-label={w("toggleGroup", { group: group.label })}
          className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-start"
        >
          <Disclosure.Indicator className="ms-0 shrink-0" />
          <span className="font-heading text-base font-bold uppercase">{group.label}</span>
          <span className="rounded-full bg-surface-secondary px-2 text-xs tabular-nums">
            {group.pages.length}
          </span>
          <span className="text-xs text-muted">
            {group.kind === "menu" ? w("groupMenu") : w("groupSingle")}
          </span>
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="p-0">
          {group.pages.length === 0 ? (
            <div className="p-4">
              <FrameEmpty body={w("emptyBody")} title={w("emptyTitle")} />
            </div>
          ) : (
            <DataGrid<RowWithGroup>
              aria-label={w("tableLabel", { group: group.label })}
              columns={withActions}
              contentClassName="min-w-[960px] table-fixed"
              data={rows}
              getRowId={(r) => r.href}
              scrollContainerClassName="overflow-auto"
              variant="secondary"
              {...(reorderable
                ? {
                    onReorder: (event: {
                      keys: Set<string | number>;
                      reorderedData: RowWithGroup[];
                    }) => {
                      const moved = [...event.keys][0];
                      if (moved === undefined) return;
                      const edit = moveWithinGroup(
                        group.key,
                        event.reorderedData.map((r) => r.href),
                        String(moved),
                      );
                      const name =
                        rows.find((r) => r.href === String(moved))?.name ?? String(moved);
                      if (edit) onSave(edit, name);
                    },
                  }
                : {})}
            />
          )}
        </Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}

function FlatList({
  groups,
  canEdit,
  onEdit,
}: {
  groups: readonly WebsiteStructureGroup[];
  canEdit: boolean;
  onEdit: (page: WebsiteStructurePage, group: WebsiteStructureGroup) => void;
}) {
  const w = useWebsiteT(structureStrings);
  const { columns } = useColumns(groups, canEdit, onEdit, true);
  const rows: RowWithGroup[] = flatPages(groups).map((f) => ({ ...f.page, groupKey: f.groupKey }));
  const withActions: DataGridColumn<RowWithGroup>[] = [
    ...columns,
    {
      id: "actions",
      header: <span className="sr-only">{w("colActions")}</span>,
      width: 64,
      align: "end",
      cell: (r) => {
        const group = groups.find((g) => g.key === r.groupKey);
        return canEdit && group ? (
          <Button
            isIconOnly
            aria-label={w("actEdit")}
            size="sm"
            variant="tertiary"
            onPress={() => onEdit(r, group)}
          >
            <Pencil aria-hidden className="size-4" />
          </Button>
        ) : null;
      },
    },
  ];
  return (
    <DataGrid<RowWithGroup>
      aria-label={w("flatLabel")}
      columns={withActions}
      contentClassName="min-w-[1020px]"
      data={rows}
      getRowId={(r) => r.href}
      scrollContainerClassName="overflow-auto"
      variant="secondary"
    />
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Edit a page                                                                                */
/* ------------------------------------------------------------------------------------------ */

function PageDrawer({
  page,
  group,
  problems,
  isPending,
  error,
  onClose,
  onSave,
}: {
  page: WebsiteStructurePage;
  group: WebsiteStructureGroup;
  problems: readonly WebsiteStructureProblem[];
  isPending: boolean;
  error: unknown;
  onClose: () => void;
  onSave: (edits: WebsiteStructureEdit[]) => void;
}) {
  const w = useWebsiteT(structureStrings);
  const [drafts, setDrafts] = useState<TopicDraft[]>(() => page.topics.map(toDraft));
  const [labels, setLabels] = useState<WebsiteHeaderLabels>({
    en: page.headerCta?.labels.en ?? "",
    ar: page.headerCta?.labels.ar ?? "",
    ru: page.headerCta?.labels.ru ?? "",
  });
  const [goesTo, setGoesTo] = useState(page.headerCta?.href ?? "");
  const [tried, setTried] = useState(false);

  const sibling = group.pages.find((pg) => pg.hasBar && pg.href !== page.href) ?? null;
  const pageProblems = problems.filter((pr) => {
    const where = parseWhere(pr.where);
    return (where.kind === "bar" || where.kind === "cta") && where.ref === page.href;
  });

  const valid = draftsValid(drafts) && goesToValid(goesTo);
  const edits = [topicsEdit(page, drafts), headerEdit(page, labels, goesTo)].filter(
    (e): e is WebsiteStructureEdit => e !== null,
  );

  const setDraft = (key: string, patch: Partial<TopicDraft>) =>
    setDrafts((d) => d.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  return (
    <DetailDrawer
      eyebrow={w("drawerEyebrow", { group: group.label })}
      footer={
        <>
          <Button variant="tertiary" onPress={onClose}>
            {w("cancel")}
          </Button>
          <Button
            isDisabled={edits.length === 0}
            isPending={isPending}
            variant="primary"
            onPress={() => {
              setTried(true);
              if (valid) onSave(edits);
            }}
          >
            {w("keepDraft")}
          </Button>
        </>
      }
      isOpen
      title={page.name}
      onClose={onClose}
    >
      <Address>{page.href}</Address>

      {!page.hasBar ? (
        <StatusNote
          body={
            <div className="space-y-2">
              <p>{w("noBarBody", { group: group.label })}</p>
              <div className="flex flex-col gap-2">
                {sibling ? (
                  <Button
                    isPending={isPending}
                    size="sm"
                    variant="secondary"
                    onPress={() =>
                      onSave([{ op: "copy_bar", href: page.href, from: sibling.href }])
                    }
                  >
                    {w("copyBar", { page: sibling.name })}
                  </Button>
                ) : null}
                <Button
                  isPending={isPending}
                  size="sm"
                  variant="secondary"
                  onPress={() => onSave([{ op: "start_bar", href: page.href }])}
                >
                  <Plus aria-hidden className="size-4" />
                  {w("startBar")}
                </Button>
              </div>
              <p className="text-xs">{w("noBarLeave")}</p>
            </div>
          }
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={w("noBarTitle")}
        />
      ) : null}

      <section aria-label={w("drawerTopics")} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{w("drawerTopics")}</h3>
          <span className="text-xs text-muted">
            {w("drawerTopicsCount", { count: drafts.length })}
          </span>
        </div>
        <ul className="space-y-3">
          {drafts.map((d, i) => {
            const bad = tried ? topicProblems(d) : [];
            return (
              <li key={d.key} className="space-y-2 rounded-surface border border-separator p-3">
                <div className="grid grid-cols-2 gap-2">
                  <TextField
                    isInvalid={bad.includes("label")}
                    name={`label-${d.key}`}
                    value={d.label}
                    onChange={(v) => setDraft(d.key, { label: v })}
                  >
                    <Label>{w("topicLabel")}</Label>
                    <Input dir="auto" />
                    {bad.includes("label") ? (
                      <p className="text-xs text-danger" role="alert">
                        {w("topicLabelRequired")}
                      </p>
                    ) : null}
                  </TextField>
                  <TextField
                    isInvalid={bad.includes("target")}
                    name={`target-${d.key}`}
                    value={d.target}
                    onChange={(v) => setDraft(d.key, { target: v })}
                  >
                    <Label>{w("topicTarget")}</Label>
                    <Input dir="ltr" />
                    {bad.includes("target") ? (
                      <p className="text-xs text-danger" role="alert">
                        {w("topicTargetRequired")}
                      </p>
                    ) : null}
                  </TextField>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Switch isSelected={d.coming} onChange={(v) => setDraft(d.key, { coming: v })}>
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      <Label>{w("topicComing")}</Label>
                    </Switch.Content>
                  </Switch>
                  <span className="flex gap-1">
                    <Button
                      isIconOnly
                      aria-label={w("topicUp")}
                      isDisabled={i === 0}
                      size="sm"
                      variant="tertiary"
                      onPress={() => setDrafts((x) => reorderDrafts(x, d.key, -1))}
                    >
                      <ArrowUp aria-hidden className="size-4" />
                    </Button>
                    <Button
                      isIconOnly
                      aria-label={w("topicDown")}
                      isDisabled={i === drafts.length - 1}
                      size="sm"
                      variant="tertiary"
                      onPress={() => setDrafts((x) => reorderDrafts(x, d.key, 1))}
                    >
                      <ArrowDown aria-hidden className="size-4" />
                    </Button>
                    <Button
                      isIconOnly
                      aria-label={w("topicRemove")}
                      size="sm"
                      variant="tertiary"
                      onPress={() => setDrafts((x) => x.filter((y) => y.key !== d.key))}
                    >
                      <TrashBin aria-hidden className="size-4" />
                    </Button>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted">{w("topicTargetHint")}</p>
        <Button
          size="sm"
          variant="secondary"
          onPress={() =>
            setDrafts((x) => [...x, { key: newTopicKey(), label: "", target: "", coming: false }])
          }
        >
          <Plus aria-hidden className="size-4" />
          {w("addTopic")}
        </Button>
      </section>

      <section aria-label={w("drawerNeighbours")} className="space-y-1">
        <h3 className="text-sm font-semibold">{w("drawerNeighbours")}</h3>
        <p className="text-xs text-muted">
          {page.previous ? w("previousIs", { page: page.previous }) : w("firstPage")}
          {" · "}
          {page.next ? w("nextIs", { page: page.next }) : w("lastPage")}
        </p>
        <p className="text-xs text-muted">{w("drawerNeighboursNote")}</p>
      </section>

      <section aria-label={w("drawerHeader")} className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">{w("drawerHeader")}</h3>
          <p className="text-xs text-muted">{w("drawerHeaderNote")}</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["en", w("headerEn")],
              ["ar", w("headerAr")],
              ["ru", w("headerRu")],
            ] as const
          ).map(([l, name]) => (
            <TextField
              key={l}
              name={`header-${l}`}
              value={labels[l] ?? ""}
              onChange={(v) => setLabels((x) => ({ ...x, [l]: v }))}
            >
              <Label>{name}</Label>
              <Input dir={l === "ar" ? "rtl" : "ltr"} lang={l} />
            </TextField>
          ))}
        </div>
        <TextField
          isInvalid={!goesToValid(goesTo)}
          name="goes-to"
          value={goesTo}
          onChange={setGoesTo}
        >
          <Label>{w("goesTo")}</Label>
          <Input dir="ltr" />
          <Description>{w("goesToHint")}</Description>
          {!goesToValid(goesTo) ? (
            <p className="text-xs text-danger" role="alert">
              {w("goesToInvalid")}
            </p>
          ) : null}
        </TextField>
      </section>

      <StatusNote
        icon={
          page.brokenLinks > 0 ? (
            <CircleExclamation aria-hidden className="size-4" />
          ) : (
            <CircleCheck aria-hidden className="size-4" />
          )
        }
        status={pageProblems.length > 0 || page.brokenLinks > 0 ? "danger" : "success"}
        title={`${w("linksOfPage", { count: page.links })} ${
          page.brokenLinks > 0
            ? w("linksOfPageBroken", { count: page.brokenLinks })
            : w("linksOfPageOk")
        }`}
      />
      <WriteError error={error} />
    </DetailDrawer>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Publish and discard                                                                        */
/* ------------------------------------------------------------------------------------------ */

function PublishDialog({
  data,
  onClose,
  onDone,
}: {
  data: WebsiteStructure;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const w = useWebsiteT(structureStrings);
  const publish = usePublishWebsiteStructure();
  const blocked = blockingProblems(data.check.problems).length > 0;
  return (
    <ActionDialog
      body={
        <div className="space-y-3">
          <p>{w("publishBody")}</p>
          {data.changes.length > 0 ? (
            <>
              <p className="font-medium">{w("publishChanges", { count: data.changes.length })}</p>
              <ul className="space-y-1 text-xs">
                {data.changes.map((c, i) => (
                  <li key={`${c.kind}:${c.href}:${i}`} dir="auto">
                    {changeText(w, c, data.groups)}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {blocked ? (
            <p className="text-sm text-danger" role="alert">
              {w("publishBlocked")}
            </p>
          ) : null}
        </div>
      }
      canConfirm={!blocked}
      confirmLabel={w("publishConfirm")}
      error={publish.error}
      isOpen
      isPending={publish.isPending}
      reason="optional"
      stepUp
      title={w("publishTitle")}
      onClose={onClose}
      onConfirm={(reason) =>
        publish.mutate(reason ? { reason } : {}, {
          onSuccess: (r) => onDone(w("publishedDone", { count: r.linksChecked })),
        })
      }
    />
  );
}

function DiscardDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const w = useWebsiteT(structureStrings);
  const discard = useDiscardWebsiteStructure();
  return (
    <ActionDialog
      body={w("discardBody")}
      confirmLabel={w("discardConfirm")}
      error={discard.error}
      isOpen
      isPending={discard.isPending}
      reason="none"
      title={w("discardTitle")}
      tone="danger"
      onClose={onClose}
      onConfirm={() => discard.mutate({}, { onSuccess: () => onDone(w("discarded")) })}
    />
  );
}
