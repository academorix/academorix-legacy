import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of wallet's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * A pass holds ids, a kind and a status; the name on the pass face is never stored here
 * (AGENTS.md). The token hash is a code hash: secret.
 */
export const FIELD_CLASSES = defineFieldClasses({
  WalletPassRow: {
    id: "internal",
    tenantId: "internal",
    kind: "internal",
    subjectId: "internal",
    holderUserId: "internal",
    tokenHash: "secret",
    status: "internal",
    rootPath: "internal",
    createdAt: "internal",
    revokedAt: "internal",
    revokedBy: "internal",
  },
});
