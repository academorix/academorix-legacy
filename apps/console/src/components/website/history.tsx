import { isApiError, type SiteVersionSummary } from "@academorix/api";
import {
  useRestoreSiteVersion,
  useSaveSiteV2,
  useSiteEditorV2,
  useSiteVersion,
  useSiteVersions,
} from "@academorix/api/react";
import { siteChanges, type SiteDocumentV2, type SiteLocale } from "@academorix/domain";
import {
  ArrowRotateLeft,
  CircleCheck,
  Clock,
  Pencil,
  ClockArrowRotateLeft,
} from "@gravity-ui/icons";
import { Button, Chip, Skeleton } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { formatDateTime } from "@/components/dashboard/datetime";

import {
  EmptyState,
  ErrorState,
  Notice,
  StatusChip,
  SummaryTable,
  type SummaryColumn,
  notify,
} from "@/components/platform";
import { useI18n, useT } from "@/lib/i18n";

import { ScheduleActivity } from "./editor-extras-schedule";
import { NATIVE_LANGUAGE } from "./fields";
import { PublishConfirm } from "./publish-confirm";
import { compareVersions, type CompareRow, type CompareValue } from "./publish-model";
import { changeCount } from "./website-model";
import { EditorSegment } from "./editor-bits";

/*
 * Version history (canvas EditorHistory; docked in the editor's aside as a tab since the 16 Nov
 * work-surface rule, so the list sits above the comparison in one column): every publish of the website is kept (the last 50, none
 * older than 12 months; `GET /marketing/site/v2/versions`). The start column lists your draft, the
 * versions with who published them and when (the one visitors see now marked Live), and the
 * classic site when there is one to go back to; the body compares the chosen one with what is
 * live ("Differences" or "Everything"). "Restore version N as draft" copies it into the draft
 * through the same save and version guard (`POST …/restore`); the live website does not change
 * until someone publishes. A draft with unpublished changes asks first ("Replace your draft?");
 * the toast offers Undo (the previous draft saved back) for 10 minutes. Records or pictures the
 * version had that can't come back are said, not silently dropped.
 *
 * Props: `open` / `onClose` (the editor mounts it); `onRestored` reloads the editor from the new
 * draft and `beforeRestore` stops the autosave first (the editor's `pauseSaves`), as for Back to
 * classic.
 */

type Line = { type: "group"; group: string } | { type: "row"; row: CompareRow };

type Chosen = { type: "draft" } | { type: "version"; id: string } | { type: "classic" };

const UNDO_MS = 10 * 60_000;

export function WebsiteHistory({
  open,
  onClose,
  onRestored,
  beforeRestore,
}: {
  open: boolean;
  onClose: () => void;
  /** The draft is now another version: reload the editor from the server's copy. */
  onRestored?: () => void;
  /** Before the draft is replaced: stop autosaving; resolves with "resume". */
  beforeRestore?: () => Promise<() => void>;
}) {
  const t = useT();
  const { locale: uiLocale } = useI18n();
  const editor = useSiteEditorV2({ enabled: open });
  const versions = useSiteVersions({ enabled: open });
  const [pick, setPick] = useState<Chosen | null>(null);
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState(false);
  const restore = useRestoreSiteVersion();
  const save = useSaveSiteV2();

  const list = versions.data?.versions ?? [];
  // By default the newest version that is not live (the one most often brought back).
  const fallback = list.find((v) => !v.live) ?? list[0] ?? null;
  const chosen: Chosen | null =
    pick ?? (fallback ? { type: "version", id: fallback.id } : { type: "draft" });
  const chosenVersion =
    chosen?.type === "version" ? (list.find((v) => v.id === chosen.id) ?? null) : null;
  const one = useSiteVersion(open && chosenVersion ? chosenVersion.id : null);

  const view = editor.data;
  const draftChanges = view ? changeCount(siteChanges(view.published, view.draft)) : 0;
  // "by you and Dalia Ghanem": who saved the draft since it last went live (names read per request).
  const editors = editorNames(view?.editedBy ?? [], t("console.website.history.you"), uiLocale);

  const doRestore = async () => {
    if (!view || !chosenVersion) return;
    const before = view.draft;
    const resume = await beforeRestore?.();
    try {
      const r = await restore.mutateAsync({ id: chosenVersion.id, version: view.version });
      const n = r.restored.number;
      notify.success(t("console.website.history.restored", { n }), {
        timeout: UNDO_MS,
        action: {
          label: t("console.website.undo"),
          onPress: () =>
            void save
              .mutateAsync({ version: r.version, draft: before })
              .then(() => onRestored?.())
              .catch((e: unknown) => notify.apiError(e)),
        },
      });
      const gone = r.restored.leftOutRecords + r.restored.hiddenPictures;
      if (gone)
        notify.warning(t("console.website.history.cantComeBack", { count: gone, n }), {
          description: [
            r.restored.leftOutRecords
              ? t("console.website.history.leftOutRecords", { count: r.restored.leftOutRecords })
              : null,
            r.restored.hiddenPictures
              ? t("console.website.history.hiddenPictures", { count: r.restored.hiddenPictures })
              : null,
          ]
            .filter(Boolean)
            .join(" "),
          timeout: 0,
        });
      onRestored?.();
      onClose();
    } catch (e) {
      resume?.();
      if (isApiError(e, "aborted")) notify.warning(t("console.website.publish.error.aborted"));
      else notify.apiError(e);
      throw e;
    }
  };

  const onRestorePress = () => {
    if (draftChanges > 0) setAsking(true);
    else void doRestore().catch(() => undefined);
  };

  // Docked in the aside (a tab beside Details and the Assistant), never a drawer over the canvas.
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="website-history">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {versions.isPending || editor.isPending ? (
          <div className="grid gap-3" aria-busy>
            <Skeleton className="h-10 w-full rounded-surface" />
            <Skeleton className="h-10 w-full rounded-surface" />
            <Skeleton className="h-40 w-full rounded-surface" />
          </div>
        ) : versions.isError ? (
          <ErrorState error={versions.error} onRetry={() => void versions.refetch()} />
        ) : editor.isError || !view ? (
          <ErrorState error={editor.error} onRetry={() => void editor.refetch()} />
        ) : list.length === 0 && !view.canRevert ? (
          <EmptyState
            pictogram="report"
            title={t("console.website.history.emptyTitle")}
            why={t("console.website.history.emptyWhy")}
          />
        ) : (
          <div className="grid gap-6">
            <VersionList
              canRevert={view.canRevert}
              chosen={chosen}
              draftChanges={draftChanges}
              draftSavedAt={view.updatedAt}
              kept={versions.data?.kept ?? 50}
              list={list}
              onPick={setPick}
            />
            <div className="grid min-w-0 content-start gap-4">
              {chosen?.type === "classic" ? (
                <Notice kind="info">{t("console.website.history.classicWhy")}</Notice>
              ) : chosen?.type === "draft" ? (
                <Compare
                  all={all}
                  doc={view.draft}
                  heading={t("console.website.history.draftAgainstLive")}
                  live={view.published}
                  liveNumber={list.find((v) => v.live)?.number ?? null}
                  meta={null}
                  versionLabel={t("console.website.history.yourDraft")}
                  onAll={setAll}
                />
              ) : chosenVersion ? (
                <>
                  <Notice kind="info">
                    {draftChanges > 0
                      ? t("console.website.history.restoreNoticeDraft", {
                          n: chosenVersion.number,
                          count: draftChanges,
                        })
                      : t("console.website.history.restoreNotice", { n: chosenVersion.number })}
                  </Notice>
                  {one.isPending ? (
                    <Skeleton className="h-48 w-full rounded-surface" />
                  ) : one.isError ? (
                    <ErrorState error={one.error} onRetry={() => void one.refetch()} />
                  ) : one.data ? (
                    <Compare
                      all={all}
                      doc={one.data.document}
                      heading={t("console.website.history.againstLive", {
                        n: chosenVersion.number,
                      })}
                      live={view.published}
                      liveNumber={list.find((v) => v.live)?.number ?? null}
                      meta={chosenVersion}
                      versionLabel={t("console.website.history.inVersion", {
                        n: chosenVersion.number,
                        date: formatDateTime(chosenVersion.publishedAt),
                      })}
                      onAll={setAll}
                    />
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        )}
      </div>
      <footer className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-separator px-4 py-3">
        <span className="type-caption min-w-0 flex-1 text-muted">
          {t("console.website.publish.audited")}
        </span>
        {chosenVersion ? (
          <Button
            isDisabled={!view}
            isPending={restore.isPending}
            size="sm"
            variant="primary"
            onPress={onRestorePress}
          >
            <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("console.website.history.restore", { n: chosenVersion.number })}
          </Button>
        ) : null}
      </footer>
      <PublishConfirm
        isOpen={asking}
        spec={
          asking && chosenVersion
            ? {
                title: t("console.website.history.replaceTitle"),
                body: editors
                  ? t("console.website.history.replaceBodyBy", {
                      count: draftChanges,
                      n: chosenVersion.number,
                      names: editors,
                    })
                  : t("console.website.history.replaceBody", {
                      count: draftChanges,
                      n: chosenVersion.number,
                    }),
                note: t("console.website.history.replaceNote"),
                cancelLabel: t("console.website.history.keepDraft"),
                confirmLabel: t("console.website.history.restoreShort"),
                tone: "accent",
              }
            : null
        }
        onConfirm={doRestore}
        onOpenChange={setAsking}
      />
    </div>
  );
}

/** The start column: your draft, the kept versions, the classic site; one is chosen. */
function VersionList({
  list,
  chosen,
  onPick,
  draftChanges,
  draftSavedAt,
  canRevert,
  kept,
}: {
  list: readonly SiteVersionSummary[];
  chosen: Chosen | null;
  onPick: (p: Chosen) => void;
  draftChanges: number;
  draftSavedAt: string | null;
  canRevert: boolean;
  kept: number;
}) {
  const t = useT();
  const isOn = (p: Chosen) =>
    !!chosen &&
    chosen.type === p.type &&
    (p.type !== "version" || (chosen.type === "version" && chosen.id === p.id));
  const item = (
    p: Chosen,
    key: string,
    icon: ReactNode,
    title: string,
    line: string,
    chip?: ReactNode,
  ) => (
    <li key={key}>
      <Button
        aria-current={isOn(p) ? "true" : undefined}
        className="h-auto w-full justify-start gap-3 px-2.5 py-2 text-start data-[on=true]:bg-accent-soft"
        data-on={isOn(p)}
        variant="ghost"
        onPress={() => onPick(p)}
      >
        <span aria-hidden className="shrink-0 text-muted">
          {icon}
        </span>
        <span className="grid min-w-0 flex-1 gap-1">
          <b className="type-small truncate">{title}</b>
          <span className="type-caption truncate font-normal! text-muted">{line}</span>
        </span>
        {chip}
        {isOn(p) ? <CircleCheck aria-hidden className="size-4 shrink-0 text-mark" /> : null}
      </Button>
    </li>
  );
  return (
    <nav aria-label={t("console.website.history.versions")} className="grid content-start gap-2">
      <span className="type-caption font-semibold! uppercase tracking-wide text-muted">
        {t("console.website.history.versions")}
      </span>
      <ul className="grid gap-1 rounded-surface border border-separator bg-surface p-1.5">
        {item(
          { type: "draft" },
          "draft",
          <Pencil className="size-4" />,
          t("console.website.history.yourDraft"),
          draftSavedAt
            ? t("console.website.history.draftLine", {
                count: draftChanges,
                time: formatDateTime(draftSavedAt),
              })
            : t("console.website.history.draftNotSaved"),
          <StatusChip icon={Pencil} label={t("console.website.history.draft")} tone="warning" />,
        )}
        {list.map((v) =>
          item(
            { type: "version", id: v.id },
            v.id,
            <Clock className="size-4" />,
            t("console.website.history.version", { n: v.number }),
            v.publishedBy
              ? t("console.website.history.versionLine", {
                  date: formatDateTime(v.publishedAt),
                  name: v.publishedBy,
                })
              : formatDateTime(v.publishedAt),
            v.live ? (
              <StatusChip
                icon={CircleCheck}
                label={t("console.website.settings.live")}
                tone="success"
              />
            ) : undefined,
          ),
        )}
        {canRevert
          ? item(
              { type: "classic" },
              "classic",
              <ClockArrowRotateLeft className="size-4" />,
              t("console.website.history.classic"),
              t("console.website.history.classicLine"),
              <Chip size="sm" variant="soft">
                <Chip.Label>{t("console.website.history.classicTag")}</Chip.Label>
              </Chip>,
            )
          : null}
      </ul>
      <p className="type-caption text-muted">
        {t("console.website.history.kept", { count: kept })}
      </p>
      {/* Scheduled publishing's activity (canvas EditorSchedule "It ran"); nothing when none. */}
      <ScheduleActivity />
    </nav>
  );
}

/** A document against what is live: grouped rows of what differs (or everything). */
function Compare({
  doc,
  live,
  liveNumber,
  heading,
  meta,
  versionLabel,
  all,
  onAll,
}: {
  doc: SiteDocumentV2;
  live: SiteDocumentV2 | null;
  liveNumber: number | null;
  heading: string;
  meta: SiteVersionSummary | null;
  versionLabel: string;
  all: boolean;
  onAll: (v: boolean) => void;
}) {
  const t = useT();
  const { locale } = useI18n();
  const lang: SiteLocale =
    (["en", "ar", "ru"] as const).find((l) => l === locale) ?? doc.defaultLocale;
  const rows = compareVersions(doc, live, lang, all);
  const differences = compareVersions(doc, live, lang, false).length;
  const groups = [...new Set(rows.map((r) => r.group))];
  // The board's table: a row naming each group (a page, Pages, Site settings), then its rows.
  const lines: Line[] = groups.flatMap((g) => [
    { type: "group" as const, group: g },
    ...rows.filter((r) => r.group === g).map((row) => ({ type: "row" as const, row })),
  ]);
  const pageTitle = (id: string) => {
    const p = live?.pages.find((x) => x.id === id) ?? doc.pages.find((x) => x.id === id);
    return p ? p.title[lang] || p.title[doc.defaultLocale] || p.path : id;
  };
  const groupName = (g: string) =>
    g === "pages"
      ? t("console.website.history.groupPages")
      : g === "settings"
        ? t("console.website.history.groupSettings")
        : pageTitle(g);
  const whatOf = (r: CompareRow) =>
    r.what === "section"
      ? t.dynamic(`console.website.kind.${r.kind}`, r.kind ?? "")
      : r.what === "page"
        ? pageTitle(r.id)
        : r.id === "seoTitle"
          ? t("console.settings.website.seoTitle")
          : t.dynamic(`console.website.setting.${r.id}`, r.id);
  const say = (r: CompareRow, v: CompareValue, side: "version" | "live") => {
    switch (v.type) {
      case "absent":
        if (side === "live" && r.version.type !== "absent")
          return t("console.website.history.removed");
        return r.what === "section"
          ? t("console.website.history.notOnPage")
          : r.what === "page"
            ? t("console.website.history.notOnSite")
            : t("console.website.history.notSet");
      case "hidden":
        return t("console.website.history.hidden");
      case "text":
        return v.text;
      case "items":
        return t("console.website.history.shown", { count: v.count });
      case "list":
        return v.values.map((l) => NATIVE_LANGUAGE[l as SiteLocale] ?? l).join(", ");
      case "on":
        return t("console.website.history.on");
      case "off":
        return t("console.website.history.off");
      case "same":
        return r.changed
          ? side === "version"
            ? t("console.website.history.asInVersion")
            : t("console.website.history.changedSince")
          : t("console.website.history.same");
    }
  };
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-start gap-3">
        <span className="grid min-w-0 flex-1 gap-1">
          <h3 className="type-body font-semibold!">{heading}</h3>
          <span className="type-caption text-muted">
            {meta
              ? t("console.website.history.meta", {
                  date: formatDateTime(meta.publishedAt),
                  name: meta.publishedBy ?? t("console.website.history.someone"),
                  count: differences,
                })
              : t("console.website.history.differences", { count: differences })}
          </span>
        </span>
        <EditorSegment<"diff" | "all">
          ariaLabel={t("console.website.history.show")}
          options={[
            { id: "diff", label: t("console.website.history.showDiff") },
            { id: "all", label: t("console.website.history.showAll") },
          ]}
          value={all ? "all" : "diff"}
          onChange={(v) => onAll(v === "all")}
        />
      </div>
      {rows.length === 0 ? (
        <p className="type-small rounded-surface border border-separator bg-surface p-4 text-muted">
          {t("console.website.history.noDifferences")}
        </p>
      ) : (
        <SummaryTable<Line>
          caption={heading}
          columns={compareColumns({
            t,
            versionLabel,
            liveLabel: liveNumber
              ? t("console.website.history.liveNow", { n: liveNumber })
              : t("console.website.history.liveNowPlain"),
            groupName,
            whatOf,
            say,
          })}
          getRowId={(l) =>
            l.type === "group" ? `g-${l.group}` : `${l.row.group}-${l.row.what}-${l.row.id}`
          }
          minWidth={480}
          rows={lines}
        />
      )}
    </div>
  );
}

type CompareColumnContext = {
  t: ReturnType<typeof useT>;
  versionLabel: string;
  liveLabel: string;
  groupName: (group: string) => string;
  whatOf: (row: CompareRow) => string;
  say: (row: CompareRow, value: CompareValue, side: "version" | "live") => string;
};

/**
 * The comparison table's columns. They are built here, outside the component, so a cell is a plain
 * function the table calls and not a component defined in a render; what a cell needs comes in as a prop.
 */
function compareColumns({
  t,
  versionLabel,
  liveLabel,
  groupName,
  whatOf,
  say,
}: CompareColumnContext): SummaryColumn<Line>[] {
  return [
    {
      id: "what",
      header: t("console.website.history.what"),
      cell: (l) =>
        l.type === "group" ? (
          <span className="type-caption font-semibold! text-muted">{groupName(l.group)}</span>
        ) : (
          <span className="font-medium">{whatOf(l.row)}</span>
        ),
    },
    {
      id: "version",
      header: versionLabel,
      cell: (l) =>
        l.type === "group" ? null : (
          <span className="text-muted">{say(l.row, l.row.version, "version")}</span>
        ),
    },
    {
      id: "live",
      header: liveLabel,
      cell: (l) => (l.type === "group" ? null : say(l.row, l.row.live, "live")),
    },
  ];
}

/** The draft's editors since the last publish as one phrase ("you and Dalia Ghanem"); null: none known. */
function editorNames(
  by: readonly { name: string | null; you: boolean }[],
  you: string,
  locale: string,
): string | null {
  const names = by.map((e) => (e.you ? you : e.name)).filter((n): n is string => !!n);
  if (names.length === 0) return null;
  return new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(names);
}
