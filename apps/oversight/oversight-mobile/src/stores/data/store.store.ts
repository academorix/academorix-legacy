import {
  forgetKey,
  loadOrCreateKey,
  type RandomBytes,
  type SecretStore,
} from "../../functions/data/key-vault.function";
import {
  migrate,
  MigrationError,
  type Migration,
  MIGRATIONS,
} from "../../functions/data/migrations.function";
import { scalar, text, type CipherDriver, type SqlDriver } from "../../functions/data/sql.function";

/*
 * The phone's encrypted store: one SQLCipher file per install, opened for one signed-in official.
 *
 *   open      the key from the keychain (made on first use), the file under it, the cipher checked,
 *             the schema brought up to date, the owner checked
 *   refuse    an engine with no cipher (`no_cipher`): nothing is written, ever, in the clear
 *   recover   a file the key cannot read (the key was lost, the file changed) or one at a schema this
 *             build does not know is deleted and made again: what it held cannot be read anyway
 *   owner     the store is its official's. Another official's file (their session ended without a
 *             sign-out) is deleted with its key before this one's is made
 *   wipe      sign-out: the file is closed and deleted and the key is removed from the keychain
 *
 * The engine and the keychain are handed in (`DatabaseHost`, `SecretStore`), so this runs in node
 * against Node's SQLite in the tests and against SQLCipher on the phone (`native.ts`).
 */

/** Where the database file lives. */
export interface DatabaseHost {
  /** Opens (or creates) the file under the raw key; the key is the connection's first statement. */
  open(keyHex: string): Promise<CipherDriver>;
  /** Deletes the file. A file that is not there is not an error. */
  destroy(): Promise<void>;
}

export type StoreErrorCode = "no_cipher";

export class StoreError extends Error {
  readonly code: StoreErrorCode;
  constructor(code: StoreErrorCode, message: string) {
    super(message);
    this.name = "StoreError";
    this.code = code;
  }
}

/** What opening had to do, for the screen to say so (never what was in the file). */
export type StoreRecovery = "none" | "unreadable" | "too_new" | "other_owner";

export interface SecureStore {
  readonly db: SqlDriver;
  readonly ownerId: string;
  readonly recovered: StoreRecovery;
  /** The engine's cipher, as it answered. */
  readonly cipher: string;
  close(): Promise<void>;
}

export interface OpenStoreOptions {
  host: DatabaseHost;
  secrets: SecretStore;
  random: RandomBytes;
  /** The signed-in official the store is for (the session's id, never typed on the phone). */
  ownerId: string;
  migrations?: readonly Migration[];
}

const OWNER = "owner";

async function canRead(db: SqlDriver): Promise<boolean> {
  try {
    await scalar(db, "SELECT count(*) AS n FROM sqlite_master", "n");
    return true;
  } catch {
    return false;
  }
}

async function ownerOf(db: SqlDriver): Promise<string | null> {
  const rows = await db.all("SELECT value FROM meta WHERE key = ?", [OWNER]);
  const first = rows[0];
  return first ? text(first, "value") : null;
}

/** Deletes the file and forgets the key: nothing of the store is left on the phone. */
export async function wipeStore(host: DatabaseHost, secrets: SecretStore): Promise<void> {
  await host.destroy();
  await forgetKey(secrets);
}

export async function openSecureStore(options: OpenStoreOptions): Promise<SecureStore> {
  const { host, secrets, random, ownerId } = options;
  const migrations = options.migrations ?? MIGRATIONS;
  if (!ownerId) throw new Error("The store needs its official.");
  let recovered: StoreRecovery = "none";

  const openChecked = async (): Promise<{ db: CipherDriver; cipher: string }> => {
    const key = await loadOrCreateKey(secrets, random);
    // A key made now cannot read a file left from before (an older install, a lost keychain).
    if (key.fresh) await host.destroy();
    const db = await host.open(key.hex);
    const cipher = await db.cipherVersion();
    if (cipher === null) {
      await db.close();
      await host.destroy();
      throw new StoreError(
        "no_cipher",
        "This build has no encrypted database, so nothing is kept on the phone.",
      );
    }
    return { db, cipher };
  };

  const restart = async (why: StoreRecovery, db: CipherDriver) => {
    await db.close();
    await wipeStore(host, secrets);
    recovered = why;
    return openChecked();
  };

  let { db, cipher } = await openChecked();
  if (!(await canRead(db))) ({ db, cipher } = await restart("unreadable", db));
  try {
    await migrate(db, migrations);
  } catch (error) {
    if (!(error instanceof MigrationError) || error.code !== "too_new") {
      await db.close();
      throw error;
    }
    ({ db, cipher } = await restart("too_new", db));
    await migrate(db, migrations);
  }
  const owner = await ownerOf(db);
  if (owner !== null && owner !== ownerId) {
    ({ db, cipher } = await restart("other_owner", db));
    await migrate(db, migrations);
  }
  await db.run("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", [OWNER, ownerId]);

  return {
    db,
    ownerId,
    recovered,
    cipher,
    close: () => db.close(),
  };
}
