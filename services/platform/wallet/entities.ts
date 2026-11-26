import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * wallet's one table (row 2.21): tenant-owned (tenant filter + RLS ENABLE + FORCE).
 * It holds the token's SHA-256, never the token, and no name or date of birth.
 */

const ts = () => p.datetime().columnType("timestamptz");

export const WalletPassRow = defineEntity({
  name: "WalletPassRow",
  tableName: "wallet_passes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("walletPass"),
    ...tenantColumns(),
    kind: p.text(),
    /**
     * The record the pass stands for (membership: the athlete, `ath_…`). Null for the holder's own
     * passes (staff ID, loyalty, FA-9a): their subject is the holder.
     */
    subjectId: publicIdRef("athlete").nullable(),
    holderUserId: publicIdRef("user"),
    tokenHash: p.text().unique(),
    status: p.text(),
    rootPath: p.text(),
    createdAt: ts(),
    revokedAt: ts().nullable(),
    revokedBy: publicIdRef("user").nullable(),
  },
});

export const ENTITIES = [WalletPassRow];

export type WalletPassEntity = InferEntity<typeof WalletPassRow>;
