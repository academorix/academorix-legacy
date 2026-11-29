import { Type, type Platform, type TransformContext, type EntityProperty } from "@mikro-orm/core";

import { InvalidIdError, decodePublicId, encodePublicId, type PublicId } from "../ids/public-id";
import { assertLtreePath } from "../rls/scope-predicate";
import { isUuid } from "../ids/uuid";

/**
 * A native `uuid` column the entity sees as a prefixed public id (`ath_…`). Queries convert
 * the public id back to the UUID, so a mismatched prefix fails before SQL runs and an
 * internal UUID never reaches a handler's response.
 */
export class PublicIdType<K extends string> extends Type<PublicId<K>, string> {
  constructor(
    readonly kind: K,
    readonly prefix: string,
  ) {
    super();
  }

  override convertToDatabaseValue(
    value: PublicId<K> | string,
    _p: Platform,
    _c?: TransformContext,
  ): string {
    if (value === null || value === undefined) return value as unknown as string;
    if (isUuid(value)) return value.toLowerCase();
    const uuid = decodePublicId(this.prefix, value);
    if (!uuid) throw new InvalidIdError(this.kind, value, this.prefix);
    return uuid;
  }

  override convertToJSValue(value: string, _p: Platform): PublicId<K> {
    if (value === null || value === undefined) return value as unknown as PublicId<K>;
    return (isUuid(value) ? encodePublicId(this.prefix, value) : value) as PublicId<K>;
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
