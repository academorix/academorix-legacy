import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CircleExclamation,
  Clock,
  Globe,
  Pencil,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Chip, toast } from "@heroui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import {
  ApprovalDrawer,
  ImportDialog,
  OverridersDrawer,
  ReseedDialog,
  RestoreDialog,
} from "@/components/website/words-dialogs";
import { LanguagesDrawer, MissingInMenu } from "@/components/website/words-languages";
import {
  ListSearch,
  onSlashFocus,
  PageInfo,
  PillGroup,
  PillSwitch,
} from "@/components/website/controls";
import { WordsEditor } from "@/components/website/words-editor";
import { WordsList } from "@/components/website/words-list";
import {
  DiffCard,
  RejectedCard,
  SendCard,
  VersionsCard,
  WaitingCard,
} from "@/components/website/words-panels";
import { LoadFailed, NoWebsiteAccess, WordsSkeleton } from "@/components/website/states";
import { useI18n } from "@/components/i18n/i18n";
import { blockingOf, checksOf } from "@/functions/words-check.function";
import { isBetaByDefault } from "@/functions/words-languages.function";
import {
  eachLocale,
  isWordLocale,
  WORD_LOCALES,
  type WordLocale,
} from "@/functions/words-text.function";
import { useOverriders, useWordsLoad, type WordsLoad } from "@/functions/words-data.function";
import {
  canSend,
  DEFAULT_NEXT_TO_ENGLISH,
  isBeta,
  MAX_NEXT_TO_ENGLISH,
  shownFrom,
  shownParam,
  WORD_GROUPS,
  type PerLocale,
  type WordFilter,
  type WordRow,
  type WordsDraft,
  type WordsVersion,
} from "@/functions/words-view.function";
import { ActionError, Empty, PageHeader } from "@/components/ui";

/*
 * Ops → Website → Words (boards OpsWordCatalogue and its light twin): the platform's catalogue of
 * the words academy websites and widgets say, in fifteen languages. Search and filter, one phrase in
 * English and up to two other languages side by side (chosen from all fifteen), versions, the draft
 * against live, and "Send for approval": a publish needs a second operator, so the author waits, and
 * the other operator approves or rejects with a reason. The Languages panel records which languages
 * a native reader has read (the others are Beta). The list of phrases is fixed by the platform;
 * operators edit words, never the list.
 * Address: `?group=` the filter, `?phrase=` the open phrase, `?page=`, `?approval=1` the drawer,
 * `?langs=hi,ur` the languages beside English, `?languages=1` the Languages panel.
 */

/** Words being typed for a phrase: the row they started from and the text so far. */
type Edit = { row: WordRow; text: PerLocale<string> };
type Edits = Readonly<Record<string, Edit>>;

const FILTERS: readonly WordFilter[] = ["all", ...WORD_GROUPS, "missing"];

export function WordsScreen() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const filter = (FILTERS as readonly string[]).includes(params.get("group") ?? "")
    ? (params.get("group") as WordFilter)
    : "all";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [search, setSearch] = useState("");
  const [searched, setSearched] = useState("");
  // The server searches: a short pause after typing, then one request.
  useEffect(() => {
    const id = setTimeout(() => setSearched(search), 250);
    return () => clearTimeout(id);
  }, [search]);
  const missingInParam = params.get("missingIn");
  const missingIn: WordLocale | null =
    filter === "missing" && isWordLocale(missingInParam) ? missingInParam : null;
  const load = useWordsLoad({ search: searched, filter, page, missingIn });
  if (load.status === "loading")
    return (
      <WordsPageShell>
        <WordsSkeleton />
      </WordsPageShell>
    );
  if (load.status === "forbidden")
    return (
      <WordsPageShell>
        <NoWebsiteAccess title={t("ops.words.noAccessTitle")} />
      </WordsPageShell>
    );
  if (load.status === "error")
    return (
      <WordsPageShell>
        <LoadFailed error={load.error} title={t("ops.words.errorTitle")} onRetry={load.retry} />
      </WordsPageShell>
    );
  return (
    <WordsReady
      filter={filter}
      load={load}
      missingIn={missingIn}
      search={search}
      setSearch={setSearch}
    />
  );
}

function WordsPageShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="space-y-4">
      <PageHeader
        description={t("ops.words.description")}
        info={<PageInfo label={t("ops.words.title")} text={t("ops.words.about")} />}
        title={t("ops.words.title")}
      />
      {children}
    </div>
  );
}

type Ready = Extract<WordsLoad, { status: "ready" }>;

function WordsReady({
  load,
  filter,
  missingIn,
  search,
  setSearch,
}: {
  load: Ready;
  filter: WordFilter;
  missingIn: WordLocale | null;
  search: string;
  setSearch: (v: string) => void;
}) {
  const { t, format } = useI18n();
  const { page: data, range, versions, changes, draftMissing, noteMax, actions } = load;
  const { rows, draft, counts, liveVersion } = data;
  const [params, setParams] = useSearchParams();
  const [edits, setEdits] = useState<Edits>({});
  const [note, setNote] = useState("");
  const [approverId, setApproverId] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<WordsVersion | null>(null);
  const [busy, setBusy] = useState<null | "send" | "withdraw" | "decide" | "restore" | "reseed">(
    null,
  );
  const [failure, setFailure] = useState<unknown>(null);
  const [exporting, setExporting] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  // "/" focuses the search, as on every list.
  useEffect(() => {
    const onKey = onSlashFocus(() => searchRef.current?.focus());
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const [seeWhich, setSeeWhich] = useState<{ key: string; text: string } | null>(null);
  const overriders = useOverriders(seeWhich?.key ?? null);
  const [reseeding, setReseeding] = useState(false);
  const [importing, setImporting] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Looking at what a language lacks shows that language beside English, unless the address says otherwise.
  const shown =
    params.get("langs") === null && missingIn && missingIn !== "en"
      ? [missingIn, ...DEFAULT_NEXT_TO_ENGLISH.filter((l) => l !== missingIn)].slice(
          0,
          MAX_NEXT_TO_ENGLISH,
        )
      : shownFrom(params.get("langs"));
  const languages = data.languages;
  const beta = eachLocale((l) =>
    isBeta(isBetaByDefault(l), languages.find((x) => x.locale === l)?.read ?? null),
  );
  const betaCount = WORD_LOCALES.filter((l) => beta[l]).length;

  const current = draft ?? EMPTY_DRAFT;
  const locked = current.status === "waiting";
  const phraseKey = params.get("phrase");
  // The phrase on screen stays while another page loads or the search moves it off this page.
  const [pinned, setPinned] = useState<WordRow | null>(null);
  const selected: WordRow | null =
    rows.find((r) => r.key === phraseKey) ??
    (pinned && pinned.key === phraseKey ? pinned : null) ??
    rows[0] ??
    null;
  const textFor = useCallback(
    (r: WordRow): PerLocale<string> => edits[r.key]?.text ?? r.text,
    [edits],
  );

  const setParam = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );

  // A phrase whose words pass the checks and differ from the draft saves itself, a moment after typing.
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const saving = useRef(new Set<string>());
  useEffect(() => {
    const live = timers.current;
    for (const [key, { row, text }] of Object.entries(edits)) {
      if (locked) continue;
      const changed = WORD_LOCALES.filter((l) => text[l] !== row.text[l]);
      if (changed.length === 0) continue;
      if (hasBlocking(row, text) || saving.current.has(key)) continue;
      clearTimeout(live.get(key));
      live.set(
        key,
        setTimeout(() => {
          saving.current.add(key);
          actions
            .saveText(key, Object.fromEntries(changed.map((l) => [l, text[l]])))
            .then(() => setEdits((e) => omit(e, key)))
            .catch((e: unknown) => {
              setFailure(e);
              toast.danger(t("ops.words.saveFailed"), {
                description: e instanceof Error ? e.message : undefined,
              });
            })
            .finally(() => saving.current.delete(key));
        }, 700),
      );
    }
    return () => {
      for (const id of live.values()) clearTimeout(id);
      live.clear();
    };
  }, [edits, locked, actions, t]);

  const problems = Object.values(edits).some((e) => hasBlocking(e.row, e.text));
  const unsaved = Object.values(edits).some((e) =>
    WORD_LOCALES.some((l) => e.text[l] !== e.row.text[l]),
  );
  const sendable = canSend(draft, problems) && !unsaved && !load.isFetching;

  const run = async (kind: NonNullable<typeof busy>, work: () => Promise<void>, done?: string) => {
    setBusy(kind);
    setFailure(null);
    try {
      await work();
      if (done) toast.success(done);
      return true;
    } catch (e) {
      setFailure(e);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const approvalOpen = params.get("approval") === "1" && draft !== null;
  const draftChip =
    current.status === "waiting" ? (
      <Chip color="warning" size="md" variant="soft">
        <Clock aria-hidden className="size-3" />
        <Chip.Label>
          {t("ops.words.waitingFor", {
            name: current.approverName ?? t("ops.words.anotherOperator"),
          })}
        </Chip.Label>
      </Chip>
    ) : current.status === "rejected" ? (
      <Chip color="danger" size="md" variant="soft">
        <CircleExclamation aria-hidden className="size-3" />
        <Chip.Label>{t("ops.words.rejected")}</Chip.Label>
      </Chip>
    ) : (
      <Chip size="md" variant="soft">
        <Pencil aria-hidden className="size-3" />
        <Chip.Label>
          {t("ops.words.draftChip", {
            version: current.version,
            count: format.number(current.changes),
          })}
        </Chip.Label>
      </Chip>
    );

  return (
    <div className="space-y-3">
      <PageHeader
        description={t("ops.words.descriptionCount", { count: format.number(counts.all) })}
        info={<PageInfo label={t("ops.words.title")} text={t("ops.words.about")} />}
        title={t("ops.words.title")}
      >
        <div className="flex flex-wrap items-center gap-2">
          {draft ? draftChip : null}
          <Button size="sm" variant="outline" onPress={() => setParam({ languages: "1" })}>
            <Globe aria-hidden className="size-4" />
            {t("ops.words.languagesButton")}
            {betaCount > 0 ? (
              <Chip color="warning" size="sm" variant="soft">
                <Chip.Label>
                  {t("ops.words.betaCount", { count: format.number(betaCount) })}
                </Chip.Label>
              </Chip>
            ) : null}
          </Button>
          <input
            ref={fileInput}
            accept="text/csv,.csv"
            aria-label={t("ops.words.import")}
            className="sr-only"
            tabIndex={-1}
            type="file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) {
                setFailure(null);
                setImporting(file);
              }
            }}
          />
          <Button
            isDisabled={locked}
            size="sm"
            variant="outline"
            onPress={() => fileInput.current?.click()}
          >
            <ArrowUpFromLine aria-hidden className="size-4" />
            {t("ops.words.import")}
          </Button>
          <Button
            isPending={exporting}
            size="sm"
            variant="outline"
            onPress={() => {
              setExporting(true);
              actions
                .exportWords()
                .catch((e: unknown) => setFailure(e))
                .finally(() => setExporting(false));
            }}
          >
            <ArrowDownToLine aria-hidden className="size-4" />
            {t("ops.words.export")}
          </Button>
          {locked ? null : (
            <Button
              isDisabled={!sendable}
              isPending={busy === "send"}
              size="sm"
              variant="primary"
              onPress={() =>
                void run(
                  "send",
                  () => actions.send(note.trim(), approverId),
                  t("ops.words.sentToast"),
                ).then((ok) => (ok ? (setNote(""), setApproverId(null)) : null))
              }
            >
              {t("ops.words.sendForApproval")}
            </Button>
          )}
        </div>
      </PageHeader>

      <div
        aria-label={t("ops.words.toolbarLabel")}
        className="flex flex-wrap items-center gap-2"
        role="toolbar"
      >
        <ListSearch
          inputRef={searchRef}
          label={t("ops.words.search")}
          value={search}
          onChange={(v) => {
            setSearch(v);
            setParam({ page: null });
          }}
        />
        <PillGroup
          label={t("ops.words.filterLabel")}
          options={(["all", ...WORD_GROUPS] as const)
            .filter((g) => g === "all" || counts.byGroup[g] > 0)
            .map((g) => ({
              id: g,
              label:
                g === "all"
                  ? t("ops.words.filter.all", { count: format.number(counts.all) })
                  : t(`ops.words.group.${g}.many`, { count: format.number(counts.byGroup[g]) }),
            }))}
          value={filter === "missing" ? "none" : filter}
          onChange={(next) => setParam({ group: next === "all" ? null : next, page: null })}
        />
        <span className="grow" />
        {filter === "missing" ? (
          <MissingInMenu
            languages={languages}
            value={missingIn}
            onChange={(l) => setParam({ missingIn: l, page: null })}
          />
        ) : null}
        <span>
          <PillSwitch
            isSelected={filter === "missing"}
            onChange={(on) =>
              setParam({ group: on ? "missing" : null, missingIn: null, page: null })
            }
          >
            <TriangleExclamation aria-hidden className="size-3.5" />
            {t("ops.words.filter.missing", { count: format.number(counts.missing) })}
          </PillSwitch>
        </span>
      </div>

      {rows.length === 0 ? (
        <section className="space-y-3 rounded-surface border border-separator bg-surface p-4">
          <p className="type-small text-muted">
            {t("ops.words.noneOf", { count: format.number(0), total: format.number(counts.all) })}
          </p>
          <Empty art="empty-inbox">
            <span className="block font-semibold text-foreground">
              {search.trim()
                ? t("ops.words.noneSays", { search: search.trim() })
                : t("ops.words.noneTitle")}
            </span>
            <span className="block">{t("ops.words.noneBody")}</span>
            <Button
              className="mt-3"
              size="sm"
              variant="secondary"
              onPress={() => {
                setSearch("");
                setParam({ group: null, missingIn: null, page: null });
              }}
            >
              <Xmark aria-hidden className="size-4" />
              {t("ops.words.clearFilters")}
            </Button>
          </Empty>
        </section>
      ) : (
        <div className="grid items-start gap-3 lg:grid-cols-[440px_minmax(0,1fr)]">
          <WordsList
            from={range.from}
            page={range.page}
            pages={range.pages}
            rows={rows.map((r) => ({ ...r, text: textFor(r) }))}
            selectedKey={selected?.key ?? null}
            to={range.to}
            total={data.total}
            onPage={(p) => setParam({ page: String(p) })}
            onSelect={(key) => {
              setPinned(rows.find((r) => r.key === key) ?? null);
              setParam({ phrase: key });
            }}
          />
          {selected ? (
            <div className="min-w-0 space-y-3">
              <WordsEditor
                key={selected.key}
                beta={beta}
                languages={languages}
                locked={locked}
                missingTotal={draftMissing}
                row={selected}
                shown={shown}
                text={textFor(selected)}
                onShown={(next) => setParam({ langs: shownParam(next) ?? null })}
                onShowLanguage={(l) =>
                  setParam({
                    langs:
                      shownParam(
                        shown.includes(l) ? shown : [...shown.slice(0, MAX_NEXT_TO_ENGLISH - 1), l],
                      ) ?? null,
                  })
                }
                onBackToLive={() => {
                  setEdits((e) => omit(e, selected.key));
                  void run("decide", () => actions.backToLive(selected.key));
                }}
                onChange={(l: WordLocale, value: string) =>
                  setEdits((e) => ({
                    ...e,
                    [selected.key]: {
                      row: e[selected.key]?.row ?? selected,
                      text: { ...(e[selected.key]?.text ?? selected.text), [l]: value },
                    },
                  }))
                }
                onSeeWhich={() => setSeeWhich({ key: selected.key, text: selected.live.en })}
                onShowMissing={() => setParam({ group: "missing", page: null })}
              />
              <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                <VersionsCard
                  canRestore={!locked}
                  versions={versions}
                  onReseed={() => {
                    setFailure(null);
                    setReseeding(true);
                  }}
                  onRestore={setRestoring}
                />
                <DiffCard changedCount={current.changes} row={selected} text={textFor(selected)} />
              </div>
              {current.status === "waiting" ? (
                <WaitingCard
                  draft={current}
                  isPending={busy === "withdraw"}
                  onOpen={() => setParam({ approval: "1" })}
                  onWithdraw={() => void run("withdraw", actions.withdraw)}
                />
              ) : (
                <>
                  {current.status === "rejected" ? (
                    <RejectedCard
                      draft={current}
                      onEdit={() =>
                        document.querySelector<HTMLElement>("textarea[name=phrase-en]")?.focus()
                      }
                    />
                  ) : null}
                  <SendCard
                    approverId={approverId}
                    approvers={load.approvers}
                    note={note}
                    noteMax={noteMax}
                    onApprover={setApproverId}
                    onNote={setNote}
                  />
                </>
              )}
              <ActionError error={failure} />
            </div>
          ) : null}
        </div>
      )}

      {draft ? (
        <ApprovalDrawer
          changes={changes}
          draft={draft}
          error={failure}
          isOpen={approvalOpen}
          isPending={busy === "decide"}
          onApprove={() =>
            void run(
              "decide",
              actions.approve,
              t("ops.words.publishedToast", { version: draft.version }),
            ).then((ok) => (ok ? setParam({ approval: null }) : null))
          }
          onClose={() => setParam({ approval: null })}
          onReject={(reason) =>
            void run("decide", () => actions.reject(reason)).then((ok) =>
              ok ? setParam({ approval: null }) : null,
            )
          }
        />
      ) : null}
      <OverridersDrawer
        academies={overriders.academies}
        error={overriders.error}
        isLoading={overriders.isPending}
        phrase={seeWhich}
        total={overriders.total}
        onClose={() => setSeeWhich(null)}
      />
      <LanguagesDrawer
        betaByDefault={eachLocale(isBetaByDefault)}
        isOpen={params.get("languages") === "1"}
        languages={languages}
        onClearRead={
          actions.clearRead
            ? async (l) => {
                await actions.clearRead!(l);
                toast.success(t("ops.words.clearedToast", { language: t(`ops.words.lang.${l}`) }));
              }
            : undefined
        }
        onClose={() => setParam({ languages: null })}
        onMarkRead={
          actions.markRead
            ? async (l, reader, day) => {
                await actions.markRead!(l, reader, day);
                toast.success(
                  t("ops.words.markedToast", { language: t(`ops.words.lang.${l}`), name: reader }),
                );
              }
            : undefined
        }
        onShowMissing={(l) =>
          setParam({
            group: "missing",
            missingIn: l,
            page: null,
            phrase: null,
          })
        }
        onShow={(l) =>
          setParam({
            langs:
              shownParam(
                l === "en" || shown.includes(l)
                  ? shown
                  : [...shown.slice(0, MAX_NEXT_TO_ENGLISH - 1), l],
              ) ?? null,
          })
        }
      />
      <ImportDialog
        key={importing ? `${importing.name}:${importing.lastModified}:${importing.size}` : "none"}
        file={importing}
        read={actions.readImport}
        apply={actions.applyImport}
        onClose={() => setImporting(null)}
      />
      <ReseedDialog
        error={reseeding ? failure : null}
        isOpen={reseeding}
        isPending={busy === "reseed"}
        preview={load.reseed}
        onClose={() => setReseeding(false)}
        onConfirm={() =>
          void (async () => {
            let version: number | null = null;
            const ok = await run("reseed", async () => {
              version = await actions.reseed();
            });
            if (!ok) return;
            setReseeding(false);
            toast.success(
              version === null
                ? t("ops.words.reseedUnchanged")
                : t("ops.words.reseedDone", { version }),
            );
          })()
        }
      />
      <RestoreDialog
        draftVersion={current.version}
        error={restoring ? failure : null}
        isPending={busy === "restore"}
        liveVersion={liveVersion}
        version={restoring}
        onClose={() => setRestoring(null)}
        onConfirm={(v) =>
          void run("restore", () => actions.restore(v.version)).then((ok) =>
            ok ? setRestoring(null) : null,
          )
        }
      />
    </div>
  );
}

const EMPTY_DRAFT: WordsDraft = {
  version: 0,
  status: "open",
  changes: 0,
  sentBy: null,
  sentAt: null,
  note: null,
  decidedBy: null,
  decidedAt: null,
  reason: null,
  sentByYou: false,
  canApprove: false,
  approverId: null,
  approverName: null,
};

/** Whether the words have a problem that stops a send (the domain's rules, as the server runs them). */
const hasBlocking = (row: WordRow, text: PerLocale<string>): boolean =>
  blockingOf(checksOf(row.key, row.kind, text, row.limits)).length > 0;

function omit(edits: Edits, key: string): Edits {
  const { [key]: _gone, ...rest } = edits;
  return rest;
}
