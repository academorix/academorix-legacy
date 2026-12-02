// @ts-check
/**
 * Reads the Encore application metadata (ACA-3137, Plan B self-hosted staging).
 *
 * `encore debug meta --format json` is too large for the daemon's 16 MB gRPC limit on this app, so
 * we take `--format proto` and decode the few messages we need with a small wire-format reader.
 * Field numbers follow `proto/encore/parser/meta/v1/meta.proto` at the Encore version pinned in
 * `ENCORE_META_PROTO_VERSION`; `checkEncoreVersion` refuses any other CLI version so a renumbered
 * field can't silently produce a wrong infra config.
 *
 * Nothing here reads a secret value: the metadata carries secret NAMES only.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** The Encore release whose `meta.proto` field numbers this reader follows. */
export const ENCORE_META_PROTO_VERSION = "v1.58.8";

/**
 * A decoded protobuf message: field number → every value seen for it, in order.
 * Varints are `bigint`; length-delimited fields are `Buffer`s (strings and sub-messages alike).
 *
 * @typedef {Map<number, Array<bigint | Buffer>>} RawMessage
 */

/**
 * Decodes one protobuf message without a schema.
 *
 * @param {Buffer} buf the message bytes
 * @returns {RawMessage} the fields by number
 */
export function decodeMessage(buf) {
  /** @type {RawMessage} */
  const out = new Map();
  let i = 0;
  const varint = () => {
    let result = 0n;
    let shift = 0n;
    for (;;) {
      if (i >= buf.length) throw new Error("protobuf: truncated varint");
      const b = buf[i++];
      result |= BigInt(b & 0x7f) << shift;
      if ((b & 0x80) === 0) return result;
      shift += 7n;
    }
  };
  while (i < buf.length) {
    const key = varint();
    const field = Number(key >> 3n);
    const wire = Number(key & 7n);
    /** @type {bigint | Buffer} */
    let value;
    if (wire === 0) value = varint();
    else if (wire === 1) {
      value = buf.readBigUInt64LE(i);
      i += 8;
    } else if (wire === 2) {
      const len = Number(varint());
      value = buf.subarray(i, i + len);
      i += len;
    } else if (wire === 5) {
      value = BigInt(buf.readUInt32LE(i));
      i += 4;
    } else throw new Error(`protobuf: unsupported wire type ${wire} for field ${field}`);
    const list = out.get(field);
    if (list) list.push(value);
    else out.set(field, [value]);
  }
  return out;
}

/** @param {RawMessage} m @param {number} f @returns {string} the string field, "" when unset */
const str = (m, f) => {
  const v = m.get(f)?.at(-1);
  return Buffer.isBuffer(v) ? v.toString("utf8") : "";
};
/** @param {RawMessage} m @param {number} f @returns {string[]} the repeated string field */
const strs = (m, f) =>
  (m.get(f) ?? []).flatMap((v) => (Buffer.isBuffer(v) ? [v.toString("utf8")] : []));
/** @param {RawMessage} m @param {number} f @returns {RawMessage[]} the repeated message field */
const msgs = (m, f) =>
  (m.get(f) ?? []).flatMap((v) => (Buffer.isBuffer(v) ? [decodeMessage(v)] : []));
/** @param {RawMessage} m @param {number} f @returns {RawMessage | undefined} the message field */
const msg = (m, f) => msgs(m, f).at(-1);
/** @param {RawMessage} m @param {number} f @returns {number} the integer field, 0 when unset */
const num = (m, f) => {
  const v = m.get(f)?.at(-1);
  return typeof v === "bigint" ? Number(v) : 0;
};
/** @param {RawMessage} m @param {number} f @returns {boolean} the bool field */
const bool = (m, f) => num(m, f) !== 0;

/**
 * One migration file of an Encore SQL database.
 *
 * @typedef {{ filename: string; number: number; description: string }} Migration
 */

/**
 * The parts of the Encore metadata the self-host scripts use.
 *
 * @typedef {object} AppMeta
 * @property {Array<{ name: string; relPath: string; databases: string[]; endpoints: Endpoint[] }>} services
 * @property {Array<{ name: string; migrationRelPath: string; migrations: Migration[]; allowNonSequential: boolean }>} databases
 * @property {Array<{ name: string; subscriptions: Array<{ name: string; service: string }> }>} topics
 * @property {string[]} cacheClusters
 * @property {Array<{ name: string; public: boolean; versioned: boolean }>} buckets
 * @property {string[]} secrets every secret name declared anywhere in the app, sorted
 * @property {Array<{ id: string; title: string; schedule: string; endpoint: string; service: string }>} crons
 * @property {string[]} gateways
 */

/**
 * One API endpoint of a service.
 *
 * @typedef {{ name: string; service: string; access: "private" | "public" | "auth"; path: string; methods: string[] }} Endpoint
 */

/** @type {Record<number, Endpoint["access"]>} */
const ACCESS = { 0: "private", 1: "public", 2: "auth" };

/**
 * Renders an RPC's `Path` message as Encore writes it (`/a/:id/*rest`).
 *
 * @param {RawMessage | undefined} p the Path message
 * @returns {string} the path
 */
function renderPath(p) {
  if (!p) return "";
  const prefix = { 0: "", 1: ":", 2: "*", 3: "!" };
  return (
    "/" +
    msgs(p, 1)
      .map((s) => `${prefix[/** @type {0|1|2|3} */ (num(s, 1))] ?? ""}${str(s, 2)}`)
      .join("/")
  );
}

/**
 * Decodes `encore debug meta --format proto` output into {@link AppMeta}.
 *
 * @param {Buffer} buf the `Data` message bytes
 * @returns {AppMeta} the decoded metadata
 */
export function parseMeta(buf) {
  const data = decodeMessage(buf);
  // Data: pkgs=4 svcs=5 cron_jobs=7 pubsub_topics=9 cache_clusters=11 sql_databases=14 gateways=15 buckets=17
  const pkgs = msgs(data, 4).map((p) => ({
    relPath: str(p, 1),
    service: str(p, 4),
    secrets: strs(p, 5),
  }));
  const services = msgs(data, 5).map((s) => {
    const name = str(s, 1);
    return {
      name,
      relPath: str(s, 2),
      databases: strs(s, 5),
      // RPC: name=1 service_name=3 access_type=4 path=9 http_methods=10
      endpoints: msgs(s, 3).map((r) => ({
        name: str(r, 1),
        service: str(r, 3) || name,
        access: ACCESS[num(r, 4)] ?? "private",
        path: renderPath(msg(r, 9)),
        methods: strs(r, 10),
      })),
    };
  });
  const svcByPkg = new Map(pkgs.map((p) => [p.relPath, p.service]));
  /** @param {RawMessage} m @returns {Migration} */
  const migration = (m) => ({ filename: str(m, 1), number: num(m, 2), description: str(m, 3) });
  return {
    services,
    // SQLDatabase: name=1 migration_rel_path=3 migrations=4 allow_non_sequential_migrations=5
    databases: msgs(data, 14).map((d) => ({
      name: str(d, 1),
      migrationRelPath: str(d, 3),
      migrations: msgs(d, 4)
        .map(migration)
        .sort((a, b) => a.number - b.number),
      allowNonSequential: bool(d, 5),
    })),
    // PubSubTopic: name=1 subscriptions=7 (Subscription: name=1 service_name=2)
    topics: msgs(data, 9).map((t) => ({
      name: str(t, 1),
      subscriptions: msgs(t, 7).map((s) => ({ name: str(s, 1), service: str(s, 2) })),
    })),
    cacheClusters: msgs(data, 11).map((c) => str(c, 1)),
    // Bucket: name=1 versioned=3 public=4
    buckets: msgs(data, 17).map((b) => ({
      name: str(b, 1),
      versioned: bool(b, 3),
      public: bool(b, 4),
    })),
    secrets: [...new Set(pkgs.flatMap((p) => p.secrets))].sort(),
    // CronJob: id=1 title=2 schedule=4 endpoint=5 (QualifiedName: pkg=1 name=2)
    crons: msgs(data, 7).map((c) => {
      const ep = msg(c, 5);
      const pkg = ep ? str(ep, 1) : "";
      return {
        id: str(c, 1),
        title: str(c, 2),
        schedule: str(c, 4),
        endpoint: ep ? str(ep, 2) : "",
        service: svcByPkg.get(pkg) ?? pkg,
      };
    }),
    gateways: msgs(data, 15).map((g) => str(g, 1)),
  };
}

/**
 * Refuses an Encore CLI whose metadata layout this reader was not written for.
 *
 * @param {string} versionOutput the output of `encore version`
 * @returns {void}
 */
export function checkEncoreVersion(versionOutput) {
  const m = /encore version (v\d+\.\d+\.\d+)/.exec(versionOutput);
  if (!m || m[1] !== ENCORE_META_PROTO_VERSION) {
    throw new Error(
      `encore-meta: written for Encore ${ENCORE_META_PROTO_VERSION} meta.proto, found ${m?.[1] ?? "unknown"}; ` +
        "re-check the field numbers in lib/encore-meta.mjs, then bump ENCORE_META_PROTO_VERSION",
    );
  }
}

/**
 * Loads the metadata: from a saved `--format proto` file, or by asking the Encore CLI in `appRoot`.
 *
 * @param {{ appRoot: string; metaFile?: string }} opts the Encore app root (`services/`) and an optional saved file
 * @returns {AppMeta} the decoded metadata
 */
export function loadMeta({ appRoot, metaFile }) {
  if (metaFile) return parseMeta(readFileSync(metaFile));
  checkEncoreVersion(execFileSync("encore", ["version"], { cwd: appRoot, encoding: "utf8" }));
  const buf = execFileSync("encore", ["debug", "meta", "--format", "proto"], {
    cwd: appRoot,
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  });
  return parseMeta(buf);
}
