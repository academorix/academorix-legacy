import { fromPublicId, toPublicId, withGlobal, withTenant, pgArrayLiteral } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, tenancy } from "~encore/clients";

import { tenantCaller } from "../../../../../service-kit/authz";
import { guard } from "../../../../../service-kit/errors";
import { SHOWCASE_OUTPUT_PURPOSE } from "./api.action";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { errorClass } from "../services/bucket.service";
import { FileRow, type FileEntity } from "../../../database/entities/entities";
import {
  familyVisibleTarget,
  holdWanted,
  NOTICE_HIDE_FLAG,
  noticeHoldChange,
  sourceAlong,
  sourceHoldReason,
  sourcesToRecord,
  STAFF_PHOTO_PURPOSE,
  staffPhotoCopies,
  type ChainLink,
  type SourceHoldReason,
  type SourcePhotoState,
} from "./notice-hold";
import { getOrm } from "../../../database/orm";

/*
 * Staff photo notice holds (ACA-683 promotion #8c: ACA-2964 Showcase, ACA-2965 library copies),
 * behind the flag `staffPhoto.hideUnacknowledgedPublished` (off everywhere), read PER ACADEMY
 * (#8d d4b: `noticeHideOn(tenantId)`, the sweep once for each academy). The rules are pure
 * (`notice-hold.ts`); this file reads and writes.
 *
 * A held file (`notice_held_at`) is signed for nobody on every route (`downloadUrl`,
 * `ownedFileUrl(s)`, `fileContent`, `attachFiles`; the Showcase library reads treat it as waiting),
 * and is never deleted: its objects stay, no cleanup is recorded. A take-down (`hidden_at`) stays
 * final and separate; a taken-down file is never held or restored here.
 *
 *   - Library copies (ACA-2965; #8d d2): every 5 minutes, per academy, each family-visible copy of
 *     a staff photo is decided by its SOURCE photo (per source photo id, `staff_photo_source_id`,
 *     recorded at copy time and by this sweep, so it survives a deleted link; a copy whose chain
 *     broke before that is matched by its bytes in the staff photo hash store). It is held while
 *     that photo is not cleared for families: notice pending, no longer the current approved
 *     photo (replaced, rejected), its staff member left, or its file gone (withdrawn, removed);
 *     and restored by itself on the first sweep after the reason clears (an acknowledgement, a
 *     return within the leaver window), never otherwise (or with the flag off: the kill switch).
 *   - Showcase (ACA-2964): Showcase's own sweep decides per published output and asks
 *     `noticeHoldShowcaseOutputs` to hold or restore that output's family-visible copies (the
 *     community copy, and copies of it). The output's own file (Showcase's console views) is never
 *     held.
 *
 * Every hold and restore is audited as the system ("Staff photo notice") with file ids only.
 */

/** How deep a chain is followed (copies of copies), as for a take-down. */
const MAX_COPY_DEPTH = 5;
/** tenancy's `staffPhotosShown` answers at most this many items a call. */
const ASK_MAX = 500;
const SYSTEM = "Staff photo notice";

/** A file id as the ORM's id column takes it. */
const fileKey = (id: string) => toPublicId("file", fromPublicId("file", id));

/**
 * The flag for THIS academy (#8d d4b, CTO 1 Dec: per academy, a pilot academy first; OFF at the
 * global or the academy level is off, config's `academyCapabilityFlag`). `null` when the flag
 * store did not answer (`source` other than "store"): a refusal then counts it as on, a sweep
 * changes nothing in that academy.
 */
export async function noticeHideOn(tenantId: string): Promise<boolean | null> {
  try {
    const f = await config.academyCapabilityFlag({ key: NOTICE_HIDE_FLAG, tenantId });
    return f.source === "store" ? f.on : null;
  } catch (e) {
    warn("files: the staff photo notice flag could not be read", { error: errorClass(e) });
    return null;
  }
}

/**
 * The state of these source staff photos as tenancy answers it for a family-facing use: shown
 * (the staff record's current approved photo, its staff member still here) and noticePending
 * (tenancy's fail-safe answer: unknown counts as waiting). A photo whose file row is gone (or
 * being deleted), or that is no attached staff photo, is `gone` / not shown without asking.
 * `null` when tenancy did not answer.
 */
export async function staffPhotoStates(
  tenantId: string,
  sources: readonly { fileId: string; ownerId: string | null; gone: boolean }[],
): Promise<Map<string, SourcePhotoState> | null> {
  const out = new Map<string, SourcePhotoState>();
  const ask: { fileId: string; ownerId: string }[] = [];
  for (const s of sources) {
    if (s.gone) out.set(s.fileId, { gone: true, shown: false, noticePending: true });
    else if (!s.ownerId) out.set(s.fileId, { gone: false, shown: false, noticePending: true });
    else ask.push({ fileId: s.fileId, ownerId: s.ownerId });
  }
  const unique = [...new Map(ask.map((i) => [i.fileId, i])).values()];
  try {
    for (let i = 0; i < unique.length; i += ASK_MAX) {
      const batch = unique.slice(i, i + ASK_MAX);
      const r = await tenancy.staffPhotosShown({ tenantId, items: batch, forFamilies: true });
      const shown = new Set(r.fileIds);
      const pending = new Set(r.noticePending);
      for (const s of batch)
        out.set(s.fileId, {
          gone: false,
          shown: shown.has(s.fileId),
          noticePending: !shown.has(s.fileId) || pending.has(s.fileId),
        });
    }
    return out;
  } catch (e) {
    warn("files: the staff photo state check failed; no hold changes this run", {
      error: errorClass(e),
    });
    return null;
  }
}

/** File states that mean the row is on its way out: never the approved photo again. */
const GOING = new Set(["removing", "infected"]);

/**
 * The source staff photos' rows (owner, still there?), read under the academy's RLS context. A
 * missing row, or one being deleted, is `gone`; a row that is no staff photo counts as gone too
 * (a recorded source never changes purpose).
 */
async function sourceRows(
  em: EntityManager,
  ids: readonly string[],
): Promise<{ fileId: string; ownerId: string | null; gone: boolean }[]> {
  if (ids.length === 0) return [];
  const rows = await em.find(FileRow, { id: { $in: [...new Set(ids)].map(fileKey) } });
  const byId = new Map(rows.map((f) => [String(f.id), f]));
  return [...new Set(ids)].map((id) => {
    const f = byId.get(id);
    const gone = !f || f.purpose !== STAFF_PHOTO_PURPOSE || GOING.has(f.status);
    return { fileId: id, ownerId: f?.ownerId ?? null, gone };
  });
}

/** One source staff photo's row as `sourceRows` reads it (the library's copy refusal). */
export async function sourcePhotoRow(
  em: EntityManager,
  id: string,
): Promise<{ fileId: string; ownerId: string | null; gone: boolean }> {
  const [row] = await sourceRows(em, [id]);
  return row ?? { fileId: id, ownerId: null, gone: true };
}

/**
 * Copies (by id) whose bytes are a staff photo's stored width or original (`staff_photo_hashes`,
 * #8d d1), for copies whose chain broke before their source was recorded: copy id → the staff
 * photo file id. A library copy is the source's 1024 px (or 256 px) WebP byte for byte. Exported
 * for its Encore case (ACA-683).
 */
export async function sourcesBySha(
  em: EntityManager,
  copies: readonly { id: string; sha256: string | null }[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const shas = [...new Set(copies.flatMap((c) => (c.sha256 ? [c.sha256] : [])))];
  if (shas.length === 0) return out;
  // ONE array literal: a JS array is spread by the driver into `?, ?, …` and the query fails (ACA-683).
  const rows = await em.execute<{ file_id: string; byte_sha256: string }[]>(
    `SELECT file_id::text AS file_id, byte_sha256 FROM staff_photo_hashes
      WHERE byte_sha256 = ANY(?::text[]) AND byte_sha256 <> ''`,
    [pgArrayLiteral(shas)],
  );
  const bySha = new Map(rows.map((r) => [r.byte_sha256, toPublicId("file", r.file_id)]));
  for (const c of copies) {
    const id = c.sha256 ? bySha.get(c.sha256) : undefined;
    if (id) out.set(c.id, id);
  }
  return out;
}

const linkOf = (f: FileEntity): ChainLink & { hidden: boolean } => ({
  id: String(f.id),
  purpose: f.purpose,
  ownerId: f.ownerId ?? null,
  mediaSourceId: f.mediaSourceId ? String(f.mediaSourceId) : null,
  held: f.noticeHeldAt != null,
  hidden: f.hiddenAt != null,
  staffPhotoSourceId: f.staffPhotoSourceId ? String(f.staffPhotoSourceId) : null,
});

/** A file's chain back to its original, read link by link (null when unknown, as `chainOf`). */
export async function copyChain(em: EntityManager, start: FileEntity): Promise<ChainLink[] | null> {
  const chain: ChainLink[] = [linkOf(start)];
  let cur = start;
  for (let depth = 0; cur.mediaSourceId; depth++) {
    if (depth >= MAX_COPY_DEPTH) return null;
    const parent = await em.findOne(FileRow, { id: fileKey(String(cur.mediaSourceId)) });
    if (!parent) return null;
    chain.push(linkOf(parent));
    cur = parent;
  }
  return chain;
}

/** Every copy in the academy and every file its chain passes through. */
async function copiesWithChains(
  em: EntityManager,
): Promise<Map<string, ChainLink & { hidden: boolean }>> {
  const all = new Map<string, ChainLink & { hidden: boolean }>();
  const copies = await em.find(FileRow, { mediaSourceId: { $ne: null } });
  for (const f of copies) all.set(String(f.id), linkOf(f));
  let want = [...all.values()]
    .map((l) => l.mediaSourceId)
    .filter((id): id is string => id !== null && !all.has(id));
  for (let depth = 0; want.length > 0 && depth <= MAX_COPY_DEPTH; depth++) {
    const rows = await em.find(FileRow, { id: { $in: [...new Set(want)].map(fileKey) } });
    for (const f of rows) all.set(String(f.id), linkOf(f));
    want = rows
      .map((f) => (f.mediaSourceId ? String(f.mediaSourceId) : null))
      .filter((id): id is string => id !== null && !all.has(id));
  }
  return all;
}

type Change = {
  fileId: string;
  purpose: string;
  change: "hold" | "restore";
  root: string;
  /** Why it is held (value-free); absent on a restore and on Showcase's word. */
  reason?: SourceHoldReason;
};

/** Write these holds and restores (re-checked under the transaction), then audit what changed. */
async function applyChanges(
  tenantId: string,
  changes: readonly Change[],
  write: (em: EntityManager) => Promise<FileEntity[]>,
): Promise<Change[]> {
  if (changes.length === 0) return [];
  const now = new Date();
  const by = new Map(changes.map((c) => [c.fileId, c]));
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const found = await write(em);
    const done: Change[] = [];
    for (const f of found) {
      const c = by.get(String(f.id));
      if (!c || f.hiddenAt) continue;
      if (c.change === "hold" && !f.noticeHeldAt) f.noticeHeldAt = now;
      else if (c.change === "restore" && f.noticeHeldAt) f.noticeHeldAt = null;
      else continue;
      done.push(c);
    }
    await em.flush();
    return done;
  });
  for (const c of rows)
    await recordSystemAudit(tenantId, SYSTEM, {
      action: c.change === "hold" ? "file.notice_held" : "file.notice_restored",
      scopePath: "",
      // The purpose word only, never a file name or a person's name.
      target: { type: "file", id: c.fileId, label: c.purpose },
      changes: [
        { field: "noticeHeld", after: c.change === "hold", class: "internal" },
        { field: "source", after: c.root, class: "internal" },
        ...(c.reason ? [{ field: "reason", after: c.reason, class: "internal" as const }] : []),
      ],
      dedupeKey: `file.${c.change === "hold" ? "notice_held" : "notice_restored"}:${c.fileId}:${now.getTime()}`,
    });
  return rows;
}

/**
 * One academy's library copies (ACA-2965; #8d d2): hold the family-visible copies of a staff photo
 * that is not cleared for families (notice pending, replaced, its staff member left, gone), restore
 * the rest. The source photo id of each copy is recorded on the way, so a later deleted link
 * never loses it, only with the flag on (#8d d4, option (b): `sourcesToRecord`; off, the sweep
 * writes no source id and only releases). No answer (flag or tenancy), no change.
 */
export async function noticeHoldTenant(
  tenantId: string,
  flagOn: boolean | null,
): Promise<{ held: number; restored: number }> {
  const none = { held: 0, restored: 0 };
  if (flagOn === null) return none;
  const orm = await getOrm();
  const read = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const files = await copiesWithChains(em);
    // Copies whose chain broke before their source was recorded: only their bytes can tell.
    const broken = [...files.values()].filter(
      (f) =>
        f.mediaSourceId !== null &&
        !f.hidden &&
        familyVisibleTarget(f.purpose) &&
        !sourceAlong(f, files, MAX_COPY_DEPTH).known,
    );
    const shas = broken.length
      ? await copyShas(
          em,
          broken.map((f) => f.id),
        )
      : [];
    const found = staffPhotoCopies(files, MAX_COPY_DEPTH, await sourcesBySha(em, shas));
    // Record each copy's source photo id once (never overwritten), so it outlives the chain; only
    // with the flag on (#8d d4).
    const record = sourcesToRecord(flagOn, found);
    if (record.length) {
      const rows = await em.find(FileRow, {
        id: { $in: record.map((c) => fileKey(c.copy.id)) },
        staffPhotoSourceId: null,
      });
      const by = new Map(record.map((c) => [c.copy.id, c.sourceId]));
      for (const f of rows) {
        const src = by.get(String(f.id));
        if (src) f.staffPhotoSourceId = fileKey(src) as never;
      }
      await em.flush();
    }
    const ids = found.map((c) => c.sourceId);
    return { copies: found, sources: ids.length ? await sourceRows(em, ids) : [] };
  });
  const { copies, sources } = read;
  if (copies.length === 0) return none;
  let states: Map<string, SourcePhotoState> | null = new Map();
  if (flagOn) states = await staffPhotoStates(tenantId, sources);
  const changes: Change[] = [];
  for (const { copy, sourceId } of copies) {
    const reason = states === null ? undefined : sourceHoldReason(states.get(sourceId));
    const notCleared = !flagOn ? false : reason === undefined ? null : reason !== false;
    const change = noticeHoldChange(copy.held, holdWanted(flagOn, notCleared));
    if (change)
      changes.push({
        fileId: copy.id,
        purpose: copy.purpose,
        change,
        root: sourceId,
        ...(change === "hold" && reason ? { reason } : {}),
      });
  }
  const done = await applyChanges(tenantId, changes, (em) =>
    em.find(FileRow, { id: { $in: changes.map((c) => fileKey(c.fileId)) } }),
  );
  return {
    held: done.filter((c) => c.change === "hold").length,
    restored: done.filter((c) => c.change === "restore").length,
  };
}

/** The stored-bytes hash of these copies (files.sha256), for the hash store fallback. */
async function copyShas(
  em: EntityManager,
  ids: readonly string[],
): Promise<{ id: string; sha256: string | null }[]> {
  const rows = await em.find(FileRow, { id: { $in: ids.map(fileKey) } });
  return rows.map((f) => ({ id: String(f.id), sha256: f.sha256 ?? null }));
}

/** The academies holding a copy, or a held file (tenant ids only, read across academies). */
async function noticeHoldTenants(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id FROM files
        WHERE (media_source_id IS NOT NULL OR notice_held_at IS NOT NULL) AND hidden_at IS NULL`,
    ),
  );
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * The sweep over every academy (cron, every 5 minutes). The flag is read for each academy (#8d
 * d4b): off there, its holds are released and nothing is recorded; unreadable, that academy is
 * left as it is.
 */
export async function sweepNoticeHolds(): Promise<{
  tenants: number;
  held: number;
  restored: number;
}> {
  const out = { tenants: 0, held: 0, restored: 0 };
  for (const tenantId of await noticeHoldTenants()) {
    try {
      const flagOn = await noticeHideOn(tenantId);
      if (flagOn === null) continue;
      const r = await noticeHoldTenant(tenantId, flagOn);
      out.tenants += 1;
      out.held += r.held;
      out.restored += r.restored;
    } catch (e) {
      warn("files: a staff photo notice sweep failed for an academy", {
        tenant: tenantId,
        error: errorClass(e),
      });
    }
  }
  return out;
}

/** Internal (cron): the staff photo notice sweep. */
export const noticeHoldSweep = api(
  { expose: false, method: "POST", path: "/internal/files/notice-hold-sweep" },
  async (): Promise<{ tenants: number; held: number; restored: number }> =>
    guard(() => sweepNoticeHolds()),
);

/**
 * Run the notice sweep for the caller's academy now (ACA-2993 item 5). tenancy calls it as soon as
 * a staff photo is withdrawn, replaced, removed or its person leaves, so the library copies are
 * held at once instead of up to 5 minutes later (the cron's interval). The academy is the
 * session's, never a request field. Read-and-write exactly as the cron's per-academy step: the
 * flag is read for the academy (unreadable: nothing changes) and holds are applied or released.
 */
export const noticeHoldSweepNow = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/notice-hold-sweep-now",
    tags: ["writes-as-caller"],
  },
  async (): Promise<{ held: number; restored: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const flagOn = await noticeHideOn(a.tenantID);
      if (flagOn === null) return { held: 0, restored: 0 };
      return noticeHoldTenant(a.tenantID, flagOn);
    }),
);

/** These files and every copy made from them (copies of copies to `MAX_COPY_DEPTH`). */
async function descendants(em: EntityManager, roots: readonly FileEntity[]): Promise<FileEntity[]> {
  const out: FileEntity[] = [];
  const seen = new Set(roots.map((f) => String(f.id)));
  let wave: readonly FileEntity[] = roots;
  for (let depth = 0; wave.length > 0 && depth <= MAX_COPY_DEPTH; depth++) {
    const next = await em.find(FileRow, {
      mediaSourceId: { $in: wave.map((f) => fileKey(String(f.id))) },
    });
    wave = next.filter((f) => !seen.has(String(f.id)));
    for (const f of wave) {
      seen.add(String(f.id));
      out.push(f);
    }
  }
  return out;
}

/**
 * Showcase's word (ACA-2964): hold (or restore) the family-visible copies made from these
 * outputs' files — the community copy of a published output and any copy of it — while an output
 * carries a staff photo whose notice is pending. The output files themselves are never held (the
 * console's views of them are unchanged), and a taken-down copy is left as it is. Audited as the
 * system with file ids only. Returns how many files changed.
 */
export const noticeHoldShowcaseOutputs = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/showcase/notice-hold",
    tags: ["writes-as-caller"],
  },
  async (req: { outputIds: string[]; held: boolean }): Promise<{ changed: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const ownerIds = [...new Set(req.outputIds)].slice(0, 500);
      if (ownerIds.length === 0) return { changed: 0 };
      const found = await withTenant(await getOrm(), a, async (em) => {
        const roots = await em.find(FileRow, {
          purpose: SHOWCASE_OUTPUT_PURPOSE,
          ownerId: { $in: ownerIds },
        });
        const copies = await descendants(em, roots);
        return copies.map((f) => ({
          id: String(f.id),
          purpose: f.purpose,
          held: f.noticeHeldAt != null,
          hidden: f.hiddenAt != null,
          root: String(f.mediaSourceId ?? ""),
        }));
      });
      const changes: Change[] = [];
      for (const f of found) {
        if (f.hidden || !familyVisibleTarget(f.purpose)) continue;
        const change = noticeHoldChange(f.held, req.held);
        if (change) changes.push({ fileId: f.id, purpose: f.purpose, change, root: f.root });
      }
      const done = await applyChanges(a.tenantID, changes, (em) =>
        em.find(FileRow, { id: { $in: changes.map((c) => fileKey(c.fileId)) } }),
      );
      return { changed: done.length };
    }),
);
