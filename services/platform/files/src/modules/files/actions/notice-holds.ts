import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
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
  staffPhotoCopies,
  type ChainLink,
} from "./notice-hold";
import { getOrm } from "../../../database/orm";

/*
 * Staff photo notice holds (ACA-683 promotion #8c: ACA-2964 Showcase, ACA-2965 library copies),
 * behind the platform flag `staffPhoto.hideUnacknowledgedPublished` (off everywhere). The rules are
 * pure (`notice-hold.ts`); this file reads and writes.
 *
 * A held file (`notice_held_at`) is signed for nobody on every route (`downloadUrl`,
 * `ownedFileUrl(s)`, `fileContent`, `attachFiles`; the Showcase library reads treat it as waiting),
 * and is never deleted: its objects stay, no cleanup is recorded. A take-down (`hidden_at`) stays
 * final and separate; a taken-down file is never held or restored here.
 *
 *   - Library copies (ACA-2965): every 5 minutes, per academy, each family-visible copy whose chain
 *     starts at a staff photo is held while that staff member's notice is pending, and restored by
 *     itself on the first sweep after the acknowledgement (or with the flag off).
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
 * The flag as the platform reads it. `null` when the flag store did not answer (`source` other
 * than "store"): a refusal then counts it as on, a sweep changes nothing.
 */
export async function noticeHideOn(): Promise<boolean | null> {
  try {
    const f = await config.platformCapabilityFlag({ key: NOTICE_HIDE_FLAG });
    return f.source === "store" ? f.on : null;
  } catch (e) {
    warn("files: the staff photo notice flag could not be read", { error: errorClass(e) });
    return null;
  }
}

/**
 * Which of these staff photos wait for their staff member's notice acknowledgement (tenancy's
 * fail-safe answer: unknown counts as waiting). `null` when tenancy did not answer.
 */
export async function staffPhotosPending(
  tenantId: string,
  items: readonly { fileId: string; ownerId: string }[],
): Promise<Set<string> | null> {
  const unique = [...new Map(items.map((i) => [i.fileId, i])).values()];
  const out = new Set<string>();
  try {
    for (let i = 0; i < unique.length; i += ASK_MAX) {
      const r = await tenancy.staffPhotosShown({
        tenantId,
        items: unique.slice(i, i + ASK_MAX),
        forFamilies: true,
      });
      for (const id of r.noticePending) out.add(id);
    }
    return out;
  } catch (e) {
    warn("files: the staff photo notice check failed; no hold changes this run", {
      error: errorClass(e),
    });
    return null;
  }
}

const linkOf = (f: FileEntity): ChainLink & { hidden: boolean } => ({
  id: String(f.id),
  purpose: f.purpose,
  ownerId: f.ownerId ?? null,
  mediaSourceId: f.mediaSourceId ? String(f.mediaSourceId) : null,
  held: f.noticeHeldAt != null,
  hidden: f.hiddenAt != null,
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

type Change = { fileId: string; purpose: string; change: "hold" | "restore"; root: string };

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
      ],
      dedupeKey: `file.${c.change === "hold" ? "notice_held" : "notice_restored"}:${c.fileId}:${now.getTime()}`,
    });
  return rows;
}

/**
 * One academy's library copies (ACA-2965): hold the family-visible copies of a staff photo whose
 * notice is pending, restore the rest. No answer (flag or tenancy), no change.
 */
export async function noticeHoldTenant(
  tenantId: string,
  flagOn: boolean | null,
): Promise<{ held: number; restored: number }> {
  const none = { held: 0, restored: 0 };
  if (flagOn === null) return none;
  const files = await withTenant(await getOrm(), { tenantID: tenantId }, copiesWithChains);
  const copies = staffPhotoCopies(files, MAX_COPY_DEPTH);
  if (copies.length === 0) return none;
  let pending: Set<string> | null = new Set();
  if (flagOn) {
    const roots = copies.flatMap(({ root }) =>
      root.ownerId ? [{ fileId: root.id, ownerId: root.ownerId }] : [],
    );
    pending = await staffPhotosPending(tenantId, roots);
  }
  const changes: Change[] = [];
  for (const { copy, root } of copies) {
    // A root without its staff record is unknown: waiting (tenancy's own fail-safe rule).
    const rootPending = pending === null ? null : !root.ownerId || pending.has(root.id);
    const change = noticeHoldChange(copy.held, holdWanted(flagOn, rootPending));
    if (change) changes.push({ fileId: copy.id, purpose: copy.purpose, change, root: root.id });
  }
  const done = await applyChanges(tenantId, changes, (em) =>
    em.find(FileRow, { id: { $in: changes.map((c) => fileKey(c.fileId)) } }),
  );
  return {
    held: done.filter((c) => c.change === "hold").length,
    restored: done.filter((c) => c.change === "restore").length,
  };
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

/** The sweep over every academy (cron, every 5 minutes). */
export async function sweepNoticeHolds(): Promise<{
  tenants: number;
  held: number;
  restored: number;
}> {
  const out = { tenants: 0, held: 0, restored: 0 };
  const flagOn = await noticeHideOn();
  if (flagOn === null) return out;
  for (const tenantId of await noticeHoldTenants()) {
    try {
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

export const _noticeHoldSweep = new CronJob("files-notice-hold-sweep", {
  title: "Hold family-visible copies of unacknowledged staff photos; restore them after",
  every: "5m",
  endpoint: noticeHoldSweep,
});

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
