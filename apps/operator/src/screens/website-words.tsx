import {
  ArrowDownToLine,
  ArrowRotateRight,
  CircleExclamation,
  Clock,
  Ellipsis,
  Pencil,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Chip, Dropdown, Label, toast } from "@heroui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import {
  ApprovalDrawer,
  OverridersDrawer,
  ReseedDialog,
  RestoreDialog,
} from "@/components/website/words-dialogs";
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
import { useI18n } from "@/lib/i18n";
import { blockingOf, checksOf } from "@/lib/words-check";
import { WORD_LOCALES, type WordLocale } from "@/lib/words-text";
import { useOverriders, useWordsLoad, type WordsLoad } from "@/lib/words-data";
import {
  canSend,
  WORD_GROUPS,
  type PerLocale,
  type WordFilter,
  type WordRow,
  type WordsDraft,
  type WordsVersion,
} from "@/lib/words-view";
import { ActionError, Empty, PageHeader } from "@/ui";

/*
 * Ops → Website → Words (boards OpsWordCatalogue and its light twin): the platform's catalogue of
 * the words academy websites and widgets say. Search and filter, one phrase in English, Arabic
 * and Russian side by side, versions, the draft against live, and "Send for approval": a publish
 * needs a second operator, so the author waits, and the other operator approves or rejects with a
 * reason. The list of phrases is fixed by the platform; operators edit words, never the list.
 * Address: `?group=` the filter, `?phrase=` the open phrase, `?page=`, `?approval=1` the drawer.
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
  const load = useWordsLoad({ search: searched, filter, page });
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
  return <WordsReady filter={filter} load={load} search={search} setSearch={setSearch} />;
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
  search,
  setSearch,
}: {
  load: Ready;
  filter: WordFilter;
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
          <Dropdown>
            <Button isIconOnly aria-label={t("ops.words.moreWords")} size="sm" variant="ghost">
              <Ellipsis aria-hidden className="size-4" />
            </Button>
            <Dropdown.Popover placement="bottom end">
              <Dropdown.Menu aria-label={t("ops.words.moreWords")}>
                <Dropdown.Item
                  id="reseed"
                  textValue={t("ops.words.reseed")}
                  onAction={() => {
                    setFailure(null);
                    setReseeding(true);
                  }}
                >
                  <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
                  <Label>{t("ops.words.reseed")}</Label>
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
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
        <span>
          <PillSwitch
            isSelected={filter === "missing"}
            onChange={(on) => setParam({ group: on ? "missing" : null, page: null })}
          >
            <TriangleExclamation aria-hidden className="size-3.5" />
            {t("ops.words.filter.missing", { count: format.number(counts.missing) })}
          </PillSwitch>
        </span>
      </div>

      {rows.length === 0 ? (
        <section className="space-y-3 rounded-surface border border-separator bg-surface p-4">
          <p className="text-sm text-muted">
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
                setParam({ group: null, page: null });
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
                locked={locked}
                missingTotal={draftMissing}
                row={selected}
                text={textFor(selected)}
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
                <VersionsCard canRestore={!locked} versions={versions} onRestore={setRestoring} />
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
