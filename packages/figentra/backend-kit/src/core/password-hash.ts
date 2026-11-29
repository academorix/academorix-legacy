import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

/*
 * Password hashing for the few places a server keeps a shared password it must check later (an
 * academy website's preview password, ACA site visibility). scrypt from node:crypto (memory-hard,
 * no native dependency), a fresh 16-byte salt per hash, the cost written into the stored string so
 * a later, dearer cost can still read the old hashes (`needsRehash` says when to re-hash on the next
 * good password).
 *
 *   scrypt$<N>$<r>$<p>$<salt, base64url>$<hash, base64url>
 *
 * The plain password is never stored, returned or logged: `hashPassword` answers only the string
 * above and `verifyPassword` only a yes or no, compared in constant time. A malformed stored value
 * is a no, never a throw, so a corrupted row can never let anyone in.
 *
 * Member sign-in passwords are NOT hashed here: identity's auth library owns those.
 */

/** scrypt's cost parameters. `N` is a power of two. */
export interface ScryptCost {
  N: number;
  r: number;
  p: number;
}

/**
 * The default: N = 2^15, r = 8, p = 1 (about 32 MiB and tens of milliseconds per hash on a server
 * core, OWASP's scrypt floor is N = 2^17 with r = 8 for member passwords; a site preview password
 * is checked behind a per-network limit, so the default trades a little cost for latency).
 */
export const DEFAULT_SCRYPT_COST: ScryptCost = { N: 2 ** 15, r: 8, p: 1 };

/** The length of the derived key and of the salt, in bytes. */
const KEY_BYTES = 32;
const SALT_BYTES = 16;

/** Longer than this is refused before any hashing (a megabyte password is a denial of service). */
export const PASSWORD_HASH_MAX_INPUT = 1024;

const SCHEME = "scrypt";

function derive(password: string, salt: Buffer, cost: ScryptCost): Promise<Buffer> {
  const options: ScryptOptions = {
    N: cost.N,
    r: cost.r,
    p: cost.p,
    // scrypt needs 128 * N * r bytes; allow twice that so the default never trips Node's 32 MiB cap.
    maxmem: 256 * cost.N * cost.r,
  };
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFC"), salt, KEY_BYTES, options, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

const isPowerOfTwo = (n: number) => Number.isInteger(n) && n > 1 && (n & (n - 1)) === 0;

function checkCost(cost: ScryptCost): void {
  if (!isPowerOfTwo(cost.N) || cost.N > 2 ** 20)
    throw new Error("password hash: N must be a power of two up to 2^20");
  if (!Number.isInteger(cost.r) || cost.r < 1 || cost.r > 32)
    throw new Error("password hash: r must be 1 to 32");
  if (!Number.isInteger(cost.p) || cost.p < 1 || cost.p > 16)
    throw new Error("password hash: p must be 1 to 16");
}

/** The stored form of `password`: scheme, cost, salt and hash, never the password itself. */
export async function hashPassword(
  password: string,
  cost: ScryptCost = DEFAULT_SCRYPT_COST,
): Promise<string> {
  if (typeof password !== "string" || password.length === 0)
    throw new Error("password hash: an empty password is not hashed");
  if (password.length > PASSWORD_HASH_MAX_INPUT)
    throw new Error("password hash: the password is too long");
  checkCost(cost);
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt, cost);
  return [
    SCHEME,
    cost.N,
    cost.r,
    cost.p,
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

interface Parsed {
  cost: ScryptCost;
  salt: Buffer;
  key: Buffer;
}

/** The parts of a stored hash, or null when it is not one this module wrote. */
function parse(stored: string): Parsed | null {
  if (typeof stored !== "string") return null;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== SCHEME) return null;
  const [, n, r, p, salt, key] = parts;
  const cost = { N: Number(n), r: Number(r), p: Number(p) };
  try {
    checkCost(cost);
  } catch {
    return null;
  }
  if (!/^[A-Za-z0-9_-]+$/.test(salt ?? "") || !/^[A-Za-z0-9_-]+$/.test(key ?? "")) return null;
  const saltBytes = Buffer.from(salt ?? "", "base64url");
  const keyBytes = Buffer.from(key ?? "", "base64url");
  if (saltBytes.length < SALT_BYTES || keyBytes.length !== KEY_BYTES) return null;
  return { cost, salt: saltBytes, key: keyBytes };
}

/** True when the stored string is a hash this module can check. */
export const isPasswordHash = (stored: string | null | undefined): boolean =>
  !!stored && parse(stored) !== null;

/**
 * Whether `password` matches `stored`, in constant time over the derived key. Any malformed input
 * (an empty or overlong password, a value this module did not write) is false.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (typeof password !== "string" || password.length === 0) return false;
  if (password.length > PASSWORD_HASH_MAX_INPUT) return false;
  const parsed = parse(stored);
  if (!parsed) return false;
  const key = await derive(password, parsed.salt, parsed.cost);
  return key.length === parsed.key.length && timingSafeEqual(key, parsed.key);
}

/** True when `stored` was made with a cost other than `cost` (re-hash on the next good password). */
export function needsRehash(stored: string, cost: ScryptCost = DEFAULT_SCRYPT_COST): boolean {
  const parsed = parse(stored);
  if (!parsed) return true;
  return parsed.cost.N !== cost.N || parsed.cost.r !== cost.r || parsed.cost.p !== cost.p;
}
