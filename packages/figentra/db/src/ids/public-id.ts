import { isUuid, uuidv7 } from "./uuid";

/*
 * Public ids: `<prefix>_<26 Crockford base32 chars>` encoding the row's 128-bit UUID.
 * The mapping is reversible, so the database keeps a native `uuid` column while every id
 * that leaves the API carries its kind (`ath_…`). A mismatched prefix is rejected before any
 * query runs.
 *
 * The prefix table belongs to the product: `definePublicIds({ athlete: "ath", … })` binds
 * these helpers to it, so this package carries no product's id kinds.
 */

/** A product's id kinds and their prefixes (`{ athlete: "ath" }`). */
export type IdPrefixes = Readonly<Record<string, string>>;

/** A public id of kind `K`; structurally the same as a product's `Id<K>`. */
export type PublicId<K extends string> = string & {
  readonly __kind?: K;
  readonly __brand?: K;
};

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const DECODE = new Map([...ALPHABET].map((c, i) => [c, i] as const));

export class InvalidIdError extends Error {
  constructor(
    readonly kind: string,
    readonly value: string,
    prefix: string,
  ) {
    super(`Expected a ${kind} id (${prefix}_…)`);
    this.name = "InvalidIdError";
  }
}

function encode(uuid: string): string {
  let n = BigInt(`0x${uuid.replace(/-/g, "")}`);
  let out = "";
  for (let i = 0; i < 26; i++) {
    out = ALPHABET[Number(n & 31n)]! + out;
    n >>= 5n;
  }
  return out;
}

function decode(body: string): string | null {
  if (body.length !== 26) return null;
  let n = 0n;
  for (const c of body.toLowerCase()) {
    const v = DECODE.get(c);
    if (v === undefined) return null;
    n = (n << 5n) | BigInt(v);
  }
  if (n >> 128n) return null;
  const h = n.toString(16).padStart(32, "0");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** The public id for a row's UUID under `prefix`. */
export function encodePublicId(prefix: string, uuid: string): string {
  if (!isUuid(uuid)) throw new Error(`toPublicId: not a uuid`);
  return `${prefix}_${encode(uuid.toLowerCase())}`;
}

/** The row UUID behind `value` when it carries `prefix`, else null. */
export function decodePublicId(prefix: string, value: string): string | null {
  return value.startsWith(`${prefix}_`) ? decode(value.slice(prefix.length + 1)) : null;
}

/** Public-id helpers bound to a product's prefix table. */
export function definePublicIds<P extends IdPrefixes>(prefixes: P) {
  type K = keyof P & string;
  const prefixOf = (kind: K): string => prefixes[kind]!;

  /** The public id for a row's UUID. */
  function toPublicId<T extends K>(kind: T, uuid: string): PublicId<T> {
    return encodePublicId(prefixOf(kind), uuid) as PublicId<T>;
  }

  /** The row UUID behind a public id; throws `InvalidIdError` on a wrong prefix or body. */
  function fromPublicId(kind: K, value: string): string {
    const uuid = decodePublicId(prefixOf(kind), value);
    if (!uuid) throw new InvalidIdError(kind, value, prefixOf(kind));
    return uuid;
  }

  /** `fromPublicId` that answers null instead of throwing. */
  function tryFromPublicId(kind: K, value: string): string | null {
    return decodePublicId(prefixOf(kind), value);
  }

  /** A fresh UUIDv7 row id as a public id. */
  function newPublicId<T extends K>(kind: T): PublicId<T> {
    return toPublicId(kind, uuidv7());
  }

  return { prefixOf, toPublicId, fromPublicId, tryFromPublicId, newPublicId };
}
