import type { Id, IdKind } from "@academorix/domain";
import { Type, type Platform, type TransformContext, type EntityProperty } from "@mikro-orm/core";

import { fromPublicId, toPublicId } from "./public-id";
import { assertLtreePath } from "./scope-predicate";
import { isUuid } from "./uuid";

/**
 * A native `uuid` column the entity sees as a prefixed public id (`ath_…`). Queries convert
 * the public id back to the UUID, so a mismatched prefix fails before SQL runs and an
 * internal UUID never reaches a handler's response.
 */
export class PublicIdType<K extends IdKind> extends Type<Id<K>, string> {
  constructor(readonly kind: K) {
    super();
  }

  override convertToDatabaseValue(
    value: Id<K> | string,
    _p: Platform,
    _c?: TransformContext,
  ): string {
    if (value === null || value === undefined) return value as unknown as string;
    return isUuid(value) ? value.toLowerCase() : fromPublicId(this.kind, value);
  }

  override convertToJSValue(value: string, _p: Platform): Id<K> {
    if (value === null || value === undefined) return value as unknown as Id<K>;
    return isUuid(value) ? toPublicId(this.kind, value) : (value as Id<K>);
  }

  override compareAsType(): string {
    return "string";
  }

  override getColumnType(_prop: EntityProperty, _platform: Platform): string {
    return "uuid";
  }
}

/** An ltree path column (scope tree). Values are validated on the way in. */
export class LtreeType extends Type<string, string> {
  override convertToDatabaseValue(value: string): string {
    if (value === null || value === undefined) return value;
    return assertLtreePath(value);
  }

  override convertToJSValue(value: string): string {
    return value;
  }

  override compareAsType(): string {
    return "string";
  }

  override getColumnType(): string {
    return "ltree";
  }
}
