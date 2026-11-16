import type { OpsWordRowView, OpsWordsDraftView, OpsWordVersionView } from "@academorix/api";
import { isApiError, withIdempotencyKey } from "@academorix/api";
import {
  opsWebsiteKeys,
  useApi,
  useOpsApproveSiteWords,
  useOpsClearLanguageRead,
  useOpsEditSiteWord,
  useOpsRecordLanguageRead,
  useOpsRejectSiteWords,
  useOpsReseedSiteWords,
  useOpsRestoreSiteWords,
  useOpsRevertSiteWord,
  useOpsSiteWordApprovers,
  useOpsSiteWordLanguages,
  useOpsSiteWordOverriders,
  useOpsSiteWords,
  useOpsSiteWordsDraft,
  useOpsSiteWordsReseed,
  useOpsSiteWordVersions,
  useOpsSubmitSiteWords,
  useOpsWithdrawSiteWords,
  useSupportSession,
} from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { checksOf, blockingOf } from "./words-check";
import { planImport, readWordsFile } from "./words-import";
import { placesOf } from "./words-places";
import { eachLocale, WORD_LOCALES, type WordLocale } from "./words-text";
import {
  PAGE_SIZE,
  rangeOf,
  type WordChange,
  type WordFilter,
  type WordGroup,
  type WordApprover,
  type WordOverrider,
  languagesOf,
  type WordRow,
  type WordsActions,
  type WordsImportPlan,
  type WordsImportResult,
  type WordsDraft,
  type WordsPage,
  type WordsReseedPreview,
  type WordsVersion,
} from "./words-view";

/*
 * The Website words screen's data (Ops → Website → Words): the server's answers over the hooks of
 * `@academorix/api/react`, mapped into the shapes of `words-view.ts`. The server pages, searches
 * and filters the phrases; it names who sent a draft and whether the caller may approve it; this
 * file decides nothing about permission.
 */

const CHIPS: readonly WordGroup[] = ["button", "eyebrow", "sticky", "form", "email"];
export const groupOf = (kind: string): WordGroup =>
  (CHIPS as readonly string[]).includes(kind) ? (kind as WordGroup) : "other";

const each = eachLocale;

export function rowOf(r: OpsWordRowView): WordRow {
  const text = r.draft ?? r.live;
  return {
    key: r.key,
    kind: r.kind,
    group: groupOf(r.kind),
    text: each((l) => text[l] ?? ""),
    live: each((l) => r.live[l] ?? ""),
    limits: r.max,
    missing: r.missing,
    // The catalogue stores the place ids; a row from an older server has only the source files.
    usedIn: r.usedPlaces && r.usedPlaces.length > 0 ? [...r.usedPlaces] : placesOf(r.usedIn),
    overrides: r.overrides,
    edited: r.draft !== null,
  };
}

export function draftOf(d: OpsWordsDraftView): WordsDraft {
  return {
    version: d.version,
    status: d.status === "draft" ? "open" : d.status,
    changes: d.changes,
    sentBy: d.submittedName,
    sentAt: d.submittedAt,
    note: d.note,
    decidedBy: d.decidedName,
    decidedAt: d.decidedAt,
    reason: d.rejectReason,
    sentByYou: d.sentByYou,
    canApprove: d.canApprove,
    approverId: d.approverId,
    approverName: d.approverName,
  };
}

export function versionOf(v: OpsWordVersionView): WordsVersion {
  return {
    version: v.version,
    author: v.authorName,
    at: v.at,
    state: v.status !== "published" ? "draft" : v.live ? "live" : "older",
  };
}

export type WordsQuery = {
  search: string;
  filter: WordFilter;
  page: number;
  /** With the "missing" filter: only phrases lacking this language. */
  missingIn: WordLocale | null;
};

export type WordsLoad =
  | { status: "loading" }
  | { status: "error"; error: unknown; retry: () => void }
  | { status: "forbidden" }
  | {
      status: "ready";
      page: WordsPage;
      range: ReturnType<typeof rangeOf>;
      versions: readonly WordsVersion[];
      /** Every language of every phrase the draft changes, for the approval. */
      changes: readonly WordChange[];
      /** Phrases the draft has no words in some language for. */
      draftMissing: number;
      noteMax: number;
      /** Operators who can be asked to approve (the signed-in one left out). */
      approvers: readonly WordApprover[];
      /** What reseeding would add, change and keep; null while it is being read. */
      reseed: WordsReseedPreview | null;
      /** A page is loading in place of the last one. */
      isFetching: boolean;
      actions: WordsActions;
    };

/** Every phrase of the catalogue (live and draft), read in pages of 300. */
async function allRows(api: ReturnType<typeof useApi>): Promise<OpsWordRowView[]> {
  const rows: OpsWordRowView[] = [];
  for (let offset = 0; ; offset += 300) {
    const part = await api.opsSiteWords({ offset, limit: 300 });
    rows.push(...part.rows);
    if (rows.length >= part.total || part.rows.length === 0) break;
  }
  return rows;
}

/** A CSV cell: quoted, quotes doubled (the words hold commas and quotes). */
const cell = (s: string) => `"${s.replaceAll('"', '""')}"`;

export function useWordsLoad(q: WordsQuery): WordsLoad {
  const api = useApi();
  const qc = useQueryClient();
  const session = useSupportSession();
  const allowed = session.data?.capabilities?.includes("website_content") ?? false;
  const page = Math.max(1, q.page);
  const kind = q.filter === "all" || q.filter === "missing" ? undefined : q.filter;
  const words = useOpsSiteWords(
    {
      ...(q.search.trim() ? { q: q.search.trim() } : {}),
      ...(kind ? { kind } : {}),
      ...(q.filter === "missing" ? { missing: true } : {}),
      ...(q.filter === "missing" && q.missingIn ? { missingIn: q.missingIn } : {}),
      offset: (page - 1) * PAGE_SIZE,
      limit: PAGE_SIZE,
    },
    allowed,
  );
  const hasDraft = words.data?.draft != null;
  const diff = useOpsSiteWordsDraft(allowed && hasDraft);
  const versions = useOpsSiteWordVersions(allowed);

  const approvers = useOpsSiteWordApprovers(allowed);
  const reseedPreview = useOpsSiteWordsReseed(allowed);
  const reseed = useOpsReseedSiteWords();
  // The native reader's record per language (who read, the day); the server decides who may record.
  const reads = useOpsSiteWordLanguages(allowed);
  const markRead = useOpsRecordLanguageRead();
  const clearRead = useOpsClearLanguageRead();

  const edit = useOpsEditSiteWord();
  const revert = useOpsRevertSiteWord();
  const submit = useOpsSubmitSiteWords();
  const withdraw = useOpsWithdrawSiteWords();
  const approve = useOpsApproveSiteWords();
  const reject = useOpsRejectSiteWords();
  const restore = useOpsRestoreSiteWords();

  const actions: WordsActions = useMemo(
    () => ({
      saveText: async (key, text) => void (await edit.mutateAsync({ key, text })),
      backToLive: async (key) => void (await revert.mutateAsync({ key })),
      send: async (note, approverId) =>
        void (await submit.mutateAsync({
          ...(note ? { note } : {}),
          ...(approverId ? { approverId } : {}),
        })),
      reseed: async () => (await reseed.mutateAsync()).version,
      markRead: async (locale, readerName, readOn) =>
        void (await markRead.mutateAsync({ locale, readerName, readOn })),
      clearRead: async (locale) => void (await clearRead.mutateAsync({ locale })),
      withdraw: async () => void (await withdraw.mutateAsync()),
      approve: async () => void (await approve.mutateAsync()),
      reject: async (reason) => void (await reject.mutateAsync({ reason })),
      restore: async (version) => void (await restore.mutateAsync({ version })),
      exportWords: async () => {
        const rows = await allRows(api);
        const head = [
          "key",
          "kind",
          ...WORD_LOCALES.map((l) => `live_${l}`),
          ...WORD_LOCALES.map((l) => `draft_${l}`),
        ];
        const lines = [head.join(",")].concat(
          rows.map((r) =>
            [
              r.key,
              r.kind,
              ...WORD_LOCALES.map((l) => r.live[l] ?? ""),
              // The draft column is what the draft would publish: its words where it changes the
              // phrase, the live words elsewhere, so a file can go out and come back as it is.
              ...WORD_LOCALES.map((l) => (r.draft ?? r.live)[l] ?? ""),
            ]
              .map(cell)
              .join(","),
          ),
        );
        const url = URL.createObjectURL(new Blob([`﻿${lines.join("\n")}`], { type: "text/csv" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = "website-words.csv";
        a.click();
        URL.revokeObjectURL(url);
      },
      readImport: async (file) => {
        const read = readWordsFile(await file.text());
        if (!read.ok) return { ok: false, problem: read.problem };
        const rows = await allRows(api);
        const byKey = new Map(rows.map((r) => [r.key, r]));
        const current = new Map(rows.map((r) => [r.key, r.draft ?? r.live]));
        const planned = planImport(read.rows, current);
        const refused: WordsImportPlan["refused"][number][] = [];
        const change: WordsImportPlan["change"][number][] = [];
        for (const c of planned.change) {
          const row = byKey.get(c.key)!;
          const merged = each((l) => c.text[l] ?? (row.draft ?? row.live)[l] ?? "");
          // Only a problem in a language the file changes counts against the file.
          const bad = blockingOf(checksOf(row.key, row.kind, merged, row.max)).find(
            (p) => c.text[p.locale] !== undefined,
          );
          if (bad) refused.push({ key: c.key, problem: bad.problem, locale: bad.locale });
          else change.push(c);
        }
        return {
          ok: true,
          plan: {
            languages: read.languages,
            change,
            same: planned.same,
            unknown: planned.unknown,
            skipped: read.problems.length,
            refused,
          },
        };
      },
      applyImport: async (plan, onProgress) => {
        const failed: { key: string; message: string }[] = [];
        let done = 0;
        let changed = 0;
        const queue = [...plan.change];
        const worker = async () => {
          for (let c = queue.shift(); c; c = queue.shift()) {
            try {
              await api.opsEditSiteWord(withIdempotencyKey({ key: c.key, text: c.text }));
              changed++;
            } catch (e) {
              failed.push({ key: c.key, message: e instanceof Error ? e.message : String(e) });
            }
            onProgress?.(++done, plan.change.length);
          }
        };
        // A few at a time: the server stores each phrase on its own, and the lists refresh once at the end.
        await Promise.all([worker(), worker(), worker(), worker()]);
        await qc.invalidateQueries({ queryKey: opsWebsiteKeys.all });
        const result: WordsImportResult = { changed, failed };
        return result;
      },
    }),
    // The mutation objects are stable enough: `mutateAsync` identities do not change per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, qc],
  );

  if (session.isPending) return { status: "loading" };
  if (!allowed || (words.isError && isApiError(words.error, "not_found")))
    return { status: "forbidden" };
  if (words.isPending || versions.isPending) return { status: "loading" };
  if (words.isError)
    return { status: "error", error: words.error, retry: () => void words.refetch() };
  if (versions.isError)
    return { status: "error", error: versions.error, retry: () => void versions.refetch() };

  const d = words.data;
  const counts = {
    all: d.counts.all,
    missing: d.counts.missing,
    byGroup: {
      button: d.counts.button,
      eyebrow: d.counts.eyebrow,
      sticky: d.counts.sticky,
      form: d.counts.form,
      email: d.counts.email,
      other: d.counts.other,
    },
  };
  return {
    status: "ready",
    page: {
      rows: d.rows.map(rowOf),
      total: d.total,
      counts,
      draft: d.draft ? draftOf(d.draft) : null,
      liveVersion: d.liveVersion,
      languages: languagesOf(
        d.counts.missingByLocale ?? {},
        Object.fromEntries(
          (reads.data?.languages ?? []).flatMap((l) =>
            l.read ? [[l.locale, l.read] as const] : [],
          ),
        ),
      ),
    },
    range: rangeOf(d.total, page),
    versions: versions.data.versions.map(versionOf),
    changes:
      diff.data?.changes.flatMap((c) =>
        c.locales.map((l) => ({
          key: c.key,
          locale: l.locale,
          live: l.live ?? "",
          draft: l.draft,
        })),
      ) ?? [],
    draftMissing: diff.data?.missing ?? 0,
    noteMax: 500,
    approvers: (approvers.data?.operators ?? []).map((o) => ({ id: o.userId, name: o.name })),
    reseed: reseedPreview.data ?? null,
    isFetching: words.isFetching,
    actions,
  };
}

/** The academies that write their own words for one phrase (read when its drawer opens). */
export function useOverriders(key: string | null): {
  isPending: boolean;
  error: unknown;
  total: number;
  academies: readonly WordOverrider[];
} {
  const q = useOpsSiteWordOverriders(key);
  return {
    isPending: key !== null && q.isPending,
    error: q.isError ? q.error : null,
    total: q.data?.total ?? 0,
    academies: (q.data?.academies ?? []).map((a) => ({
      id: a.id,
      name: a.name,
      locales: a.locales,
    })),
  };
}
