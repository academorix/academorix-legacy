import { ID_PREFIX, type Id, type IdKind } from "@academorix/domain";

import { isUuid, uuidv7 } from "./uuid";

/*
 * Public ids: `<prefix>_<26 Crockford base32 chars>` encoding the row's 128-bit UUID.
 * The mapping is reversible, so the database keeps a native `uuid` column while every id
 * that leaves the API carries its kind (`ath_…`). A mismatched prefix is rejected before any
 * query runs.
 */

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const DECODE = new Map([...ALPHABET].map((c, i) => [c, i] as const));

export class InvalidIdError extends Error {
  constructor(
    readonly kind: IdKind,
    readonly value: string,
  ) {
    super(`Expected a ${kind} id (${ID_PREFIX[kind]}_…)`);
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

/** The public id for a row's UUID. */
export function toPublicId<K extends IdKind>(kind: K, uuid: string): Id<K> {
  if (!isUuid(uuid)) throw new Error(`toPublicId: not a uuid`);
  return `${ID_PREFIX[kind]}_${encode(uuid.toLowerCase())}` as Id<K>;
}

/** The row UUID behind a public id; throws `InvalidIdError` on a wrong prefix or body. */
export function fromPublicId(kind: IdKind, value: string): string {
  const prefix = `${ID_PREFIX[kind]}_`;
  const uuid = value.startsWith(prefix) ? decode(value.slice(prefix.length)) : null;
  if (!uuid) throw new InvalidIdError(kind, value);
  return uuid;
}

/** `fromPublicId` that answers null instead of throwing. */
export function tryFromPublicId(kind: IdKind, value: string): string | null {
  try {
    return fromPublicId(kind, value);
  } catch {
    return null;
  }
}

/** A fresh UUIDv7 row id as a public id. */
export function newPublicId<K extends IdKind>(kind: K): Id<K> {
  return toPublicId(kind, uuidv7());
}
