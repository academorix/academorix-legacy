import { fromPublicId, toPublicId } from "@academorix/db";
import type { IdKind } from "@academorix/domain";

/**
 * A checked public id of `kind`, typed as one: decoded and encoded again, so a wrong prefix or a
 * malformed body throws (`invalid_argument` at the boundary) and the value carries its brand.
 */
export const pid = <K extends IdKind>(kind: K, value: string) =>
  toPublicId(kind, fromPublicId(kind, value));
