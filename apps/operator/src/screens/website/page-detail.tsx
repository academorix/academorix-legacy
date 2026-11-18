import type { Translate } from "@academorix/i18n";
import type {
  WebsiteChangeSummary,
  WebsiteCheck,
  WebsiteCheckProblem,
  WebsiteContentLocale,
  WebsitePageDetail,
  WebsitePageVersion,
  WebsiteSectionRow,
} from "@academorix/api";
import {
  usePublishWebsitePage,
  useRestoreWebsitePageVersion,
  useScheduleWebsitePage,
  useUnscheduleWebsitePage,
  useWebsitePage,
} from "@academorix/api/react";
import {
  ArrowRotateRight,
  ArrowUpRightFromSquare,
  Calendar,
  CircleCheck,
  CircleExclamation,
  ChevronLeft,
  ClockArrowRotateLeft,
  Eye,
  Lock,
  Pencil,
  TriangleExclamation,
} from "@gravity-ui/icons";
import {
  Button,
  Description,
  Input,
  Label,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@heroui/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";

import { Picker } from "@/components/picker";
import { ToneChip } from "@/components/tone-chip";
import { useI18n } from "@/lib/i18n";
import { fromDubaiInput, LANGUAGE_STATE, toDubaiInput } from "@/lib/website/format";
import { commonStrings, useWebsiteT } from "@/lib/website/i18n";
import {
  blockingFailures,
  canPublishNow,
  canRestore,
  draftAhead,
  failedChecks,
  fieldsText,
  historyKind,
  isSafeOrigin,
  isScheduled,
  PREVIEW_WIDTH,
  previewUrl,
  sectionsTouched,
  staysAsIs,
  summaryLines,
  type FailedCheck,
  type HistoryKind,
  type PreviewDevice,
  type PreviewTheme,
} from "@/lib/website/page-detail";
import { pageDetailStrings } from "@/lib/website/page-detail-strings";
import { parsePageParam } from "@/lib/website/pages";
import {
  isBetaLanguage,
  LANGUAGE_ORDER,
  MORE_LANGUAGES,
  PRIMARY_LANGUAGES,
  tallyLanguages,
} from "@/lib/website/site-languages";
import { dubaiDateTime } from "@/lib/website/values";
import {
  Loading,
  PageHeader,
  RefreshAction,
  StatusNote,
  SummaryTable,
  type SummaryColumn,
} from "@/ui";

import {
  ContentError,
  ExternalButton,
  LangPip,
  LangPips,
  NoAccess,
  PageStatusChip,
  safeHref,
  useContentWords,
} from "./content-parts";
import {
  ActionDialog,
  FrameEmpty,
  isNoPermission,
  NewTabNote,
  ReadOnlyNote,
  toastDone,
  useNewTabLabel,
} from "./ui";

/*
 * Website > Page detail (board OpsWebsitePageDetail): one page of academorix.com. Its sections in
 * order with the state of each language, a preview of the live page (desktop or phone, light or
 * dark, any language), what a publish would change with the checks that can block it, and the
 * history with a restore. Words and pictures are written in the content engine (the editor opens
 * in a new tab). Publish, schedule, unschedule and restore ask for a fresh second factor (the
 * global dialog), and the server refuses a publish whose checks fail. Reads are open to every
 * operator; the controls need the roster capability `website` (the server's `canEdit` says so).
 * Route `/website/pages/<docType>/<slug>`; `location.state` `{ publish: true }` or
 * `{ schedule: true }` opens that dialog at once (the list's row actions), `#history` scrolls.
 */

type W = Translate<keyof (typeof pageDetailStrings)["en"]>;

export function WebsitePageDetailScreen() {
  const w = useWebsiteT(pageDetailStrings);
  const params = useParams();
  const target = useMemo(() => parsePageParam(params["*"]), [params]);
  const query = useWebsitePage(target);

  return (
    <div className="space-y-4">
      {!target ? (
        <NoAccess title={w("noAccessTitle")} />
      ) : query.isPending ? (
        <>
          <PageHeader title={w("what")} />
          <Loading rows={8} />
        </>
      ) : query.isError && !query.data ? (
        isNoPermission(query.error) ? (
          <NoAccess title={w("noAccessTitle")} />
        ) : (
          <ContentError error={query.error} what={w("what")} onRetry={() => void query.refetch()} />
        )
      ) : query.data ? (
        <PageBody
          data={query.data}
          isFetching={query.isFetching}
          onRefresh={() => void query.refetch()}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The page                                                                                   */
/* ------------------------------------------------------------------------------------------ */

type DialogKind = "publish" | "schedule" | "unschedule";

function PageBody({
  data,
  isFetching,
  onRefresh,
}: {
  data: WebsitePageDetail;
  isFetching: boolean;
  onRefresh: () => void;
}) {
  const w = useWebsiteT(pageDetailStrings);
  const c = useWebsiteT(commonStrings);
  const { p, langName, kindName, list, listShort, when } = useContentWords();
  const { formatLocale } = useI18n();
  const location = useLocation();
  const { page, canEdit } = data;
  const [dialog, setDialog] = useState<DialogKind | null>(() => {
    const s = (location.state ?? {}) as { publish?: boolean; schedule?: boolean };
    if (s.schedule && canEdit) return "schedule";
    if (s.publish && canEdit && data.publish.canPublish) return "publish";
    return null;
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<WebsitePageVersion | null>(null);
  const [language, setLanguage] = useState<WebsiteContentLocale>("en");
  const historyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (location.hash === "#history") {
      historyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [location.hash]);

  const ahead = draftAhead(data.sections);
  const scheduled = isScheduled(page);
  const done = (text: string) => {
    setDialog(null);
    setRestoring(null);
    setNotice(text);
    toastDone(text);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={isFetching} onRefresh={onRefresh} />
            <ExternalButton href={page.editUrl}>{p("openInEditor")}</ExternalButton>
          </>
        }
        badge={<PageStatusChip row={page} size="md" />}
        description={
          page.lastEditedBy?.name
            ? w("metaLine", {
                address: page.address,
                kind: kindName(page.kind),
                name: page.lastEditedBy.name,
                when: when(page.lastEditedAt),
              })
            : w("metaNoEditor", { address: page.address, kind: kindName(page.kind) })
        }
        title={page.title}
      />
      <Link
        className="inline-flex items-center gap-1 text-sm font-medium text-link"
        to="/website/pages"
      >
        <ChevronLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />
        {w("back")}
      </Link>

      {!canEdit ? <ReadOnlyNote /> : null}
      {data.source === "fake" ? (
        <p className="text-sm text-muted" role="status">
          {p("sampleData")}
        </p>
      ) : null}
      {notice ? (
        <StatusNote
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={notice}
        />
      ) : null}

      <section aria-label={w("languages")} className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold">{w("languages")}</h2>
          {PRIMARY_LANGUAGES.map((l) => {
            const look = LANGUAGE_STATE[page.languages[l]];
            return (
              <ToneChip
                key={l}
                icon={look.icon}
                label={`${langName(l)} · ${c(look.label)}`}
                tone={look.tone}
              />
            );
          })}
        </div>
        <div
          aria-label={p("betaLanguages")}
          className="flex flex-wrap items-center gap-1.5"
          role="group"
        >
          <span className="text-xs font-medium text-muted">{p("betaLanguages")}</span>
          {MORE_LANGUAGES.map((l) => (
            <LangPip key={l} locale={l} state={page.languages[l]} />
          ))}
          <span className="text-xs text-muted">
            {w("moreSummary", { ...tallyLanguages(page.languages, MORE_LANGUAGES) })}
          </span>
        </div>
        {ahead.map((a) => (
          <p key={a.locale} className="text-sm text-muted">
            {w("languagesAhead", { language: langName(a.locale), count: a.sections })}
          </p>
        ))}
        {data.visitorsSeeEnglish.length > 0 ? (
          <StatusNote
            body={
              <ExternalButton href={page.editUrl}>
                {data.visitorsSeeEnglish.length === 1
                  ? w("writeInEditor", { languages: list(data.visitorsSeeEnglish) })
                  : w("writeMissing")}
              </ExternalButton>
            }
            icon={<TriangleExclamation aria-hidden className="size-4" />}
            status="warning"
            title={w("missingNote", { languages: listShort(data.visitorsSeeEnglish) })}
          />
        ) : null}
      </section>

      {scheduled ? (
        <StatusNote
          body={
            <span className="flex flex-wrap items-center gap-3">
              {data.publish.locales.length > 0 ? (
                <span>{w("scheduledReady", { languages: list(data.publish.locales) })}</span>
              ) : null}
              {canEdit ? (
                <span className="ms-auto flex gap-2">
                  <Button size="sm" variant="secondary" onPress={() => setDialog("schedule")}>
                    {w("changeTime")}
                  </Button>
                  <Button size="sm" variant="secondary" onPress={() => setDialog("unschedule")}>
                    {w("unschedule")}
                  </Button>
                </span>
              ) : null}
            </span>
          }
          icon={<Calendar aria-hidden className="size-4" />}
          status="success"
          title={w("scheduledBanner", {
            when: page.scheduledFor ? dubaiDateTime(page.scheduledFor, formatLocale) : "—",
          })}
        />
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <SectionsCard data={data} />
          <div ref={historyRef} className="scroll-mt-24">
            <HistoryCard canEdit={canEdit} history={data.history} onRestore={setRestoring} />
          </div>
        </div>
        <div className="space-y-4">
          <PreviewCard data={data} language={language} onLanguage={setLanguage} />
          <PublishCard
            data={data}
            scheduled={scheduled}
            onPublish={() => setDialog("publish")}
            onSchedule={() => setDialog("schedule")}
          />
        </div>
      </div>

      {dialog === "publish" ? (
        <PublishDialog data={data} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog === "schedule" ? (
        <ScheduleDialog data={data} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog === "unschedule" ? (
        <UnscheduleDialog data={data} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {restoring ? (
        <RestoreDialog
          data={data}
          version={restoring}
          onClose={() => setRestoring(null)}
          onDone={done}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Sections                                                                                   */
/* ------------------------------------------------------------------------------------------ */

function SectionChange({ section }: { section: WebsiteSectionRow }) {
  const w = useWebsiteT(pageDetailStrings);
  switch (section.change) {
    case "none":
      return <span className="text-sm text-muted">{w("secNoChange")}</span>;
    case "changed":
      return (
        <ToneChip
          className="whitespace-nowrap"
          icon={Pencil}
          label={w("secChanged")}
          tone="accent"
        />
      );
    case "added":
      return (
        <ToneChip
          className="whitespace-nowrap"
          icon={CircleCheck}
          label={w("secAdded")}
          tone="success"
        />
      );
    case "removed":
      return (
        <ToneChip
          className="whitespace-nowrap"
          icon={CircleExclamation}
          label={w("secRemoved")}
          tone="warning"
        />
      );
  }
}

function SectionsCard({ data }: { data: WebsitePageDetail }) {
  const w = useWebsiteT(pageDetailStrings);
  const { p } = useContentWords();
  const newTabLabel = useNewTabLabel();
  const { page } = data;
  const columns: SummaryColumn<WebsiteSectionRow>[] = [
    {
      id: "no",
      header: w("colNo"),
      cell: (s) => <span className="tabular-nums text-muted">{s.index}</span>,
    },
    {
      id: "section",
      header: w("colSection"),
      cell: (s) => (
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium" dir="auto">
              {s.label}
            </span>
            <span className="rounded-control bg-surface-secondary px-1.5 py-0.5 text-xs text-muted">
              {s.type}
            </span>
          </div>
          {s.source ? (
            <p className="text-xs text-muted">
              {s.source === "price_book" ? w("secPriceBook") : w("secPromotions")}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      id: "languages",
      header: w("colLanguages"),
      cell: (s) => <LangPips languages={s.languages} />,
    },
    { id: "draft", header: w("colDraft"), cell: (s) => <SectionChange section={s} /> },
    {
      id: "open",
      header: <span className="sr-only">{w("colOpen")}</span>,
      cell: (s) => {
        const href = safeHref(page.editUrl);
        return href ? (
          <a
            aria-label={newTabLabel(w("openSection", { section: s.label }))}
            className="inline-flex size-8 items-center justify-center rounded-control text-muted hover:bg-surface-secondary hover:text-foreground"
            href={href}
            rel="noopener noreferrer"
            target="_blank"
          >
            <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
          </a>
        ) : null;
      },
    },
  ];
  return (
    <section
      aria-label={w("sectionsTitle")}
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-lg font-bold uppercase">{w("sectionsTitle")}</h2>
        <ExternalButton href={page.editUrl}>{w("reorder")}</ExternalButton>
      </div>
      {data.sections.length === 0 ? (
        <FrameEmpty
          action={
            <ExternalButton href={page.editUrl} variant="primary">
              {p("openInEditor")}
            </ExternalButton>
          }
          body={w("sectionsEmptyBody")}
          title={w("sectionsEmptyTitle")}
        />
      ) : (
        <SummaryTable
          caption={w("tableLabel", { page: page.title })}
          columns={columns}
          getRowId={(s) => s.key}
          minWidth={560}
          rows={data.sections}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* History                                                                                    */
/* ------------------------------------------------------------------------------------------ */

const HISTORY_SHOWN = 5;

function HistoryCard({
  history,
  canEdit,
  onRestore,
}: {
  history: WebsitePageVersion[];
  canEdit: boolean;
  onRestore: (v: WebsitePageVersion) => void;
}) {
  const w = useWebsiteT(pageDetailStrings);
  const { langName, when } = useContentWords();
  const [all, setAll] = useState(false);
  const shown = all ? history : history.slice(0, HISTORY_SHOWN);
  const kindWord: Record<HistoryKind, string> = {
    published: w("hPublished"),
    draft: w("hDraft"),
    restored: w("hRestored"),
    discarded: w("hDiscarded"),
    other: w("hOther"),
  };
  const kindTone: Record<HistoryKind, "success" | "accent" | "default"> = {
    published: "success",
    draft: "accent",
    restored: "accent",
    discarded: "default",
    other: "default",
  };
  return (
    <section
      aria-label={w("historyTitle")}
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
      id="history"
    >
      <h2 className="font-heading text-lg font-bold uppercase">{w("historyTitle")}</h2>
      {history.length === 0 ? (
        <p className="text-sm text-muted">{w("historyEmpty")}</p>
      ) : (
        <ol className="divide-y divide-separator">
          {shown.map((v) => {
            const kind = historyKind(v);
            const who = v.by?.name ?? w("hUnknown");
            const fields = fieldsText(v);
            return (
              <li
                key={`${v.revision}:${v.locale}`}
                className="flex flex-wrap items-center gap-3 py-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {v.version !== null ? w("versionN", { n: v.version }) : kindWord[kind]}
                    </span>
                    <ToneChip
                      icon={kind === "published" ? CircleCheck : Pencil}
                      label={`${kindWord[kind]} · ${langName(v.locale)}`}
                      tone={kindTone[kind]}
                    />
                  </div>
                  <p className="text-xs text-muted" dir="auto">
                    {fields
                      ? w("hLineFields", { who, when: when(v.at), fields })
                      : w("hLine", { who, when: when(v.at) })}
                  </p>
                </div>
                {canRestore(v, canEdit) ? (
                  <Button
                    aria-label={w("restoreAria", {
                      n: v.version ?? 0,
                      language: langName(v.locale),
                    })}
                    size="sm"
                    variant="secondary"
                    onPress={() => onRestore(v)}
                  >
                    <ClockArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                    {w("restore")}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
      {history.length > HISTORY_SHOWN ? (
        <Button size="sm" variant="tertiary" onPress={() => setAll((a) => !a)}>
          {all ? w("historyLess") : w("historyAll", { count: history.length })}
        </Button>
      ) : null}
    </section>
  );
}

function RestoreDialog({
  data,
  version,
  onClose,
  onDone,
}: {
  data: WebsitePageDetail;
  version: WebsitePageVersion;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const w = useWebsiteT(pageDetailStrings);
  const { langName, when } = useContentWords();
  const restore = useRestoreWebsitePageVersion();
  const n = version.version ?? 0;
  const language = langName(version.locale);
  return (
    <ActionDialog
      body={w("restoreBody", {
        n,
        who: version.by?.name ?? w("hUnknown"),
        when: when(version.at),
        language,
      })}
      confirmLabel={w("restoreConfirm")}
      error={restore.error}
      isOpen
      isPending={restore.isPending}
      reason="required"
      stepUp
      title={w("restoreTitle", { n })}
      onClose={onClose}
      onConfirm={(reason) =>
        restore.mutate(
          {
            docType: data.page.docType,
            slug: data.page.slug,
            locale: version.locale,
            revision: version.revision,
            reason,
          },
          { onSuccess: () => onDone(w("restoredDone", { n, language })) },
        )
      }
    />
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Preview                                                                                    */
/* ------------------------------------------------------------------------------------------ */

function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <ToggleButtonGroup
      disallowEmptySelection
      aria-label={label}
      selectedKeys={[value]}
      selectionMode="single"
      size="sm"
      onSelectionChange={(keys) => {
        const [next] = [...keys] as T[];
        if (next !== undefined && next !== value) onChange(next);
      }}
    >
      {options.map((o, i) => (
        <ToggleButton key={o.id} id={o.id}>
          {i > 0 ? <ToggleButtonGroup.Separator /> : null}
          {o.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

/** The width of an element, followed as it resizes. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

const FRAME_HEIGHT = 420;
/** After this long without the frame reporting a load, the preview is called failed. */
const PREVIEW_TIMEOUT_MS = 20_000;

function PreviewCard({
  data,
  language,
  onLanguage,
}: {
  data: WebsitePageDetail;
  language: WebsiteContentLocale;
  onLanguage: (l: WebsiteContentLocale) => void;
}) {
  const w = useWebsiteT(pageDetailStrings);
  const c = useWebsiteT(commonStrings);
  const { p, langName } = useContentWords();
  const [device, setDevice] = useState<PreviewDevice>("desktop");
  const [theme, setTheme] = useState<PreviewTheme>("light");
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [boxRef, boxWidth] = useWidth<HTMLDivElement>();

  const safe = isSafeOrigin(data.previewOrigin);
  const path = data.previewPaths[language];
  const src = safe ? previewUrl(data.previewOrigin, path, { theme }) : null;
  const liveUrl = safe ? previewUrl(data.previewOrigin, path) : null;
  const frameWidth = PREVIEW_WIDTH[device];
  const scale = boxWidth > 0 ? Math.min(1, boxWidth / frameWidth) : 1;
  const deviceWord = device === "desktop" ? w("dDesktop") : w("dPhone");
  const themeWord = theme === "light" ? w("tLight") : w("tDark");

  // A new address (language, device, theme, retry) starts a new load (set while rendering; the
  // seen key starts empty, so the first render sets it as the effect did on mount) and its own clock.
  const loadKey = `${src ?? ""}|${attempt}`;
  const [seenLoad, setSeenLoad] = useState<string | null>(null);
  if (seenLoad !== loadKey) {
    setSeenLoad(loadKey);
    setState(src ? "loading" : "failed");
  }
  useEffect(() => {
    if (!src) return;
    const timer = setTimeout(
      () => setState((s) => (s === "loading" ? "failed" : s)),
      PREVIEW_TIMEOUT_MS,
    );
    return () => clearTimeout(timer);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- attempt is the retry's restart signal: a retry of the same address gets its own clock
  }, [src, attempt]);

  return (
    <section
      aria-label={w("previewTitle")}
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-heading text-lg font-bold uppercase">
          <Eye aria-hidden className="size-4" />
          {w("previewTitle")}
        </h2>
        {liveUrl ? (
          <a
            className="inline-flex items-center gap-1 text-sm font-medium text-link"
            href={liveUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            {w("openLive")}
            <ArrowUpRightFromSquare aria-hidden className="size-3.5 rtl:-scale-x-100" />
            <NewTabNote />
          </a>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Segments
          label={w("device")}
          options={[
            { id: "desktop", label: w("dDesktop") },
            { id: "phone", label: w("dPhone") },
          ]}
          value={device}
          onChange={setDevice}
        />
        <Segments
          label={w("theme")}
          options={[
            { id: "light", label: w("tLight") },
            { id: "dark", label: w("tDark") },
          ]}
          value={theme}
          onChange={setTheme}
        />
        <Picker
          className="w-56"
          label={w("previewLang")}
          options={LANGUAGE_ORDER.map((l) => ({
            id: l,
            textValue: l,
            label: isBetaLanguage(l) ? `${langName(l)} · ${p("betaMark")}` : langName(l),
          }))}
          value={language}
          onChange={(id) => {
            const next = LANGUAGE_ORDER.find((l) => l === id);
            if (next) onLanguage(next);
          }}
        />
      </div>
      <div
        ref={boxRef}
        className="relative overflow-hidden rounded-surface border border-separator bg-surface-secondary"
        style={{ height: FRAME_HEIGHT }}
      >
        {state === "failed" ? (
          <div className="flex h-full flex-col items-start justify-center gap-3 p-4" role="alert">
            <p className="flex items-start gap-2 text-sm">
              <CircleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
              <span>
                <span className="font-semibold">{w("previewFailedTitle")}</span>{" "}
                <span className="text-muted">{w("previewFailedBody")}</span>
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="primary" onPress={() => setAttempt((a) => a + 1)}>
                <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
                {c("retry")}
              </Button>
              {liveUrl ? (
                <a
                  className="button button--secondary button--sm"
                  href={liveUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {w("openLive")}
                  <NewTabNote />
                </a>
              ) : null}
            </div>
          </div>
        ) : src ? (
          <>
            {state === "loading" ? (
              <p
                className="absolute inset-0 z-10 flex items-center justify-center bg-surface-secondary text-sm text-muted"
                role="status"
              >
                {w("previewLoading")}
              </p>
            ) : null}
            {/* The page is drawn at a real device width and scaled to fit, centred and never
                cropped. The scale is geometry, not a reading direction. */}
            <div
              // rtl-physical: the frame is a device screen centred by translateX, drawn left to right
              className="absolute top-0 left-1/2 origin-top-left"
              style={{
                width: frameWidth,
                height: FRAME_HEIGHT / scale,
                transform: `translateX(-${(frameWidth * scale) / 2}px) scale(${scale})`,
              }}
            >
              <iframe
                key={`${src}:${attempt}`}
                className="size-full border-0 bg-background"
                referrerPolicy="no-referrer"
                // oxlint-disable-next-line react/iframe-missing-sandbox -- the frame is the landing's own https origin (previewOrigin, isSafeOrigin), never Ops': scripts with same-origin cannot reach this page
                sandbox="allow-scripts allow-same-origin allow-popups"
                src={src}
                title={w("previewFrame", {
                  page: data.page.title,
                  language: langName(language),
                  device: deviceWord,
                  theme: themeWord,
                })}
                onLoad={() => setState("ready")}
              />
            </div>
          </>
        ) : null}
      </div>
      <p className="text-xs text-muted">{w("previewNote")}</p>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Publish                                                                                    */
/* ------------------------------------------------------------------------------------------ */

function ChangeLines({
  changes,
  tight = false,
}: {
  changes: readonly WebsiteChangeSummary[];
  tight?: boolean;
}) {
  const w = useWebsiteT(pageDetailStrings);
  const { langName } = useContentWords();
  const lines = summaryLines(changes);
  return (
    <ul className={tight ? "space-y-2" : "space-y-3"}>
      {lines.map((l) => (
        <li key={l.id} className="flex items-start gap-2 text-sm">
          <Pencil aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
          <span className="min-w-0">
            <span className="block font-medium" dir="auto">
              {l.sectionLabel
                ? w("sectionLanguage", { section: l.sectionLabel, language: langName(l.locale) })
                : w("documentLanguage", { language: langName(l.locale) })}
            </span>
            <span className="block text-xs text-muted">
              {l.change === "changed"
                ? w("lineChanged", { words: l.words })
                : l.change === "added"
                  ? w("lineAdded", { words: l.words })
                  : l.change === "removed"
                    ? w("lineRemoved")
                    : w("lineDocument")}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function problemText(
  w: W,
  langName: (l: WebsiteContentLocale) => string,
  p: WebsiteCheckProblem,
): string {
  const section = p.sectionLabel ?? "";
  const language = p.locale ? langName(p.locale) : "";
  switch (p.code) {
    case "broken_link":
      return section
        ? w("pBroken", { section, subject: p.subject })
        : w("pBrokenPage", { subject: p.subject });
    case "missing_field":
      return section
        ? w("pMissing", { section, subject: p.subject, language })
        : w("pMissingPage", { subject: p.subject, language });
    case "section_mismatch":
      return w("pMismatch", { language, section: section || p.subject });
    case "typed_price":
      return section
        ? w("pTyped", { section, subject: p.subject })
        : w("pTypedPage", { subject: p.subject });
  }
}

function FailedCheckBlock({ check, editUrl }: { check: FailedCheck; editUrl: string }) {
  const w = useWebsiteT(pageDetailStrings);
  const { langName } = useContentWords();
  return (
    <div
      className={`space-y-2 rounded-surface p-3 text-sm ${
        check.blocking
          ? "bg-danger-soft text-danger-soft-foreground"
          : "bg-warning-soft text-warning-soft-foreground"
      }`}
      role={check.blocking ? "alert" : "status"}
    >
      <p className="flex items-center gap-2 font-semibold">
        {check.blocking ? (
          <CircleExclamation aria-hidden className="size-4 shrink-0" />
        ) : (
          <TriangleExclamation aria-hidden className="size-4 shrink-0" />
        )}
        {check.blocking
          ? w("failedCount", { count: 1 })
          : w("informCount", { count: check.problems.length })}
      </p>
      <ul className="space-y-1">
        {check.problems.map((pr, i) => (
          <li key={`${pr.code}:${pr.subject}:${pr.locale ?? ""}:${i}`} dir="auto">
            {problemText(w, langName, pr)}
          </li>
        ))}
      </ul>
      {check.blocking ? <ExternalButton href={editUrl}>{w("fixInEditor")}</ExternalButton> : null}
    </div>
  );
}

function PassedChecks({ checks }: { checks: readonly WebsiteCheck[] }) {
  const w = useWebsiteT(pageDetailStrings);
  const word: Record<WebsiteCheck["id"], readonly [string, string | null]> = {
    links: [w("chkLinksOk"), null],
    required: [w("chkRequiredOk"), null],
    languages: [w("chkLanguagesOk"), w("chkLanguagesOkBody")],
    prices: [w("chkPricesOk"), w("chkPricesOkBody")],
  };
  return (
    <div className="space-y-2">
      <p className="sr-only">{w("checksPassed")}</p>
      <ul className="space-y-2">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start gap-2 text-sm">
            <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success-text" />
            <span>
              <span className="block font-medium">{word[c.id][0]}</span>
              {word[c.id][1] ? (
                <span className="block text-xs text-muted">{word[c.id][1]}</span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PublishCard({
  data,
  scheduled,
  onPublish,
  onSchedule,
}: {
  data: WebsitePageDetail;
  scheduled: boolean;
  onPublish: () => void;
  onSchedule: () => void;
}) {
  const w = useWebsiteT(pageDetailStrings);
  const { p, list, listShort } = useContentWords();
  const { publish, canEdit, page } = data;
  const nothing = publish.locales.length === 0 && publish.changes.length === 0;
  const failed = failedChecks(publish);
  const blocked = blockingFailures(publish) > 0;
  const passed = publish.checks.filter((c) => c.ok);
  const stays = staysAsIs(publish);
  const sections = sectionsTouched(publish.changes);
  const may = canPublishNow(publish, canEdit);

  return (
    <section
      aria-label={w("publishTitle")}
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-heading text-lg font-bold uppercase">
          <CircleCheck aria-hidden className="size-4" />
          {nothing ? w("nothingTitle") : w("publishTitle")}
        </h2>
        {!nothing && sections > 0 ? (
          <ToneChip icon={Pencil} label={p("sectionCount", { count: sections })} tone="accent" />
        ) : null}
      </div>

      {nothing ? (
        <p className="text-sm text-muted">{w("nothingBody")}</p>
      ) : (
        <>
          <ChangeLines changes={publish.changes} />
          {stays.length > 0 && publish.locales.length > 0 ? (
            <p className="text-xs text-muted">
              {w("lineStays", { languages: listShort(stays, 4) })}
            </p>
          ) : null}
          {failed.map((f) => (
            <FailedCheckBlock key={f.id} check={f} editUrl={page.editUrl} />
          ))}
          {passed.length > 0 ? <PassedChecks checks={passed} /> : null}
        </>
      )}

      {!canEdit ? (
        <p className="flex items-center gap-2 text-xs text-muted">
          <Lock aria-hidden className="size-3.5" />
          {w("needsCapability")}
        </p>
      ) : null}

      {!nothing ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button isDisabled={!may} size="sm" variant="primary" onPress={onPublish}>
            {publish.locales.length > 0
              ? w("publishButton", { languages: list(publish.locales) })
              : w("publishPlain")}
          </Button>
          {canEdit && !scheduled && !blocked ? (
            <Button size="sm" variant="secondary" onPress={onSchedule}>
              <Calendar aria-hidden className="size-4" />
              {w("schedule")}
            </Button>
          ) : null}
          {blocked ? (
            <span className="text-xs text-danger" role="status">
              {w("cannotPublish")}
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function PublishDialog({
  data,
  onClose,
  onDone,
}: {
  data: WebsitePageDetail;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const w = useWebsiteT(pageDetailStrings);
  const { list, listShort } = useContentWords();
  const publish = usePublishWebsitePage();
  const { publish: preview, page } = data;
  const languages = list(preview.locales);
  const stays = staysAsIs(preview);
  return (
    <ActionDialog
      body={
        <div className="space-y-3">
          <ChangeLines changes={preview.changes} tight />
          {stays.length > 0 ? (
            <p className="text-xs text-muted">
              {w("lineStays", { languages: listShort(stays, 4) })}
            </p>
          ) : null}
          <p className="text-xs text-muted">{w("publishDialogNote")}</p>
        </div>
      }
      confirmLabel={w("publishConfirm", { languages })}
      error={publish.error}
      isOpen
      isPending={publish.isPending}
      reason="optional"
      stepUp
      title={w("publishDialogTitle", { languages, page: page.title })}
      onClose={onClose}
      onConfirm={(reason) =>
        publish.mutate(
          {
            docType: page.docType,
            slug: page.slug,
            locales: preview.locales,
            ...(reason ? { reason } : {}),
          },
          { onSuccess: () => onDone(w("publishedDone", { languages, page: page.title })) },
        )
      }
    />
  );
}

function ScheduleDialog({
  data,
  onClose,
  onDone,
}: {
  data: WebsitePageDetail;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const w = useWebsiteT(pageDetailStrings);
  const { formatLocale } = useI18n();
  const schedule = useScheduleWebsitePage();
  const { page, publish } = data;
  const [value, setValue] = useState(() =>
    toDubaiInput(page.scheduledFor ?? new Date(Date.now() + 3_600_000).toISOString()),
  );
  const [tried, setTried] = useState(false);
  // "Later than now" is judged against the moment the dialog opened (a clock read while rendering
  // is impure); the server checks the time again when it schedules.
  const [openedAt] = useState(() => Date.now());
  const iso = fromDubaiInput(value);
  const inFuture = iso !== null && new Date(iso).getTime() > openedAt;
  return (
    <ActionDialog
      body={w("scheduleBody")}
      confirmLabel={w("scheduleConfirm")}
      error={schedule.error}
      isOpen
      isPending={schedule.isPending}
      reason="optional"
      stepUp
      subject={page.title}
      title={w("scheduleTitle", { page: page.title })}
      onClose={onClose}
      onConfirm={(reason) => {
        setTried(true);
        if (!iso || !inFuture) return;
        schedule.mutate(
          {
            docType: page.docType,
            slug: page.slug,
            at: iso,
            ...(publish.locales.length > 0 ? { locales: publish.locales } : {}),
            ...(reason ? { reason } : {}),
          },
          {
            onSuccess: () =>
              onDone(
                w("scheduledDone", {
                  page: page.title,
                  when: dubaiDateTime(iso, formatLocale),
                }),
              ),
          },
        );
      }}
    >
      <TextField
        isInvalid={tried && !inFuture}
        isRequired
        name="at"
        value={value}
        onChange={setValue}
      >
        <Label>{w("scheduleAt")}</Label>
        <Input type="datetime-local" />
        <Description>{w("scheduleHint")}</Description>
        {tried && !inFuture ? (
          <p className="text-xs text-danger" role="alert">
            {w("scheduleInvalid")}
          </p>
        ) : null}
      </TextField>
    </ActionDialog>
  );
}

function UnscheduleDialog({
  data,
  onClose,
  onDone,
}: {
  data: WebsitePageDetail;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const w = useWebsiteT(pageDetailStrings);
  const unschedule = useUnscheduleWebsitePage();
  const { page } = data;
  return (
    <ActionDialog
      body={w("unscheduleBody")}
      confirmLabel={w("unscheduleConfirm")}
      error={unschedule.error}
      isOpen
      isPending={unschedule.isPending}
      reason="optional"
      stepUp
      title={w("unscheduleTitle", { page: page.title })}
      onClose={onClose}
      onConfirm={(reason) =>
        unschedule.mutate(
          { docType: page.docType, slug: page.slug, ...(reason ? { reason } : {}) },
          { onSuccess: () => onDone(w("unscheduledDone", { page: page.title })) },
        )
      }
    />
  );
}
