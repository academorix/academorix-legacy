import type { WebsiteLocale, WebsiteProvider } from "@academorix/api";
import { CountChip } from "@/components/count-chip/count-chip";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import {
  useSetWebsiteProvider,
  useWebsiteProviderHistory,
  useWebsiteProviders,
} from "@academorix/api/react";
import { capitalise } from "@academorix/logic";
import {
  ArrowDownToLine,
  ArrowUpRightFromSquare,
  CircleCheck,
  CircleXmark,
  Eye,
  Lock,
  Magnifier,
  Pencil,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Description, Input, Label, Switch, TextField, Tooltip } from "@heroui/react";
import { useMemo, useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { Picker } from "@/components/picker/picker";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import {
  dubaiDayTime,
  LOCALE_NATIVE_NAME,
  reasonOk,
  WORDING_LOCALES,
  wireLanguage,
} from "@/functions/website/format.function";
import { commonStrings, useWebsiteT } from "@/functions/website/i18n.function";
import { useOperatorNames } from "@/functions/website/operator-names.function";
import {
  filterProviders,
  formFromProvider,
  formProblems,
  groupProviders,
  LOCATION_MAX,
  missingWording,
  ownerGaps,
  providerCounts,
  providerInput,
  providersCsv,
  PURPOSE_MAX,
  trustList,
  WORDING_MAX,
  type FormProblem,
  type ProviderForm,
  type ProviderView,
} from "@/functions/website/providers-list.function";
import {
  providersStrings,
  type ProvidersKey,
} from "@/constants/website/providers-strings.constant";
import { Choice, PageHeader, SearchBox, StatusNote, SummaryTable, Trail } from "@/components/ui";

import {
  FrameEmpty,
  localeAttrs,
  ProviderStatusChip,
  QueryGate,
  ReadOnlyNote,
  ReasonField,
  toastDone,
  WriteError,
} from "./ui";

/*
 * Website > Providers (board OpsProviders): providers by group with the product's own status
 * (LOCKED: it comes from the code, no control changes it), the wording the site uses per language,
 * and the "Subprocessor of ours" flag that feeds /trust/subprocessors. An operator with the
 * `website` capability edits wording, the flag, the processing location and the purpose; every
 * save needs a reason of 10 to 500 characters and "Confirm it's you" (asked by the HTTP client,
 * then the same request repeats). A flag the code or the owner's rule locks stays as the server
 * says, with its reason. The owner's open gaps and the code-versus-owner disagreements are notices.
 *
 * Whether the operator may change anything is the server's `canEdit` on the list; without it the
 * rows open a read-only view.
 */

type W = ReturnType<typeof useWebsiteT<ProvidersKey>>;

const GROUP_WORDS: Readonly<Record<string, readonly [ProvidersKey, ProvidersKey]>> = {
  payments: ["groupPayments", "groupPaymentsHint"],
  messaging: ["groupMessaging", "groupMessagingHint"],
  accounting: ["groupAccounting", "groupAccountingHint"],
  support_desks: ["groupSupportDesks", "groupSupportDesksHint"],
  sign_in: ["groupSignIn", "groupSignInHint"],
  automation: ["groupAutomation", "groupAutomationHint"],
  ai: ["groupAi", "groupAiHint"],
  infrastructure: ["groupInfrastructure", "groupInfrastructureHint"],
};

const humanise = (key: string): string => capitalise(key.replace(/_/g, " "));

const groupName = (w: W, group: string): string => {
  const words = GROUP_WORDS[group];
  return words ? w(words[0]) : humanise(group);
};
const groupHint = (w: W, group: string): string | null => {
  const words = GROUP_WORDS[group];
  return words ? w(words[1]) : null;
};

const LANGUAGE_WORD: Readonly<Record<WebsiteLocale, ProvidersKey>> = {
  en: "langEn",
  ar: "langAr",
  ru: "langRu",
};

const FIELD_WORD: Readonly<Record<string, ProvidersKey>> = {
  showOnSite: "fieldShowOnSite",
  wording: "fieldWording",
  subprocessor: "fieldSubprocessor",
  processingLocation: "fieldProcessingLocation",
  purpose: "fieldPurpose",
};

const PROBLEM_WORD: Readonly<Record<FormProblem, ProvidersKey>> = {
  location: "probLocation",
  purpose: "probPurpose",
  wordingLong: "probWordingLong",
  purposeLong: "probPurposeLong",
  locationLong: "probLocationLong",
};

/** The language-specific line of a text map, English when that language has none. */
const inLanguage = (
  text: Partial<Record<WebsiteLocale, string>>,
  language: WebsiteLocale,
): string => text[language]?.trim() || text.en?.trim() || "";

/** Which field the editor should put the cursor in when it opens. */
type EditorFocus = "location" | null;

export function WebsiteProvidersScreen() {
  const w = useWebsiteT(providersStrings);
  const q = useWebsiteProviders();
  const [saved, setSaved] = useState<{ title: string; body: string; key: string } | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  // One array per answer (a fresh [] each render would rebuild the counts every time).
  const list = useMemo(() => q.data?.providers ?? [], [q.data]);
  const counts = useMemo(() => providerCounts(list), [list]);
  const savedProvider = saved ? list.find((p) => p.key === saved.key) : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        description={
          q.data
            ? w("description", {
                total: counts.total,
                groups: counts.groups,
                subs: counts.subprocessors,
              })
            : undefined
        }
        title={w("title")}
        actions={
          q.data ? (
            <>
              <Button size="sm" variant="secondary" onPress={() => setPreview(true)}>
                <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
                {w("previewTrust")}
              </Button>
              <ExportButton list={list} />
            </>
          ) : undefined
        }
      />
      {saved ? (
        <StatusNote
          body={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{saved.body}</span>
              <Button size="sm" variant="tertiary" onPress={() => setHistoryOf(saved.key)}>
                {w("seeHistory")}
              </Button>
            </span>
          }
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={saved.title}
        />
      ) : null}
      <QueryGate
        isEmpty={(d) => d.providers.length === 0}
        empty={<FrameEmpty body={w("noProvidersBody")} title={w("noProvidersTitle")} />}
        query={q}
        rows={8}
        what={w("listWhat")}
      >
        {(d) => (
          <Loaded
            canEdit={d.canEdit}
            disagreements={d.disagreements}
            groups={d.groups}
            list={d.providers}
            onSaved={setSaved}
          />
        )}
      </QueryGate>
      {preview && q.data ? <TrustPreview list={list} onClose={() => setPreview(false)} /> : null}
      {historyOf ? (
        <DetailDrawer
          eyebrow={w("historyTitle")}
          isOpen
          title={savedProvider?.name ?? historyOf}
          onClose={() => setHistoryOf(null)}
        >
          <ProviderHistory providerKey={historyOf} />
        </DetailDrawer>
      ) : null}
    </div>
  );
}

function ExportButton({ list }: { list: readonly WebsiteProvider[] }) {
  const w = useWebsiteT(providersStrings);
  return (
    <Button
      size="sm"
      variant="secondary"
      onPress={() => {
        // The list as a file on this computer; nothing is sent anywhere.
        const url = URL.createObjectURL(new Blob([providersCsv(list)], { type: "text/csv" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = w("exportFile");
        a.click();
        URL.revokeObjectURL(url);
      }}
    >
      <ArrowDownToLine aria-hidden className="size-4" />
      {w("exportList")}
    </Button>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The list                                                                                   */
/* ------------------------------------------------------------------------------------------ */

function Loaded({
  list,
  groups,
  disagreements,
  canEdit,
  onSaved,
}: {
  list: readonly WebsiteProvider[];
  groups: readonly string[];
  disagreements: readonly { key: string; code: "live" | "coming"; owner: string }[];
  canEdit: boolean;
  onSaved: (note: { title: string; body: string; key: string }) => void;
}) {
  const w = useWebsiteT(providersStrings);
  const c = useWebsiteT(commonStrings);
  const { formatLocale } = useI18n();
  const [query, setQuery] = useState("");
  const [view, setView] = useState<ProviderView>("all");
  const [group, setGroup] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ key: string; focus: EditorFocus } | null>(null);

  const counts = useMemo(() => providerCounts(list), [list]);
  const rows = useMemo(
    () => filterProviders(list, { query, view, group }),
    [list, query, view, group],
  );
  const sections = useMemo(() => groupProviders(rows, groups), [rows, groups]);
  const gaps = useMemo(() => ownerGaps(list), [list]);
  const num = (n: number) => new Intl.NumberFormat(formatLocale).format(n);
  const filtered = query.trim() !== "" || view !== "all" || group !== null;
  const nameOf = (key: string) => list.find((p) => p.key === key)?.name ?? key;
  const ownerWord = (owner: string) =>
    owner === "live"
      ? w("ownerLive")
      : owner === "coming"
        ? w("ownerComing")
        : owner === "never_shown"
          ? w("ownerNeverShown")
          : owner;
  const codeWord = (s: "live" | "coming") =>
    s === "live" ? c("providerLive") : c("providerComing");
  const editingProvider = editing ? list.find((p) => p.key === editing.key) : undefined;

  return (
    <div className="space-y-4">
      {canEdit ? null : <ReadOnlyNote />}
      <StatusNote
        body={w("lockedBody")}
        icon={<Lock aria-hidden className="size-4" />}
        title={w("lockedTitle")}
      />
      {disagreements.length > 0 ? (
        <StatusNote
          body={
            <span className="block space-y-1">
              <span className="block">{w("disagreeBody")}</span>
              <ul className="list-disc ps-5">
                {disagreements.map((d) => (
                  <li key={d.key}>
                    {w("disagreeItem", {
                      name: nameOf(d.key),
                      code: codeWord(d.code),
                      owner: ownerWord(d.owner),
                    })}
                  </li>
                ))}
              </ul>
            </span>
          }
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={w("disagreeTitle", { count: disagreements.length })}
        />
      ) : null}
      {gaps.length > 0 ? (
        <StatusNote
          body={
            <span className="block space-y-1">
              <span className="block">{w("gapsBody")}</span>
              <ul className="space-y-1">
                {gaps.map((g) => (
                  <li key={g.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      {w("gapItem", {
                        name: g.name,
                        missing: g.missing
                          .map((m) => (m === "location" ? w("gapLocation") : w("gapPurpose")))
                          .join(w("fieldsSeparator")),
                      })}
                    </span>
                    <Button
                      aria-label={w("gapFill", { name: g.name })}
                      size="sm"
                      variant="tertiary"
                      onPress={() =>
                        setEditing({
                          key: g.key,
                          focus: g.missing.includes("location") ? "location" : null,
                        })
                      }
                    >
                      {canEdit ? w("gapFillShort") : w("view", { name: g.name })}
                    </Button>
                  </li>
                ))}
              </ul>
            </span>
          }
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={w("gapsTitle", { count: gaps.length })}
        />
      ) : null}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <SearchBox label={w("search")} value={query} onChange={setQuery} />
        <Choice<ProviderView>
          label={w("viewLabel")}
          options={[
            { id: "all", label: w("viewAll", { count: num(counts.total) }) },
            {
              id: "subprocessors",
              label: w("viewSubprocessors", { count: num(counts.subprocessors) }),
            },
            { id: "coming", label: w("viewComing", { count: num(counts.coming) }) },
          ]}
          value={view}
          onChange={setView}
        />
        <Picker
          className="w-full sm:w-56"
          label={w("groupLabel")}
          options={[
            { id: "all", label: w("allGroups") },
            ...[...new Set([...groups, ...list.map((p) => p.group)])].map((g) => ({
              id: g,
              label: groupName(w, g),
            })),
          ]}
          value={group ?? "all"}
          onChange={(id) => setGroup(id === null || id === "all" ? null : id)}
        />
      </div>
      {rows.length === 0 ? (
        <FrameEmpty
          action={
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                setQuery("");
                setView("all");
                setGroup(null);
              }}
            >
              {query.trim() !== "" && view === "all" && group === null
                ? w("clearSearch")
                : w("clearFilters")}
            </Button>
          }
          body={w("emptyBody")}
          icon={<Magnifier aria-hidden className="size-6 text-muted" />}
          title={
            query.trim() !== "" && filtered
              ? w("emptyTitle", { query: query.trim() })
              : w("emptyTitleFilter")
          }
        />
      ) : (
        <div className="space-y-5">
          <p className="text-xs text-muted">
            {w("shownOf", { shown: rows.length, total: list.length })}
          </p>
          {sections.map((s) => (
            <GroupSection
              key={s.group}
              canEdit={canEdit}
              group={s.group}
              providers={s.providers}
              onEdit={(key, focus) => setEditing({ key, focus })}
            />
          ))}
        </div>
      )}
      {editingProvider ? (
        <ProviderEditor
          key={editingProvider.key}
          canEdit={canEdit}
          focus={editing?.focus ?? null}
          provider={editingProvider}
          onClose={() => setEditing(null)}
          onSaved={(title) => {
            setEditing(null);
            onSaved({
              title,
              body: w("savedBody", { name: editingProvider.name }),
              key: editingProvider.key,
            });
          }}
        />
      ) : null}
    </div>
  );
}

function GroupSection({
  group,
  providers,
  canEdit,
  onEdit,
}: {
  group: string;
  providers: WebsiteProvider[];
  canEdit: boolean;
  onEdit: (key: string, focus: EditorFocus) => void;
}) {
  const w = useWebsiteT(providersStrings);
  const { locale, formatLocale } = useI18n();
  const names = useOperatorNames();
  const language = wireLanguage(locale);
  const hint = groupHint(w, group);

  const columns: DataGridColumn<WebsiteProvider>[] = [
    {
      id: "provider",
      header: w("colProvider"),
      isRowHeader: true,
      width: "14%",
      cell: (p) => (
        <div className="min-w-0 space-y-1">
          <span className="inline-block rounded-control border border-separator bg-surface-secondary px-2.5 py-1 text-sm font-semibold [overflow-wrap:anywhere]">
            {p.name}
          </span>
          {p.showOnSite ? null : <p className="text-xs text-muted">{w("notShown")}</p>}
        </div>
      ),
    },
    {
      id: "status",
      header: w("colStatus"),
      width: "12%",
      cell: (p) => (
        <div className="flex items-center gap-1.5">
          <ProviderStatusChip status={p.productStatus} />
          <Tooltip delay={0}>
            <Tooltip.Trigger>
              <Button
                isIconOnly
                aria-label={w("lockTipLabel", { name: p.name })}
                className="size-6 min-w-0 text-muted"
                size="sm"
                variant="ghost"
              >
                <Lock aria-hidden className="size-3.5" />
              </Button>
            </Tooltip.Trigger>
            <Tooltip.Content className="max-w-64">
              <p className="font-medium">{w("lockTipTitle")}</p>
              <p className="text-xs">{w("lockTipBody")}</p>
            </Tooltip.Content>
          </Tooltip>
        </div>
      ),
    },
    {
      id: "wording",
      header: w("colWording"),
      width: "21%",
      cell: (p) => {
        const text = inLanguage(p.wording, language);
        return text ? (
          <p className="text-sm [overflow-wrap:anywhere]" dir="auto">
            {text}
          </p>
        ) : (
          <p className="text-xs text-muted">{w("wordingNone")}</p>
        );
      },
    },
    {
      id: "subprocessor",
      header: w("colSubprocessor"),
      width: "27%",
      cell: (p) => {
        const never = p.subprocessorLock === "never";
        const why = p.subprocessorLock
          ? (p.subprocessorEvidence ?? "")
          : inLanguage(p.purpose, language);
        const lockWord = p.subprocessorLock ? w(never ? "lockNever" : "lockFromCode") : "";
        return (
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {p.subprocessor ? (
                <ToneChip icon={CircleCheck} label={w("flagYes")} tone="success" />
              ) : (
                <ToneChip
                  icon={CircleXmark}
                  label={never ? w("flagNever") : w("flagNo")}
                  tone="default"
                />
              )}
              {p.subprocessorLock ? (
                <ToneChip icon={Lock} label={w("flagLocked")} tone="default" />
              ) : null}
            </div>
            {why || lockWord ? (
              <p className="text-xs text-muted [overflow-wrap:anywhere]" dir="auto">
                {p.subprocessorLock ? (why ? `${lockWord}. ${why}` : lockWord) : why}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "location",
      header: w("colLocation"),
      width: "10%",
      cell: (p) => {
        if (p.processingLocation)
          return (
            <p className="text-sm [overflow-wrap:anywhere]" dir="auto">
              {p.processingLocation}
            </p>
          );
        if (!p.subprocessor) return <p className="text-xs text-muted">{w("locationNotNeeded")}</p>;
        return (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">{w("locationNotSet")}</span>
            {canEdit ? (
              <Button
                aria-label={w("locationAddFor", { name: p.name })}
                size="sm"
                variant="tertiary"
                onPress={() => onEdit(p.key, "location")}
              >
                {w("locationAdd")}
              </Button>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "last",
      header: w("colLast"),
      width: "12%",
      cell: (p) =>
        p.changedAt ? (
          <div className="space-y-0.5 text-xs">
            <p className="font-medium">
              {(p.changedBy ? names[p.changedBy] : undefined) ?? w("anotherOperator")}
            </p>
            <p className="text-muted">{dubaiDayTime(p.changedAt, formatLocale)}</p>
          </div>
        ) : (
          <span className="text-xs text-muted">{w("lastNone")}</span>
        ),
    },
    {
      id: "actions",
      header: <span className="sr-only">{w("colActions")}</span>,
      align: "end",
      width: "4%",
      cell: (p) => (
        <Button
          isIconOnly
          aria-label={canEdit ? w("edit", { name: p.name }) : w("view", { name: p.name })}
          size="sm"
          variant="tertiary"
          onPress={() => onEdit(p.key, null)}
        >
          {canEdit ? (
            <Pencil aria-hidden className="size-4" />
          ) : (
            <Eye aria-hidden className="size-4" />
          )}
        </Button>
      ),
    },
  ];

  return (
    <section aria-label={groupName(w, group)} className="space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-xs font-semibold uppercase tracking-wide">{groupName(w, group)}</h2>
        <CountChip n={providers.length} />
        {hint ? <span className="text-xs text-muted">{hint}</span> : null}
      </div>
      <OpsGrid<WebsiteProvider>
        aria-label={groupName(w, group)}
        columns={columns}
        contentClassName="min-w-[1020px] table-fixed"
        data={providers}
        getRowId={(p) => p.key}
      />
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The trust page preview                                                                     */
/* ------------------------------------------------------------------------------------------ */

function TrustPreview({
  list,
  onClose,
}: {
  list: readonly WebsiteProvider[];
  onClose: () => void;
}) {
  const w = useWebsiteT(providersStrings);
  const c = useWebsiteT(commonStrings);
  const { locale } = useI18n();
  const language = wireLanguage(locale);
  const subs = trustList(list);
  return (
    <DetailDrawer eyebrow={w("previewEyebrow")} isOpen title={w("previewTitle")} onClose={onClose}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted">{w("previewNote")}</p>
        <ToneChip icon={Eye} label={w("previewListed", { count: subs.length })} tone="default" />
      </div>
      {subs.length === 0 ? (
        <p className="text-sm text-muted">{w("previewEmpty")}</p>
      ) : (
        <SummaryTable<WebsiteProvider>
          caption={w("previewTitle")}
          columns={[
            { id: "name", header: w("previewName"), cell: (p) => p.name },
            {
              id: "what",
              header: w("previewWhat"),
              cell: (p) => <span dir="auto">{inLanguage(p.purpose, language) || "—"}</span>,
            },
            {
              id: "region",
              header: w("previewRegion"),
              cell: (p) => <span dir="auto">{p.processingLocation ?? c("notSet")}</span>,
            },
          ]}
          getRowId={(p) => p.key}
          minWidth={360}
          rows={subs}
        />
      )}
    </DetailDrawer>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* One provider's history                                                                     */
/* ------------------------------------------------------------------------------------------ */

function ProviderHistory({ providerKey }: { providerKey: string }) {
  const w = useWebsiteT(providersStrings);
  const { formatLocale } = useI18n();
  const names = useOperatorNames();
  const q = useWebsiteProviderHistory({ key: providerKey });
  return (
    <QueryGate
      isEmpty={(d) => d.changes.length === 0}
      empty={<p className="text-sm text-muted">{w("historyEmpty")}</p>}
      query={q}
      rows={3}
      what={w("historyWhat")}
    >
      {(d) => (
        <div className="space-y-3">
          <p className="text-xs text-muted">{w("historyCount", { count: d.changes.length })}</p>
          <Trail
            getKey={(ch) => ch.id}
            items={d.changes}
            label={w("historyTitle")}
            render={(ch) => (
              <>
                <p className="text-sm font-medium">
                  {names[ch.actorUserId] ?? w("anotherOperator")}
                  {" · "}
                  {ch.fields.length > 0
                    ? w("historyChanged", {
                        fields: ch.fields
                          .map((f) => (FIELD_WORD[f] ? w(FIELD_WORD[f]) : f))
                          .join(w("fieldsSeparator")),
                      })
                    : ch.action}
                </p>
                <p className="text-xs text-muted">{dubaiDayTime(ch.at, formatLocale)}</p>
                {ch.reason ? (
                  <p className="text-xs" dir="auto">
                    {w("historyReason", { reason: ch.reason })}
                  </p>
                ) : null}
              </>
            )}
          />
        </div>
      )}
    </QueryGate>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The editor                                                                                 */
/* ------------------------------------------------------------------------------------------ */

function ProviderEditor({
  provider,
  canEdit,
  focus,
  onClose,
  onSaved,
}: {
  provider: WebsiteProvider;
  canEdit: boolean;
  focus: EditorFocus;
  onClose: () => void;
  onSaved: (title: string) => void;
}) {
  const w = useWebsiteT(providersStrings);
  const c = useWebsiteT(commonStrings);
  const set = useSetWebsiteProvider();
  const [form, setForm] = useState<ProviderForm>(() => formFromProvider(provider));
  const rule = useReasonRule();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const input = providerInput(provider, form);
  const problems = formProblems(form);
  const missing = missingWording(form);
  const lock = provider.subprocessorLock;
  const flagChanged = input?.subprocessor !== undefined;
  const subFieldsChanged =
    input?.processingLocation !== undefined || input?.purpose !== undefined || flagChanged;
  const onlyWording = !!input && Object.keys(input).every((k) => k === "wording");
  const onlyFlag =
    !!input &&
    Object.keys(input).every(
      (k) => k === "subprocessor" || k === "processingLocation" || k === "purpose",
    );
  const saveLabel = onlyWording ? w("saveWording") : onlyFlag ? w("saveFlag") : w("saveChanges");
  const savedTitle = onlyWording
    ? w("savedWording")
    : onlyFlag
      ? w("savedFlag")
      : w("savedChanges");

  const update = (patch: Partial<ProviderForm>) => setForm((f) => ({ ...f, ...patch }));
  const setLine = (field: "wording" | "purpose", l: WebsiteLocale, v: string) =>
    setForm((f) => ({ ...f, [field]: { ...f[field], [l]: v } }));

  const save = () => {
    setTried(true);
    if (!input || problems.length > 0 || !reasonOk(reason, rule)) return;
    set.mutate(
      { key: provider.key, ...input, reason: reason.trim() },
      {
        onSuccess: () => {
          onSaved(savedTitle);
          toastDone(savedTitle);
        },
      },
    );
  };

  const statusLine = provider.statusSource.startsWith("integrations:")
    ? w("statusFromIntegration", { id: provider.statusSource.slice("integrations:".length) })
    : w("statusFromCode");
  const missingNames = missing
    .filter((l) => l !== "en")
    .map((l) => w(LANGUAGE_WORD[l]))
    .join(w("fieldsSeparator"));

  return (
    <DetailDrawer
      eyebrow={w("editEyebrow", { group: groupNameFromKey(w, provider.group) })}
      footer={
        canEdit ? (
          <>
            <Button variant="secondary" onPress={onClose}>
              {c("cancel")}
            </Button>
            <Button isDisabled={!input} isPending={set.isPending} variant="primary" onPress={save}>
              {saveLabel}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onPress={onClose}>
            {w("done")}
          </Button>
        )
      }
      isOpen
      title={provider.name}
      onClose={() => {
        set.reset();
        onClose();
      }}
    >
      {canEdit ? null : <ReadOnlyNote />}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-block rounded-control border border-separator bg-surface-secondary px-2.5 py-1 text-sm font-semibold">
            {provider.name}
          </span>
          <ProviderStatusChip status={provider.productStatus} />
        </div>
        <p className="flex items-start gap-2 text-xs text-muted">
          <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>{statusLine}</span>
        </p>
      </div>

      <Switch
        isDisabled={!canEdit}
        isSelected={form.showOnSite}
        onChange={(v) => update({ showOnSite: v })}
      >
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Label>{w("showOnSite")}</Label>
        </Switch.Content>
        <Description>{w("showOnSiteHint")}</Description>
      </Switch>

      <div className="space-y-3">
        {WORDING_LOCALES.map((l) => (
          <TextField
            key={l}
            isDisabled={!canEdit}
            isInvalid={[...form.wording[l]].length > WORDING_MAX}
            name={`wording-${l}`}
            value={form.wording[l]}
            onChange={(v) => setLine("wording", l, v)}
          >
            <Label>{w("wordingLabel", { language: LOCALE_NATIVE_NAME[l] })}</Label>
            <Input {...localeAttrs(l)} placeholder={w("wordingNone")} />
            {l === "en" ? <Description>{w("wordingHint")}</Description> : null}
          </TextField>
        ))}
        {missing.includes("en") ? (
          <StatusNote
            icon={<TriangleExclamation aria-hidden className="size-4" />}
            status="warning"
            title={w("wordingMissingEn")}
          />
        ) : missingNames ? (
          <StatusNote
            icon={<TriangleExclamation aria-hidden className="size-4" />}
            status="warning"
            title={w("wordingMissing", { languages: missingNames })}
          />
        ) : null}
      </div>

      <div className="space-y-3">
        <Switch
          isDisabled={!canEdit || lock !== null}
          isSelected={form.subprocessor}
          onChange={(v) => update({ subprocessor: v })}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label>{w("subTitle")}</Label>
          </Switch.Content>
          <Description>
            {lock === "never"
              ? w("subLockedRule")
              : lock === "from_code"
                ? w("subLockedCode")
                : w("subHint", { name: provider.name })}
          </Description>
        </Switch>
        {lock ? (
          <>
            <StatusNote
              body={provider.subprocessorEvidence ?? undefined}
              icon={<Lock aria-hidden className="size-4" />}
              title={
                lock === "never"
                  ? w("lockNeverTitle", { name: provider.name })
                  : w("lockCodeTitle", { name: provider.name })
              }
            />
            <p className="flex items-start gap-2 text-xs text-muted">
              <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              <span>{w("lockLiftHint")}</span>
            </p>
          </>
        ) : flagChanged ? (
          <StatusNote
            body={form.subprocessor ? w("subOnBody") : w("subOffBody")}
            icon={<TriangleExclamation aria-hidden className="size-4" />}
            status="warning"
            title={
              form.subprocessor
                ? w("subOnTitle", { name: provider.name })
                : w("subOffTitle", { name: provider.name })
            }
          />
        ) : null}
        {form.subprocessor ? (
          <div className="space-y-3">
            <TextField
              autoFocus={focus === "location"}
              isDisabled={!canEdit}
              isInvalid={tried && problems.includes("location")}
              name="processing-location"
              value={form.processingLocation}
              onChange={(v) => update({ processingLocation: v })}
            >
              <Label>{w("locationLabel")}</Label>
              <Input maxLength={LOCATION_MAX + 20} />
              <Description>{w("locationHint")}</Description>
            </TextField>
            {WORDING_LOCALES.map((l) => (
              <TextField
                key={l}
                isDisabled={!canEdit}
                isInvalid={
                  [...form.purpose[l]].length > PURPOSE_MAX ||
                  (tried && l === "en" && problems.includes("purpose"))
                }
                name={`purpose-${l}`}
                value={form.purpose[l]}
                onChange={(v) => setLine("purpose", l, v)}
              >
                <Label>{w("purposeLabel", { language: LOCALE_NATIVE_NAME[l] })}</Label>
                <Input {...localeAttrs(l)} />
                {l === "en" ? <Description>{w("purposeHint")}</Description> : null}
              </TextField>
            ))}
          </div>
        ) : null}
        {subFieldsChanged || form.subprocessor ? (
          <ul aria-live="polite" className="space-y-1">
            {problems.map((p) => (
              <li key={p} className="flex items-start gap-2 text-xs text-danger" dir="auto">
                <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                <span>{w(PROBLEM_WORD[p])}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {canEdit ? (
        <div className="space-y-3">
          {input ? (
            <ReasonField showError={tried} value={reason} onChange={setReason} />
          ) : (
            <p className="text-xs text-muted">{w("nothingChanged")}</p>
          )}
          <p className="flex items-start gap-2 text-xs text-muted">
            <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>{w("stepUpAfterSave")}</span>
          </p>
          <WriteError error={set.error} />
        </div>
      ) : null}

      <div className="space-y-3 border-t border-separator pt-3">
        <Button size="sm" variant="tertiary" onPress={() => setShowHistory((s) => !s)}>
          {showHistory ? w("historyHide") : w("historyShow")}
        </Button>
        {showHistory ? <ProviderHistory providerKey={provider.key} /> : null}
      </div>
    </DetailDrawer>
  );
}

const groupNameFromKey = (w: W, group: string): string => groupName(w, group);
