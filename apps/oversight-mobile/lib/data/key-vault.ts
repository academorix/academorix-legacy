/*
 * The database key: 32 random bytes made on the phone the first time the store opens, kept in the
 * system keychain / keystore (expo-secure-store, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`: readable only
 * while the phone is unlocked, never in a backup and never on another device), and deleted when the
 * official signs out. It is never written to a file, a log or the database itself.
 *
 * Pure: the keychain and the random bytes are handed in (`SecretStore`, `RandomBytes`), so the
 * tests run in node with fakes.
 */

/** The keychain as the data layer uses it. */
export interface SecretStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}

export type RandomBytes = (count: number) => Promise<Uint8Array>;

/** The keychain entry of the database key. */
export const DATABASE_KEY_NAME = "academorix.oversight.store.key.v1";

const KEY_BYTES = 32;
const HEX_KEY = /^[0-9a-f]{64}$/;

export class KeyVaultError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KeyVaultError";
  }
}

export function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

export interface DatabaseKey {
  hex: string;
  /** The key was made now: the database file, if any, was not written under it. */
  fresh: boolean;
}

/**
 * The key, made and kept on first use. A value in the keychain that is not a key (cut short,
 * changed) is replaced: the file it opened cannot be read any more and the store starts again.
 */
export async function loadOrCreateKey(
  secrets: SecretStore,
  random: RandomBytes,
): Promise<DatabaseKey> {
  const held = await secrets.get(DATABASE_KEY_NAME);
  if (held !== null && HEX_KEY.test(held)) return { hex: held, fresh: false };
  const bytes = await random(KEY_BYTES);
  if (bytes.length !== KEY_BYTES) throw new KeyVaultError("The phone gave too few random bytes.");
  // Thirty-two equal bytes is a broken source, not a key.
  if (bytes.every((b) => b === bytes[0]))
    throw new KeyVaultError("The phone's random bytes are not random.");
  const hex = toHex(bytes);
  await secrets.set(DATABASE_KEY_NAME, hex);
  // Read back: a keychain that did not keep it would leave a database nobody can open again.
  if ((await secrets.get(DATABASE_KEY_NAME)) !== hex)
    throw new KeyVaultError("The keychain did not keep the database key.");
  return { hex, fresh: true };
}

/** Forgets the key (sign-out): the file it opened is unreadable from now on, and is deleted too. */
export async function forgetKey(secrets: SecretStore): Promise<void> {
  await secrets.remove(DATABASE_KEY_NAME);
}
