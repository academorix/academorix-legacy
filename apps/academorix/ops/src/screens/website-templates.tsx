import { ArrowUpFromLine, Plus, Xmark } from "@gravity-ui/icons";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Dropdown, Label, toast } from "@heroui/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import {
  AddPill,
  ListSearch,
  onSlashFocus,
  PageInfo,
  PillGroup,
  Seg,
} from "@/components/website/controls";
import {
  CopyDialog,
  PublishDrawer,
  RetireDialog,
  VersionsDrawer,
} from "@/components/website/template-dialogs";
import { TemplateEditDrawer } from "@/components/website/template-edit";
import {
  StatusChip,
  TemplateLanguages,
  TemplateCardView,
  useSuits,
  type CardActions,
} from "@/components/website/template-card";
import { LIST_CLASS } from "@/components/website/words-list";
import { LoadFailed, NoWebsiteAccess, TemplatesSkeleton } from "@/components/website/states";
import { useI18n } from "@/components/i18n/i18n";
import { listJoin } from "@/functions/list-join.function";
import { sportLabel, TEMPLATE_SPORTS } from "@/functions/sport-label.function";
import {
  countTemplates,
  filterTemplates,
  readyCounts,
  TEMPLATE_STATUSES,
  ImportFileError,
  type TemplateCard,
  type TemplateFilter,
} from "@/functions/templates-view.function";
import {
  useTemplatePlan,
  useTemplatesLoad,
  useTemplateVersions,
} from "@/functions/templates-data.function";
import { dirOfLocale, nativeName } from "@/functions/words-languages.function";
import { isWordLocale, WORD_LOCALES, type WordLocale } from "@/functions/words-text.function";
import { Empty, PageHeader } from "@/components/ui";

/*
 * Ops → Website → Templates (boards OpsStarterTemplates and its light twin): the starter
 * templates an academy picks from when it starts its website. Cards with a miniature, the sports
 * each suits, its sections, the languages that are ready, its version and how many academies were
 * made from it. A published version is frozen: a new version never changes a website that already
 * exists. Address: `?status=`, `?sport=`, `?language=`, `?view=list`.
 */

const STATUS_FILTERS: readonly TemplateFilter[] = ["all", ...TEMPLATE_STATUSES];

type I18n = ReturnType<typeof useI18n>;

/** The list view's columns. Built at module scope: the cell renderers are not components of the screen. */
function templateColumns({
  t,
  locale,
  format,
  suitsOf,
  actions: cardActions,
}: {
  t: I18n["t"];
  locale: I18n["locale"];
  format: I18n["format"];
  suitsOf: (sports: readonly string[]) => string[];
  actions: CardActions;
}): DataGridColumn<TemplateCard>[] {
  return [
    {
      id: "name",
      header: t("ops.templates.col.template"),
      isRowHeader: true,
      cell: (c) => (
        <span className="font-semibold" dir="auto">
          {c.name}
        </span>
      ),
    },
    {
      id: "status",
      header: t("ops.templates.col.status"),
      width: 120,
      cell: (c) => <StatusChip status={c.status} />,
    },
    {
      id: "suits",
      header: t("ops.templates.suits"),
      cell: (c) => listJoin(suitsOf(c.sports), locale),
    },
    {
      id: "sections",
      header: t("ops.templates.col.sections"),
      width: 110,
      align: "end",
      cell: (c) => <span className="tabular-nums">{format.number(c.sections.length)}</span>,
    },
    {
      id: "languages",
      header: t("ops.templates.languages"),
      cell: (c) => <TemplateLanguages card={c} />,
    },
    {
      id: "version",
      header: t("ops.templates.col.version"),
      width: 130,
      cell: (c) =>
        c.status === "draft"
          ? t("ops.templates.draftShort", { version: c.draft ?? "" })
          : t("ops.templates.versionNo", { version: c.version ?? 0 }),
    },
    {
      id: "usedBy",
      header: t("ops.templates.col.usedBy"),
      width: 110,
      align: "end",
      cell: (c) => <span className="tabular-nums">{format.number(c.usedBy)}</span>,
    },
    {
      id: "actions",
      header: <span className="sr-only">{t("ops.templates.col.actions")}</span>,
      width: 190,
      align: "end",
      cell: (c) => (
        <div className="flex justify-end gap-2">
          {c.status === "retired" ? (
            <Button size="sm" variant="secondary" onPress={() => cardActions.onBringBack(c)}>
              {t("ops.templates.bringBack")}
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" onPress={() => cardActions.onEdit(c)}>
                {t("ops.templates.edit")}
              </Button>
              <Button
                size="sm"
                variant={c.status === "draft" ? "primary" : "secondary"}
                onPress={() =>
                  c.status === "draft" ? cardActions.onPublish(c) : cardActions.onNewVersion(c)
                }
              >
                {c.status === "draft" ? t("ops.templates.publish") : t("ops.templates.newVersion")}
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];
}

export function TemplatesScreen() {
  const load = useTemplatesLoad();
  const { t } = useI18n();
  const head = (
    <PageHeader
      description={t("ops.templates.description")}
      info={<PageInfo label={t("ops.templates.title")} text={t("ops.templates.about")} />}
      title={t("ops.templates.title")}
    />
  );
  if (load.status === "loading")
    return (
      <div className="space-y-4">
        {head}
        <TemplatesSkeleton />
      </div>
    );
  if (load.status === "forbidden")
    return (
      <div className="space-y-4">
        {head}
        <NoWebsiteAccess title={t("ops.templates.noAccessTitle")} />
      </div>
    );
  if (load.status === "error")
    return (
      <div className="space-y-4">
        {head}
        <LoadFailed error={load.error} title={t("ops.templates.errorTitle")} onRetry={load.retry} />
      </div>
    );
  return <TemplatesReady load={load} />;
}

function TemplatesReady({
  load,
}: {
  load: Extract<ReturnType<typeof useTemplatesLoad>, { status: "ready" }>;
}) {
  const { t, locale, format } = useI18n();
  const { cards, noteMax, actions } = load;
  const [params, setParams] = useSearchParams();
  const status = (STATUS_FILTERS as readonly string[]).includes(params.get("status") ?? "")
    ? (params.get("status") as TemplateFilter)
    : "all";
  const sport = params.get("sport");
  const languageParam = params.get("language");
  const language: WordLocale | null = isWordLocale(languageParam) ? languageParam : null;
  const list = params.get("view") === "list";
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const [publishing, setPublishing] = useState<TemplateCard | null>(null);
  const [retiring, setRetiring] = useState<TemplateCard | null>(null);
  const [versionsOf, setVersionsOf] = useState<TemplateCard | null>(null);
  const [copying, setCopying] = useState<TemplateCard | null>(null);
  const [editing, setEditing] = useState<TemplateCard | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const suitsOf = useSuits();

  const sportName = (k: string) => sportLabel(k, locale);
  const counts = useMemo(() => countTemplates(cards), [cards]);
  const readyIn = useMemo(() => readyCounts(cards), [cards]);
  const shown = useMemo(
    () => filterTemplates(cards, { search, status, sport, locale: language }, sportName),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards, search, status, sport, language, locale],
  );

  // "/" focuses the search, as on every list.
  useEffect(() => {
    const onKey = onSlashFocus(() => searchRef.current?.focus());
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const setParam = (changes: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );

  const run = async (work: () => Promise<void>, done?: string): Promise<boolean> => {
    setBusy(true);
    setFailure(null);
    try {
      await work();
      if (done) toast.success(done);
      return true;
    } catch (e) {
      setFailure(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const plan = useTemplatePlan(publishing?.id ?? null);
  const versions = useTemplateVersions(versionsOf?.id ?? null);

  const cardActions: CardActions = {
    onEdit: setEditing,
    onNewVersion: (c) =>
      void run(() => actions.newVersion(c.id)).then((ok) => (ok ? setEditing(c) : null)),
    onPublish: (c) => {
      setFailure(null);
      setPublishing(c);
    },
    onVersions: setVersionsOf,
    onBringBack: (c) =>
      void run(() => actions.bringBack(c.id), t("ops.templates.broughtBack", { name: c.name })),
    onRetire: (c) => {
      setFailure(null);
      setRetiring(c);
    },
    onCopy: (c) => {
      setFailure(null);
      setCopying(c);
    },
    onExport: (c) =>
      void actions.exportFile(c.id).catch((e: unknown) =>
        toast.danger(t("ops.templates.exportFailed", { name: c.name }), {
          description: e instanceof Error ? e.message : undefined,
        }),
      ),
  };

  const fileInput = useRef<HTMLInputElement>(null);

  const columns = templateColumns({ t, locale, format, suitsOf, actions: cardActions });

  return (
    <div className="space-y-4">
      <PageHeader
        description={t("ops.templates.description")}
        info={<PageInfo label={t("ops.templates.title")} text={t("ops.templates.about")} />}
        title={t("ops.templates.title")}
      >
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInput}
            accept="application/json,.json"
            aria-label={t("ops.templates.import")}
            className="sr-only"
            tabIndex={-1}
            type="file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file)
                actions
                  .importFile(file)
                  .then(() => toast.success(t("ops.templates.imported", { name: file.name })))
                  .catch((err: unknown) =>
                    toast.danger(t("ops.templates.importFailed", { name: file.name }), {
                      description:
                        err instanceof ImportFileError
                          ? t.dynamic(`ops.templates.importProblem.${err.problem}`, err.problem)
                          : err instanceof Error
                            ? err.message
                            : undefined,
                    }),
                  );
            }}
          />
          <Button size="sm" variant="outline" onPress={() => fileInput.current?.click()}>
            <ArrowUpFromLine aria-hidden className="size-4" />
            {t("ops.templates.import")}
          </Button>
          <Button size="sm" variant="primary" onPress={() => setEditing("new")}>
            <Plus aria-hidden className="size-4" />
            {t("ops.templates.newTemplate")}
          </Button>
        </div>
      </PageHeader>

      <div
        aria-label={t("ops.templates.toolbarLabel")}
        className="flex flex-wrap items-center gap-2"
        role="toolbar"
      >
        <ListSearch
          inputRef={searchRef}
          label={t("ops.templates.search")}
          value={search}
          onChange={setSearch}
        />
        <Seg
          label={t("ops.templates.statusLabel")}
          options={STATUS_FILTERS.map((s) => ({
            id: s,
            label: t(`ops.templates.filter.${s}`, { count: format.number(counts[s]) }),
          }))}
          value={status}
          onChange={(next) => setParam({ status: next === "all" ? null : next })}
        />
        <FilterMenu
          clearLabel={t("ops.templates.anySportOption")}
          label={t("ops.templates.filterSport")}
          options={TEMPLATE_SPORTS.map((k) => ({ id: k, label: sportName(k) }))}
          value={sport}
          onChange={(v) => setParam({ sport: v })}
        />
        <span className="grow" />
        <Seg
          label={t("ops.templates.viewLabel")}
          options={[
            { id: "cards", label: t("ops.templates.viewCards") },
            { id: "list", label: t("ops.templates.viewList") },
          ]}
          value={list ? "list" : "cards"}
          onChange={(next) => setParam({ view: next === "list" ? "list" : null })}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="type-caption text-muted">{t("ops.templates.readyIn")}</span>
        <PillGroup<string>
          label={t("ops.templates.filterLanguage")}
          options={[
            { id: "all", label: t("ops.templates.anyLanguageOption") },
            ...WORD_LOCALES.map((l) => ({
              id: l as string,
              label: (
                <>
                  <bdi dir={dirOfLocale(l)} lang={l}>
                    {nativeName(l)}
                  </bdi>{" "}
                  <span className="tabular-nums text-muted">{format.number(readyIn[l])}</span>
                </>
              ),
            })),
          ]}
          value={language ?? "all"}
          onChange={(next) => setParam({ language: next === "all" ? null : next })}
        />
      </div>

      {shown.length === 0 ? (
        <section className="space-y-3 rounded-surface border border-separator bg-surface p-4">
          <p className="type-small text-muted">
            {t("ops.templates.noneOf", { count: format.number(counts.all) })}
          </p>
          <Empty art="empty-inbox">
            <span className="block font-semibold text-foreground">
              {search.trim()
                ? t("ops.templates.noneSuits", { search: search.trim() })
                : t("ops.templates.noneTitle")}
            </span>
            <span className="block">{t("ops.templates.noneBody")}</span>
            <span className="mt-3 flex flex-wrap justify-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onPress={() => {
                  setSearch("");
                  setParam({ status: null, sport: null, language: null });
                }}
              >
                <Xmark aria-hidden className="size-4" />
                {t("ops.templates.clearSearch")}
              </Button>
              <Button size="sm" variant="secondary" onPress={() => setEditing("new")}>
                {t("ops.templates.newTemplate")}
              </Button>
            </span>
          </Empty>
        </section>
      ) : list ? (
        <DataGrid<TemplateCard>
          aria-label={t("ops.templates.title")}
          className={LIST_CLASS}
          columns={columns}
          contentClassName="min-w-[1000px]"
          data={shown}
          getRowId={(c) => c.id}
          variant="primary"
        />
      ) : (
        <ul
          aria-label={t("ops.templates.title")}
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          {shown.map((c) => (
            <li key={c.id} className="h-full">
              <TemplateCardView actions={cardActions} card={c} />
            </li>
          ))}
        </ul>
      )}

      <PublishDrawer
        error={publishing ? failure : null}
        isLoading={plan.isPending}
        isPending={busy}
        noteMax={noteMax}
        plan={plan.data ?? null}
        template={publishing}
        onClose={() => setPublishing(null)}
        onConfirm={(note) =>
          void run(
            () => actions.publish(publishing!.id, note),
            t("ops.templates.publishedToast", {
              name: publishing!.name,
              version: plan.data?.to ?? "",
            }),
          ).then((ok) => (ok ? setPublishing(null) : null))
        }
      />
      <RetireDialog
        error={retiring ? failure : null}
        isPending={busy}
        template={retiring}
        onClose={() => setRetiring(null)}
        onConfirm={(reason) =>
          void run(
            () => actions.retire(retiring!.id, reason),
            t("ops.templates.retiredToast", { name: retiring!.name }),
          ).then((ok) => (ok ? setRetiring(null) : null))
        }
      />
      <VersionsDrawer
        error={versions.isError ? versions.error : null}
        isLoading={versions.isPending}
        template={versionsOf}
        versions={versions.data}
        onClose={() => setVersionsOf(null)}
      />
      <CopyDialog
        error={copying ? failure : null}
        isPending={busy}
        template={copying}
        onClose={() => setCopying(null)}
        onConfirm={(input) =>
          void run(
            () => actions.copy(copying!.id, input),
            t("ops.templates.copiedToast", { name: input.names[locale as "en"] || input.names.en }),
          ).then((ok) => (ok ? setCopying(null) : null))
        }
      />
      <TemplateEditDrawer actions={actions} editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

/** A filter chip with a dashed edge ("+ Sport"): opens a menu of values, one chosen at a time. */
function FilterMenu({
  label,
  clearLabel,
  options,
  value,
  onChange,
}: {
  label: string;
  clearLabel: string;
  options: readonly { id: string; label: string }[];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const chosen = options.find((o) => o.id === value);
  return (
    <Dropdown>
      <AddPill chosen={chosen?.label} label={label} />
      <Dropdown.Popover placement="bottom start">
        <Dropdown.Menu
          aria-label={label}
          selectedKeys={new Set(value ? [value] : [])}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const next = keys === "all" ? null : ([...keys][0] as string | undefined);
            onChange(next ?? null);
          }}
        >
          {[{ id: "__any", label: clearLabel }, ...options].map((o) => (
            <Dropdown.Item
              key={o.id}
              id={o.id === "__any" ? "" : o.id}
              textValue={o.label}
              onAction={o.id === "__any" ? () => onChange(null) : undefined}
            >
              <Dropdown.ItemIndicator />
              <Label>{o.label}</Label>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
