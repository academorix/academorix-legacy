import { fromPublicId, toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import {
  parseTombstone,
  TOMBSTONE_DIR,
  tombstoneKey,
  type ErasureTombstone,
} from "#lib/erasure-tombstones";
import { coded, guard } from "#lib/errors";
import { careFiles } from "../services/bucket.service";
import { withStorageRetry } from "../services/storage-retry.service";

/*
 * Erasure tombstones (Legal v2.2 T09, apps/academorix/docs/src/internal/policies/tenant-erasure.md "Restored backups"): one small
 * object per academy whose erasure has started, kept in the private `care-files` bucket OUTSIDE every
 * academy's own prefix — so an academy's erasure never removes it, and a database restored from a
 * backup taken before the erasure does not roll it back. Tenancy writes it when it publishes `due`
 * and reads them back daily: an academy a restore brought back is erased again. Ids and dates only,
 * no name or person. Internal only (tenancy). The rules are platform/service-kit/erasure-tombstones.ts.
 */

/** The wire form of a tombstone (platform/service-kit/erasure-tombstones.ts `ErasureTombstone`). */
export type ErasureTombstoneWire = ErasureTombstone;

/** Write (or rewrite) an academy's tombstone. Idempotent. */
export const recordErasureTombstone = api(
  { expose: false, method: "POST", path: "/internal/files/erasure-tombstone" },
  async (req: ErasureTombstoneWire): Promise<{ recorded: boolean }> =>
    guard(async () => {
      if (Number.isNaN(Date.parse(req.erasingSince)))
        throw coded.invalidArgument(
          "files_erasure_tombstone_needs_a_date",
          "a tombstone needs the time erasure started",
        );
      const body: ErasureTombstoneWire = {
        tenantId: toPublicId("tenant", fromPublicId("tenant", req.tenantId)),
        closingAt: req.closingAt && !Number.isNaN(Date.parse(req.closingAt)) ? req.closingAt : null,
        erasingSince: req.erasingSince,
        source: req.source,
      };
      await withStorageRetry(() =>
        careFiles.upload(tombstoneKey(req.tenantId), Buffer.from(JSON.stringify(body)), {
          contentType: "application/json",
        }),
      );
      return { recorded: true };
    }),
);

/** Every tombstone in the bucket (ids and dates only). */
export const listErasureTombstones = api(
  { expose: false, method: "POST", path: "/internal/files/erasure-tombstones" },
  async (): Promise<{ tombstones: ErasureTombstoneWire[] }> =>
    guard(async () => {
      const tombstones: ErasureTombstoneWire[] = [];
      for await (const entry of careFiles.list({ prefix: TOMBSTONE_DIR })) {
        const raw = await careFiles.download(entry.name);
        const t = parseTombstone(entry.name, raw.toString("utf8"));
        if (t) tombstones.push(t);
      }
      return { tombstones };
    }),
);

/** Remove an academy's tombstone once backups older than its erasure have all rolled off. */
export const removeErasureTombstone = api(
  { expose: false, method: "POST", path: "/internal/files/erasure-tombstone/remove" },
  async (req: { tenantId: string }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const key = tombstoneKey(req.tenantId);
      if (!(await careFiles.exists(key))) return { removed: false };
      await withStorageRetry(() => careFiles.remove(key));
      return { removed: true };
    }),
);
