import {
  SITE_WORD_LOCALES,
  blockingWordProblem,
  checkPlatformWord,
  isSiteWordKey,
  missingLocales,
  overridablePhrase,
  type SiteWordCheck,
  type SiteWordGroup,
  type SiteWordKind,
  type SiteWordLocale,
  type SiteWordPlace,
  type SiteWordUsedPlace,
  type SiteWordText,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { purgeWordsCache } from "../services/site-purge.service";
import { wordsMemo } from "../functions/site-words-cache.function";
import { getOrm } from "../../../database/orm";
import {
  anyOperator,
  opsGuard,
  rosterAdmins,
  trailWebsiteAction,
  websiteApprovers,
  websiteOperator,
  type WebsiteOperator,
} from "../services/site-ops-auth.service";
import {
  ensureCatalogue,
  forgetLiveCatalogue,
  liveCatalogue,
  liveVersion,
  replayVersions,
  reseedCatalogue,
  reseedPreview,
  type WordMeta,
} from "../services/site-words-store.service";

/*
 * The word catalogue in Ops (sites revamp wave 3g; board OpsWordCatalogue). Operators with the
 * `website_content` capability edit the words of the fixed list of phrases, never the list:
 *
 *   GET  /marketing/ops/site-words                   the phrases (search, chips, count of academies
 *                                                    that reword each), the open draft
 *   GET  /marketing/ops/site-words/draft             the draft against live: every changed phrase
 *   GET  /marketing/ops/site-words/versions          the versions, newest first
 *   PUT  /marketing/ops/site-words/draft             one phrase's words in the draft
 *   POST /marketing/ops/site-words/draft/revert      one phrase back to live in the draft
 *   POST /marketing/ops/site-words/draft/discard     drop the whole draft
 *   POST /marketing/ops/site-words/draft/submit      send it for approval (limits, placeholders)
 *   POST /marketing/ops/site-words/draft/withdraw    take it back from the approver
 *   POST /marketing/ops/site-words/draft/approve     a DIFFERENT operator approves: the version is
 *                                                    live for every academy at once (step-up)
 *   POST /marketing/ops/site-words/draft/reject      a reason (10 to 500 characters); the draft opens again
 *   POST /marketing/ops/site-words/versions/restore  an older version as the new draft
 *
 * One open draft exists at a time (a set of changed phrases). While it waits for approval it is
 * locked. The author cannot approve their own change: the check is on who SENT it. Academies that
 * reword a phrase keep their own words. Every step is in the operator trail (phrase counts and
 * version numbers, never a text).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

type Status = "draft" | "waiting" | "rejected" | "published";

interface VersionRow {
  version: string | number;
  status: Status;
  author_id: string | null;
  author_name: string;
  submitted_by: string | null;
  submitted_name: string | null;
  note: string | null;
  changes: Record<string, SiteWordText>;
  restored_from: string | number | null;
  created_at: Date;
  updated_at: Date;
  submitted_at: Date | null;
  decided_by: string | null;
  decided_name: string | null;
  decided_at: Date | null;
  reject_reason: string | null;
  published_at: Date | null;
  approver_id: string | null;
  approver_name: string | null;
}

const VERSION_COLUMNS = `version, status, author_id, author_name,
  submitted_by, submitted_name, note, changes, restored_from, created_at,
  updated_at, submitted_at, decided_by, decided_name, decided_at,
  reject_reason, published_at, approver_id, approver_name`;

const OPEN = `status IN ('draft','waiting','rejected')`;

async function openDraft(em: EntityManager, lock = false): Promise<VersionRow | null> {
  const [r] = await em.execute<VersionRow[]>(
    `SELECT ${VERSION_COLUMNS} FROM site_word_versions WHERE ${OPEN} ${lock ? "FOR UPDATE" : ""}`,
  );
  return r ?? null;
}

/**
 * The four-eyes rule read in front of the idempotency helper (issue register C-37: authorise
 * before it, so a replay never skips the check). The same rule is applied again under the draft's
 * lock where the decision is written, which is the one that settles a race.
 */
async function requireMayDecide(op: WebsiteOperator, own: string): Promise<void> {
  const v = await withGlobal(await getOrm(), (em) => openDraft(em));
  if (!v || v.status !== "waiting") return;
  if (v.submitted_by === op.userId) throw coded.permissionDenied("marketing_words_own_change", own);
  if (v.approver_id !== null && v.approver_id !== op.userId)
    throw coded.permissionDenied(
      "marketing_words_not_your_approval",
      "this change was sent to another operator to approve",
    );
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

/** A new version of the catalogue is live: this process drops its composed words, every site's edge copy expires. */
async function wordsPublished(): Promise<void> {
  forgetLiveCatalogue();
  wordsMemo.clear();
  await purgeWordsCache();
}

// --- views ----------------------------------------------------------------------------------------------------

export interface OpsWordRow {
  key: string;
  kind: SiteWordKind;
  area: string;
  usedIn: string[];
  /** The editor's group and places when academies may reword the phrase; else null / empty. */
  group: SiteWordGroup | null;
  places: SiteWordPlace[];
  /**
   * The place ids the catalogue stores for the phrase ("trial", "sticky", "email": the board's "Used
   * in" says "Trial booking", "Sticky bar"), a phrase's own finer places first, then those of its
   * source files. `usedIn` keeps the files.
   */
  usedPlaces: SiteWordUsedPlace[];
  overridable: boolean;
  max: Record<SiteWordLocale, number>;
  live: SiteWordText;
  /** The draft's words (live where the draft changes nothing); null when the draft does not touch it. */
  draft: SiteWordText | null;
  /** The languages that still lack their words, in the draft when it touches the phrase, else live. */
  missing: SiteWordLocale[];
  problems: SiteWordCheck[];
  /** How many academies reword this phrase ("3 academies override this"). */
  overrides: number;
}

export interface OpsDraftView {
  version: number;
  status: "draft" | "waiting" | "rejected";
  authorName: string;
  submittedName: string | null;
  submittedAt: string | null;
  decidedName: string | null;
  decidedAt: string | null;
  rejectReason: string | null;
  note: string | null;
  restoredFrom: number | null;
  /** How many phrases the draft changes. */
  changes: number;
  /** The caller sent it, so cannot approve it. */
  sentByYou: boolean;
  /** Waiting, the caller is not who sent it, and (when an approver was asked) is that operator. */
  canApprove: boolean;
  /** The operator asked to approve it, or null when any other operator may. */
  approverId: string | null;
  approverName: string | null;
}

export interface OpsWordCounts {
  all: number;
  button: number;
  eyebrow: number;
  sticky: number;
  form: number;
  email: number;
  other: number;
  /** Phrases missing in any language of the fifteen. */
  missing: number;
  /** Phrases missing in each language (the language chooser's counts). */
  missingByLocale: Record<SiteWordLocale, number>;
  changed: number;
}

export interface OpsWordsView {
  rows: OpsWordRow[];
  /** Phrases matching the filters (before the page). */
  total: number;
  counts: OpsWordCounts;
  draft: OpsDraftView | null;
  liveVersion: number;
}

const draftView = (v: VersionRow, me: WebsiteOperator): OpsDraftView => ({
  version: Number(v.version),
  status: v.status as "draft" | "waiting" | "rejected",
  authorName: v.author_name,
  submittedName: v.submitted_name,
  submittedAt: iso(v.submitted_at),
  decidedName: v.decided_name,
  decidedAt: iso(v.decided_at),
  rejectReason: v.reject_reason,
  note: v.note,
  restoredFrom: v.restored_from === null ? null : Number(v.restored_from),
  changes: Object.keys(v.changes).length,
  sentByYou: v.submitted_by === me.userId,
  canApprove:
    v.status === "waiting" &&
    v.submitted_by !== me.userId &&
    (v.approver_id === null || v.approver_id === me.userId),
  approverId: v.approver_id,
  approverName: v.approver_name,
});

/** Academies that reword each phrase (the one cross-academy read: counts only). */
async function overrideCounts(): Promise<Map<string, number>> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute(`SELECT set_config('app.bypass_rls', 'on', true)`);
    const rows = await em.execute<{ key: string; n: number }[]>(
      `SELECT key, count(DISTINCT tenant_id)::int AS n FROM site_word_overrides
        WHERE text IS NOT NULL OR live_text IS NOT NULL GROUP BY key`,
    );
    return new Map(rows.map((r) => [r.key, r.n]));
  });
}

/** A phrase's words with the draft's changes over them (pure). */
export const withDraft = (live: SiteWordText, change: SiteWordText | undefined): SiteWordText => ({
  ...live,
  ...change,
});

function rowOf(
  meta: WordMeta,
  live: SiteWordText,
  change: SiteWordText | undefined,
  overrides: number,
): OpsWordRow {
  const fixed = overridablePhrase(meta.key);
  const text = withDraft(live, change);
  return {
    key: meta.key,
    kind: meta.kind,
    area: meta.area,
    usedIn: meta.usedIn,
    group: fixed?.group ?? null,
    places: fixed ? [...fixed.places] : [],
    usedPlaces: meta.places,
    overridable: !!fixed,
    max: meta.max,
    live,
    draft: change ? text : null,
    missing: missingLocales(meta.key, text),
    problems: change ? checkPlatformWord(meta.key, meta.kind, text, meta.max) : [],
    overrides,
  };
}

const KIND_CHIPS = ["button", "eyebrow", "sticky", "form", "email"] as const;

export const opsSiteWords = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/ops/site-words" },
  async (req: {
    q?: Query<string>;
    kind?: Query<string>;
    missing?: Query<boolean>;
    /** Only phrases that lack their words in this language (one of the fifteen codes). */
    missingIn?: Query<string>;
    changed?: Query<boolean>;
    offset?: Query<number>;
    limit?: Query<number>;
  }): Promise<OpsWordsView> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      const catalogue = await liveCatalogue();
      const [draft, counts] = await Promise.all([
        withGlobal(await getOrm(), (em) => openDraft(em)),
        overrideCounts(),
      ]);
      const changes = draft?.changes ?? {};
      const q = (req.q ?? "").trim().toLowerCase().slice(0, 100);
      const all = [...catalogue.meta.values()]
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((m) => rowOf(m, catalogue.words[m.key] ?? {}, changes[m.key], counts.get(m.key) ?? 0));
      const chip = {
        all: all.length,
        button: 0,
        eyebrow: 0,
        sticky: 0,
        form: 0,
        email: 0,
        other: 0,
        missing: all.filter((r) => r.missing.length).length,
        missingByLocale: Object.fromEntries(
          SITE_WORD_LOCALES.map((l) => [l, all.filter((r) => r.missing.includes(l)).length]),
        ) as Record<SiteWordLocale, number>,
        changed: all.filter((r) => r.draft).length,
      };
      const wantLocale = SITE_WORD_LOCALES.find((l) => l === req.missingIn);
      for (const r of all)
        if ((KIND_CHIPS as readonly string[]).includes(r.kind))
          chip[r.kind as (typeof KIND_CHIPS)[number]] += 1;
        else chip.other += 1;
      const wantKind = req.kind ?? "";
      const filtered = all.filter((r) => {
        if (
          wantKind === "other"
            ? (KIND_CHIPS as readonly string[]).includes(r.kind)
            : wantKind && r.kind !== wantKind
        )
          return false;
        if (req.missing === true && !r.missing.length) return false;
        if (wantLocale && !r.missing.includes(wantLocale)) return false;
        if (req.changed === true && !r.draft) return false;
        if (!q) return true;
        const hay = `${r.key} ${SITE_WORD_LOCALES.map((l) => (r.draft ?? r.live)[l] ?? "").join(" ")}`;
        return hay.toLowerCase().includes(q);
      });
      const offset = Math.max(0, Math.floor(Number(req.offset ?? 0)) || 0);
      const limit = Math.min(300, Math.max(1, Math.floor(Number(req.limit ?? 100)) || 100));
      return {
        rows: filtered.slice(offset, offset + limit),
        total: filtered.length,
        counts: chip,
        draft: draft ? draftView(draft, op) : null,
        liveVersion: catalogue.version,
      };
    }),
);

export interface OpsDraftChange {
  key: string;
  kind: SiteWordKind;
  /** The languages the draft changes, with live and draft side by side. */
  locales: { locale: SiteWordLocale; live: string | null; draft: string }[];
  problems: SiteWordCheck[];
  overrides: number;
}

export interface OpsDraftDiff {
  draft: OpsDraftView | null;
  changes: OpsDraftChange[];
  /** Phrases the draft lacks a language for (the warning, never a block). */
  missing: number;
  /** True when sending is blocked until a problem is fixed. */
  blocked: boolean;
}

async function diffOf(op: WebsiteOperator): Promise<OpsDraftDiff> {
  const catalogue = await liveCatalogue();
  const draft = await withGlobal(await getOrm(), (em) => openDraft(em));
  if (!draft) return { draft: null, changes: [], missing: 0, blocked: false };
  const counts = await overrideCounts();
  const changes: OpsDraftChange[] = [];
  for (const [key, change] of Object.entries(draft.changes).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const meta = catalogue.meta.get(key);
    if (!meta) continue;
    const live = catalogue.words[key] ?? {};
    changes.push({
      key,
      kind: meta.kind,
      locales: SITE_WORD_LOCALES.flatMap((l) =>
        change[l] === undefined ? [] : [{ locale: l, live: live[l] ?? null, draft: change[l]! }],
      ),
      problems: checkPlatformWord(key, meta.kind, withDraft(live, change), meta.max),
      overrides: counts.get(key) ?? 0,
    });
  }
  const problems = changes.flatMap((c) => c.problems);
  return {
    draft: draftView(draft, op),
    changes,
    missing: changes.filter((c) => c.problems.some((p) => p.problem === "empty")).length,
    blocked: problems.some(blockingWordProblem),
  };
}

export const opsSiteWordsDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/ops/site-words/draft",
  },
  async (): Promise<OpsDraftDiff> => opsGuard(async () => diffOf(await websiteOperator())),
);

export interface OpsWordVersionView {
  version: number;
  status: Status;
  authorName: string;
  submittedName: string | null;
  decidedName: string | null;
  at: string;
  changes: number;
  restoredFrom: number | null;
  /** The most recently published version. */
  live: boolean;
  rejectReason: string | null;
}

export const opsSiteWordVersions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/ops/site-words/versions",
  },
  async (): Promise<{ versions: OpsWordVersionView[] }> =>
    opsGuard(async () => {
      await websiteOperator();
      await ensureCatalogue();
      const { rows, liveV } = await withGlobal(await getOrm(), async (em) => ({
        rows: await em.execute<VersionRow[]>(
          `SELECT ${VERSION_COLUMNS} FROM site_word_versions ORDER BY version DESC LIMIT 60`,
        ),
        liveV: await liveVersion(em),
      }));
      return {
        versions: rows.map((r) => ({
          version: Number(r.version),
          status: r.status,
          authorName: r.author_name,
          submittedName: r.submitted_name,
          decidedName: r.decided_name,
          at: new Date(r.published_at ?? r.updated_at).toISOString(),
          changes: Object.keys(r.changes).length,
          restoredFrom: r.restored_from === null ? null : Number(r.restored_from),
          live: r.status === "published" && Number(r.version) === liveV,
          rejectReason: r.reject_reason,
        })),
      };
    }),
);

// --- the draft ----------------------------------------------------------------------------------------------------

const TEXT_MAX = 3000;

export interface EditWordRequest extends Idem {
  key: string;
  /** The languages to change; a language not named is left as it is in the draft. */
  text: SiteWordText;
}

async function startDraft(
  em: EntityManager,
  op: WebsiteOperator,
  changes: Record<string, SiteWordText>,
  restoredFrom: number | null,
): Promise<VersionRow> {
  const [r] = await em.execute<VersionRow[]>(
    `INSERT INTO site_word_versions (status, author_id, author_name, changes, restored_from, created_at, updated_at)
     VALUES ('draft', ?, ?, ?::jsonb, ?, now(), now()) RETURNING ${VERSION_COLUMNS}`,
    [op.userId, op.name, JSON.stringify(changes), restoredFrom],
  );
  return r!;
}

async function saveChanges(
  em: EntityManager,
  v: VersionRow,
  changes: Record<string, SiteWordText>,
): Promise<void> {
  await em.execute(
    `UPDATE site_word_versions SET changes = ?::jsonb, status = 'draft', reject_reason = NULL,
            decided_by = NULL, decided_name = NULL, decided_at = NULL, approver_id = NULL,
            approver_name = NULL, updated_at = now()
      WHERE version = ?`,
    [JSON.stringify(changes), v.version],
  );
}

const lockedError = () =>
  coded.failedPrecondition(
    "marketing_words_draft_locked",
    "the draft is waiting for approval: withdraw it to keep editing",
  );

export const opsEditSiteWord = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/ops/site-words/draft",
  },
  async (req: EditWordRequest): Promise<{ row: OpsWordRow; draft: OpsDraftView }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      if (!isSiteWordKey(req.key))
        throw coded.notFound("marketing_words_phrase_not_found", "no such phrase");
      const given = req.text ?? {};
      for (const l of SITE_WORD_LOCALES) {
        const v = given[l];
        if (v !== undefined && (typeof v !== "string" || v.length > TEXT_MAX))
          throw coded.invalidArgument("marketing_words_text_invalid", "these words are not text");
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsEditSiteWord",
          key: req.idempotencyKey,
        },
        async () => {
          const catalogue = await liveCatalogue();
          const meta = catalogue.meta.get(req.key);
          if (!meta) throw coded.notFound("marketing_words_phrase_not_found", "no such phrase");
          const live = catalogue.words[req.key] ?? {};
          const out = await withGlobal(await getOrm(), async (em) => {
            await em.execute(
              `SELECT pg_advisory_xact_lock(hashtext('marketing.site_words.draft'))`,
            );
            let v = await openDraft(em, true);
            if (v?.status === "waiting") throw lockedError();
            const changes = { ...v?.changes };
            const mine: SiteWordText = { ...changes[req.key] };
            for (const l of SITE_WORD_LOCALES) {
              const t = given[l];
              if (t === undefined) continue;
              // The same as live is no change; "" stays so the draft shows the language as cleared.
              if (t.trim() === (live[l] ?? "")) delete mine[l];
              else mine[l] = t.trim();
            }
            if (Object.keys(mine).length) changes[req.key] = mine;
            else delete changes[req.key];
            if (!v) v = await startDraft(em, op, changes, null);
            else await saveChanges(em, v, changes);
            v = (await openDraft(em))!;
            return v;
          });
          return {
            row: rowOf(
              meta,
              live,
              out.changes[req.key],
              (await overrideCounts()).get(req.key) ?? 0,
            ),
            draft: draftView(out, op),
          };
        },
      );
    }),
);

export const opsRevertSiteWord = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-words/draft/revert",
  },
  async (req: Idem & { key: string }): Promise<{ draft: OpsDraftView | null }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsRevertSiteWord",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withGlobal(await getOrm(), async (em) => {
            const v = await openDraft(em, true);
            if (!v) return null;
            if (v.status === "waiting") throw lockedError();
            const changes = { ...v.changes };
            delete changes[req.key];
            await saveChanges(em, v, changes);
            return openDraft(em);
          });
          return { draft: out ? draftView(out, op) : null };
        },
      );
    }),
);

export const opsDiscardSiteWords = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-words/draft/discard",
  },
  async (req: Idem): Promise<{ discarded: boolean }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsDiscardSiteWords",
          key: req.idempotencyKey,
        },
        async () => {
          const gone = await withGlobal(await getOrm(), async (em) => {
            const v = await openDraft(em, true);
            if (!v) return null;
            if (v.status === "waiting") throw lockedError();
            await em.execute(`DELETE FROM site_word_versions WHERE version = ?`, [v.version]);
            return Number(v.version);
          });
          if (gone !== null)
            await trailWebsiteAction(op, "site_words.discarded", `draft version ${gone} discarded`);
          return { discarded: gone !== null };
        },
      );
    }),
);

export const opsSubmitSiteWords = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-words/draft/submit",
  },
  async (req: Idem & { note?: string; approverId?: string }): Promise<{ draft: OpsDraftView }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      const note = (req.note ?? "").trim().slice(0, 500) || null;
      // Asking a named operator: they must be on the roster with `website_content` and not the caller.
      let approver: { userId: string; name: string } | null = null;
      if (req.approverId !== undefined && req.approverId !== "") {
        approver = (await websiteApprovers(op)).find((o) => o.userId === req.approverId) ?? null;
        if (!approver)
          throw coded.invalidArgument(
            "marketing_words_approver_invalid",
            "that operator cannot approve website words: choose another",
          );
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsSubmitSiteWords",
          key: req.idempotencyKey,
        },
        async () => {
          const diff = await diffOf(op);
          if (!diff.draft)
            throw coded.failedPrecondition("marketing_words_no_draft", "there is no draft");
          if (diff.draft.status === "waiting") throw lockedError();
          if (!diff.changes.length)
            throw coded.failedPrecondition(
              "marketing_words_nothing_to_send",
              "the draft changes nothing",
            );
          if (diff.blocked)
            throw coded.failedPrecondition(
              "marketing_words_problems",
              "fix the phrases marked as problems before sending",
            );
          const out = await withGlobal(await getOrm(), async (em) => {
            await em.execute(
              `UPDATE site_word_versions
                  SET status = 'waiting', submitted_by = ?, submitted_name = ?, submitted_at = now(),
                      note = ?, reject_reason = NULL, decided_by = NULL, decided_name = NULL,
                      decided_at = NULL, approver_id = ?, approver_name = ?, updated_at = now()
                WHERE ${OPEN} AND version = ?`,
              [
                op.userId,
                op.name,
                note,
                approver?.userId ?? null,
                approver?.name ?? null,
                diff.draft!.version,
              ],
            );
            return (await openDraft(em))!;
          });
          await trailWebsiteAction(
            op,
            "site_words.submitted",
            `draft version ${diff.draft.version} sent for approval: ${diff.changes.length} phrases${approver ? ", an operator was asked" : ""}`,
          );
          return { draft: draftView(out, op) };
        },
      );
    }),
);

export const opsWithdrawSiteWords = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-words/draft/withdraw",
  },
  async (req: Idem): Promise<{ draft: OpsDraftView }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsWithdrawSiteWords",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withGlobal(await getOrm(), async (em) => {
            const v = await openDraft(em, true);
            if (!v || v.status !== "waiting")
              throw coded.failedPrecondition("marketing_words_not_waiting", "nothing is waiting");
            await em.execute(
              `UPDATE site_word_versions SET status = 'draft', submitted_by = NULL, submitted_name = NULL,
                      submitted_at = NULL, approver_id = NULL, approver_name = NULL, updated_at = now()
               WHERE version = ?`,
              [v.version],
            );
            return (await openDraft(em))!;
          });
          await trailWebsiteAction(
            op,
            "site_words.withdrawn",
            `draft version ${out.version} withdrawn`,
          );
          return { draft: draftView(out, op) };
        },
      );
    }),
);

export const opsApproveSiteWords = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-words/draft/approve",
  },
  async (req: Idem): Promise<{ version: number; phrases: number }> =>
    opsGuard(async () => {
      const op = await websiteOperator({ stepUp: true });
      await requireMayDecide(op, "you cannot approve your own change: ask another operator");
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsApproveSiteWords",
          key: req.idempotencyKey,
        },
        async () => {
          const catalogue = await liveCatalogue();
          const result = await withGlobal(await getOrm(), async (em) => {
            await em.execute(
              `SELECT pg_advisory_xact_lock(hashtext('marketing.site_words.draft'))`,
            );
            const v = await openDraft(em, true);
            if (!v || v.status !== "waiting")
              throw coded.failedPrecondition(
                "marketing_words_not_waiting",
                "nothing is waiting for approval",
              );
            if (v.submitted_by === op.userId)
              throw coded.permissionDenied(
                "marketing_words_own_change",
                "you cannot approve your own change: ask another operator",
              );
            if (v.approver_id !== null && v.approver_id !== op.userId)
              throw coded.permissionDenied(
                "marketing_words_not_your_approval",
                "this change was sent to another operator to approve",
              );
            // The draft is checked again against the words now live: another version may have moved them.
            for (const [key, change] of Object.entries(v.changes)) {
              const meta = catalogue.meta.get(key);
              if (!meta) continue;
              const bad = checkPlatformWord(
                key,
                meta.kind,
                withDraft(catalogue.words[key] ?? {}, change),
                meta.max,
              ).filter(blockingWordProblem);
              if (bad.length)
                throw coded.failedPrecondition(
                  "marketing_words_problems",
                  "a phrase no longer passes its checks: send the draft back",
                );
            }
            for (const [key, change] of Object.entries(v.changes)) {
              // A phrase the seed has since retired is no longer in the catalogue: its change is dropped.
              if (!catalogue.meta.has(key)) continue;
              for (const l of SITE_WORD_LOCALES) {
                const t = change[l];
                if (t === undefined) continue;
                if (t === "")
                  await em.execute(`DELETE FROM site_words WHERE key = ? AND locale = ?`, [key, l]);
                else
                  await em.execute(
                    `INSERT INTO site_words (key, locale, text, version) VALUES (?, ?, ?, ?)
                     ON CONFLICT (key, locale) DO UPDATE SET text = EXCLUDED.text, version = EXCLUDED.version`,
                    [key, l, t, v.version],
                  );
              }
            }
            await em.execute(
              `UPDATE site_word_versions SET status = 'published', decided_by = ?, decided_name = ?,
                      decided_at = now(), published_at = now(), updated_at = now() WHERE version = ?`,
              [op.userId, op.name, v.version],
            );
            return { version: Number(v.version), phrases: Object.keys(v.changes).length };
          });
          await wordsPublished();
          await trailWebsiteAction(
            op,
            "site_words.approved",
            `version ${result.version} approved and live: ${result.phrases} phrases`,
          );
          return result;
        },
      );
    }),
);

export const opsRejectSiteWords = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-words/draft/reject",
  },
  async (req: Idem & { reason: string }): Promise<{ draft: OpsDraftView }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      const reason = (req.reason ?? "").trim();
      if (reason.length < 10 || reason.length > 500)
        throw coded.invalidArgument(
          "marketing_words_reason_required",
          "say what to fix in 10 to 500 characters",
        );
      await requireMayDecide(op, "you cannot decide your own change: withdraw it instead");
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsRejectSiteWords",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withGlobal(await getOrm(), async (em) => {
            const v = await openDraft(em, true);
            if (!v || v.status !== "waiting")
              throw coded.failedPrecondition("marketing_words_not_waiting", "nothing is waiting");
            if (v.submitted_by === op.userId)
              throw coded.permissionDenied(
                "marketing_words_own_change",
                "you cannot decide your own change: withdraw it instead",
              );
            if (v.approver_id !== null && v.approver_id !== op.userId)
              throw coded.permissionDenied(
                "marketing_words_not_your_approval",
                "this change was sent to another operator to approve",
              );
            await em.execute(
              `UPDATE site_word_versions SET status = 'rejected', reject_reason = ?, decided_by = ?,
                      decided_name = ?, decided_at = now(), updated_at = now() WHERE version = ?`,
              [reason, op.userId, op.name, v.version],
            );
            return (await openDraft(em))!;
          });
          await trailWebsiteAction(
            op,
            "site_words.rejected",
            `draft version ${out.version} rejected`,
          );
          return { draft: draftView(out, op) };
        },
      );
    }),
);

export const opsRestoreSiteWords = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-words/versions/restore",
  },
  async (req: Idem & { version: number }): Promise<{ draft: OpsDraftView }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsRestoreSiteWords",
          key: req.idempotencyKey,
        },
        async () => {
          const catalogue = await liveCatalogue();
          const out = await withGlobal(await getOrm(), async (em) => {
            await em.execute(
              `SELECT pg_advisory_xact_lock(hashtext('marketing.site_words.draft'))`,
            );
            const published = await em.execute<
              {
                version: string | number;
                published_at: Date | string | null;
                changes: Record<string, SiteWordText>;
              }[]
            >(
              `SELECT version, published_at, changes FROM site_word_versions WHERE status = 'published'`,
            );
            const target = Number(req.version);
            if (!published.some((p) => Number(p.version) === target))
              throw coded.notFound(
                "marketing_words_version_not_found",
                "no such published version",
              );
            const old = replayVersions(
              published.map((p) => ({
                version: Number(p.version),
                publishedAt: p.published_at,
                changes: p.changes,
              })),
              target,
            );
            const open = await openDraft(em, true);
            if (open?.status === "waiting") throw lockedError();
            if (open)
              await em.execute(`DELETE FROM site_word_versions WHERE version = ?`, [open.version]);
            // The draft changes every phrase whose live words differ from the old version's.
            const changes: Record<string, SiteWordText> = {};
            for (const [key, live] of Object.entries(catalogue.words)) {
              const before = old[key];
              if (!before) continue;
              const diff: SiteWordText = {};
              for (const l of SITE_WORD_LOCALES)
                if (before[l] !== undefined && before[l] !== live[l]) diff[l] = before[l]!;
              if (Object.keys(diff).length) changes[key] = diff;
            }
            await startDraft(em, op, changes, target);
            return (await openDraft(em))!;
          });
          await trailWebsiteAction(
            op,
            "site_words.restored",
            `version ${req.version} restored as draft version ${out.version}`,
          );
          return { draft: draftView(out, op) };
        },
      );
    }),
);

// --- who may approve, who rewords, the seed -------------------------------------------------------------------------

export const opsSiteWordApprovers = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/ops/site-words/approvers",
  },
  async (): Promise<{ operators: { userId: string; name: string }[] }> =>
    opsGuard(async () => ({ operators: await websiteApprovers(await websiteOperator()) })),
);

export interface OpsWordOverrider {
  /** `ten_…` */
  id: string;
  name: string;
  /** The languages in which it has its own words. */
  locales: SiteWordLocale[];
}

export interface OpsWordOverridersView {
  key: string;
  /** All academies that reword it; `academies` lists at most `OVERRIDER_LIST` of them, by name. */
  total: number;
  academies: OpsWordOverrider[];
}

const OVERRIDER_LIST = 100;

/** The academies that reword a phrase, by name (an operator's read: names only, never their words). */
export const opsSiteWordOverriders = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/ops/site-words/overriders",
  },
  async (req: { key: Query<string> }): Promise<OpsWordOverridersView> =>
    opsGuard(async () => {
      await websiteOperator();
      if (!isSiteWordKey(req.key) || !(await liveCatalogue()).meta.has(req.key))
        throw coded.notFound("marketing_words_phrase_not_found", "no such phrase");
      const rows = await withGlobal(await getOrm(), async (em) => {
        await em.execute(`SELECT set_config('app.bypass_rls', 'on', true)`);
        return em.execute<{ tenant_id: string; locale: SiteWordLocale }[]>(
          `SELECT tenant_id::text AS tenant_id, locale FROM site_word_overrides
            WHERE key = ? AND (text IS NOT NULL OR live_text IS NOT NULL)`,
          [req.key],
        );
      });
      const byTenant = new Map<string, SiteWordLocale[]>();
      for (const r of rows)
        byTenant.set(r.tenant_id, [...(byTenant.get(r.tenant_id) ?? []), r.locale]);
      const ids = [...byTenant.keys()].map((u) => toPublicId("tenant", u));
      const named: { id: string; name: string }[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const { tenants } = await tenancy.tenantSummaries({ ids: ids.slice(i, i + 200) });
        for (const t of tenants) named.push({ id: t.id, name: t.name });
      }
      named.sort((a, b) => a.name.localeCompare(b.name));
      return {
        key: req.key,
        total: byTenant.size,
        academies: named.slice(0, OVERRIDER_LIST).map((t) => ({
          id: t.id,
          name: t.name,
          locales: SITE_WORD_LOCALES.filter((l) =>
            (byTenant.get(fromPublicId("tenant", t.id)) ?? []).includes(l),
          ),
        })),
      };
    }),
);

/** What putting the code's seed over the catalogue would do (read only). */
export const opsSiteWordsReseed = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/ops/site-words/reseed",
  },
  async (): Promise<{ add: number; update: number; keep: number }> =>
    opsGuard(async () => {
      await websiteOperator();
      await ensureCatalogue();
      return reseedPreview();
    }),
);

/**
 * The one-time "Reseed words" action for staging and production, where a changed seed never moves
 * live words by itself: phrases the seed lacks are added and words no operator has reworded take the
 * seed's newest, as ONE published version made by the platform ("Seed update"). Idempotent: a second
 * run changes nothing and makes no version. Needs a fresh second factor; audited with counts only.
 */
export const opsReseedSiteWords = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-words/reseed",
  },
  async (
    req: Idem,
  ): Promise<{ version: number | null; add: number; update: number; keep: number }> =>
    opsGuard(async () => {
      const op = await websiteOperator({ stepUp: true });
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsReseedSiteWords",
          key: req.idempotencyKey,
        },
        async () => {
          await ensureCatalogue();
          const out = await reseedCatalogue();
          if (out.version !== null) await wordsPublished();
          await trailWebsiteAction(
            op,
            "site_words.reseeded",
            out.version === null
              ? "seed checked: nothing to change"
              : `seed applied as version ${out.version}: ${out.add} new phrases, ${out.update} updated, ${out.keep} kept`,
          );
          return out;
        },
      );
    }),
);

/**
 * "Ask <name> for access": the operators who administer the roster, by name and work address. Any
 * signed-in operator may read it, with or without `website_content` (the no-permission screen needs
 * it, with a mail link); nobody else gets an answer. Never a capability list.
 */
export const opsRosterAdmins = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/ops/roster-admins",
  },
  async (): Promise<{ admins: { name: string; email: string | null }[] }> =>
    opsGuard(async () => ({ admins: await rosterAdmins(await anyOperator()) })),
);
