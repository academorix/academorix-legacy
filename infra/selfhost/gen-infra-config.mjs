#!/usr/bin/env node
// @ts-check
/**
 * Generates the self-hosted Encore infra config and its companions from the app's metadata
 * (ACA-3137, Plan B self-hosted staging). Never hand-edit the outputs: re-run this script.
 *
 *   node infra/selfhost/gen-infra-config.mjs                       # compose profile → infra/selfhost/out/
 *   node infra/selfhost/gen-infra-config.mjs --profile r2 --s3-endpoint https://<acct>.r2.cloudflarestorage.com \
 *     --s3-access-key-id <R2 access key ID> --bucket-prefix academorix-staging-selfhost-
 *   node infra/selfhost/gen-infra-config.mjs --meta-file meta.pb   # from a saved `encore debug meta --format proto`
 *   node infra/selfhost/gen-infra-config.mjs --write-docs          # also refresh app.env.example and CRONS.md (committed)
 *
 * Outputs (in --out, default infra/selfhost/out/, untracked):
 *   infra-config.json   Encore infra config (https://encore.dev/schemas/infra.schema.json): one Postgres
 *                       database per Encore database on one server, Redis for every cache cluster, NSQ for
 *                       every topic + subscription, S3-compatible object storage (MinIO or R2), and the
 *                       secrets as {"$env": "SECRET_JSON"} (one JSON object, name → value, which up.sh loads
 *                       from SSM by path, as production-selfhost's academorix-up) — env var NAMES only.
 *   env-name            the exact Encore environment name (--env-name: production-selfhost, or staging-selfhost,
 *                       the default), one line; build-image.sh bakes it into the migration image.
 *   migrations.tsv      `<db>\t<number>\t<path under services/>` in apply order, read by migrate.sh.
 *   buckets.tsv         `<physical bucket>\t<public|private>`, read by the compose minio-init step.
 *   crons.json          every cron job with its endpoint's path and access.
 *   scheduler.crontab   the compose scheduler's table (CRONS.md "How the crons run"): one line per job of
 *                       the D7 minimum set, each calling the cron gateway by name. No key or URL in it.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { loadMeta } from "./lib/encore-meta.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../..");

/**
 * Generator options; every value is a host name, a URL or an env var NAME, never a credential.
 *
 * @typedef {object} Options
 * @property {"compose" | "r2"} profile object storage flavour
 * @property {string} appRoot the Encore app root
 * @property {string | undefined} metaFile a saved `encore debug meta --format proto`
 * @property {string} out output folder
 * @property {string} envName Encore environment name
 * @property {"development" | "production" | "test" | "ephemeral"} envType Encore environment type
 * @property {string} cloud Encore cloud name reported to the app
 * @property {string} baseUrl public base URL of the API
 * @property {string} sqlHost Postgres host:port
 * @property {string} dbUser the app's Postgres role (NOSUPERUSER, NOBYPASSRLS: RLS FORCE must bite)
 * @property {string} redisHost Redis host:port
 * @property {string} nsqHost nsqd host:port
 * @property {string} s3Endpoint S3-compatible endpoint
 * @property {string} s3Region S3 region ("auto" for R2)
 * @property {string} s3AccessKeyId the app's object-storage access key ID. Encore 1.58.8 reads this field as
 *   a plain string (an {"$env"} reference fails the build), so it is baked into the image; it is an
 *   identifier, not a credential. The secret key stays an env reference.
 * @property {string} bucketPrefix prefix of every physical bucket name
 * @property {string} publicBaseUrl public URL root for public buckets (`<root>/<bucket>`)
 * @property {boolean} writeDocs also write the committed app.env.example and CRONS.md table
 */

/**
 * The two self-hosted Encore environment names, exactly (ACA-3982 wave r4, CTO 3 Dec). The backend
 * reads its environment name from the image (`appMeta().environment.name` is this config's `env_name`,
 * baked in by `encore build docker`; no environment variable sets it), and its boot check lets a
 * container with `ACADEMORIX_SELFHOST=1` start only under one of these, so an image built under any
 * other name would never boot on a self-host. Written out; a test holds it equal to the region model's
 * `SELFHOST_ENV_NAMES` (packages/academorix/domain data-regions.ts).
 */
export const SELFHOST_ENV_NAMES = Object.freeze(["production-selfhost", "staging-selfhost"]);

/**
 * Parses `--flag value` arguments over the compose defaults.
 *
 * @param {string[]} argv the arguments after the script name
 * @returns {Options} the options
 */
export function parseArgs(argv) {
  /** @type {Options} */
  const o = {
    profile: "compose",
    appRoot: join(REPO, "services"),
    metaFile: undefined,
    out: join(HERE, "out"),
    envName: "staging-selfhost",
    envType: "development",
    cloud: "aws",
    baseUrl: "https://staging-selfhost.academorix.com",
    sqlHost: "postgres:5432",
    dbUser: "academorix_app",
    redisHost: "redis:6379",
    nsqHost: "nsqd:4150",
    s3Endpoint: "http://minio:9000",
    s3Region: "us-east-1",
    s3AccessKeyId: "academorix-app",
    bucketPrefix: "staging-selfhost-",
    publicBaseUrl: "http://localhost:9000",
    writeDocs: false,
  };
  /** @type {Record<string, keyof Options>} */
  const flags = {
    "--profile": "profile",
    "--app-root": "appRoot",
    "--meta-file": "metaFile",
    "--out": "out",
    "--env-name": "envName",
    "--env-type": "envType",
    "--cloud": "cloud",
    "--base-url": "baseUrl",
    "--sql-host": "sqlHost",
    "--db-user": "dbUser",
    "--redis-host": "redisHost",
    "--nsq-host": "nsqHost",
    "--s3-endpoint": "s3Endpoint",
    "--s3-region": "s3Region",
    "--s3-access-key-id": "s3AccessKeyId",
    "--bucket-prefix": "bucketPrefix",
    "--public-base-url": "publicBaseUrl",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--write-docs") {
      o.writeDocs = true;
      continue;
    }
    const key = flags[a];
    const v = argv[i + 1];
    if (!key || v === undefined)
      throw new Error(`gen-infra-config: unknown or incomplete argument ${a}`);
    /** @type {Record<string, unknown>} */ (o)[key] = v;
    i++;
  }
  if (o.profile !== "compose" && o.profile !== "r2") throw new Error("--profile is compose or r2");
  if (o.profile === "r2") {
    if (o.s3Endpoint.includes("minio"))
      throw new Error(
        "--profile r2 needs --s3-endpoint https://<account>.r2.cloudflarestorage.com",
      );
    if (o.s3Region === "us-east-1") o.s3Region = "auto";
    if (o.s3AccessKeyId === "academorix-app")
      throw new Error("--profile r2 needs --s3-access-key-id <the R2 token's access key ID>");
  }
  if (!["development", "production", "test", "ephemeral"].includes(o.envType))
    throw new Error("bad --env-type");
  if (!SELFHOST_ENV_NAMES.includes(o.envName))
    throw new Error(
      `--env-name must be exactly ${SELFHOST_ENV_NAMES.join(" or ")}: the self-host boot check refuses an image built under any other name (ACA-3982)`,
    );
  return o;
}

/**
 * The env var that carries every Encore secret at runtime: one JSON object `{"<Name>": "<value>"}`,
 * loaded from the SSM SecureStrings under `/academorix/selfhost/<stage>/secrets/` (staging: up.sh;
 * production: academorix-up). Same contract on both stacks (RUNBOOK-PROD.md §1).
 */
export const SECRETS_ENV = "SECRET_JSON";

/** SSM path of one stage's Encore secrets (one SecureString per `secret("Name")`). */
export const secretsPath = (/** @type {string} */ stage) => `/academorix/selfhost/${stage}/secrets`;

/** Env vars the infra config itself references (names only). */
export const INFRA_ENV = {
  dbPassword: "DB_APP_PASSWORD",
  redisPassword: "REDIS_PASSWORD",
  s3SecretAccessKey: "OBJECT_STORAGE_SECRET_ACCESS_KEY",
};

/** A name NSQ accepts for a topic or channel. */
const NSQ_NAME = /^[.a-zA-Z0-9_-]{1,64}$/;

/**
 * Builds the infra config from the metadata.
 *
 * @param {import("./lib/encore-meta.mjs").AppMeta} meta the app metadata
 * @param {Options} o the options
 * @param {string} appId the Encore app id
 * @returns {Record<string, unknown>} the infra config
 */
export function buildInfraConfig(meta, o, appId) {
  /** @type {Record<string, unknown>} */
  const databases = {};
  for (const db of meta.databases) {
    databases[db.name] = {
      name: db.name,
      username: o.dbUser,
      password: { $env: INFRA_ENV.dbPassword },
      max_connections: 8,
      min_connections: 0,
    };
  }
  /** @type {Record<string, unknown>} */
  const redis = {};
  meta.cacheClusters.forEach((name, i) => {
    redis[name] = {
      host: o.redisHost,
      database_index: i,
      auth: { type: "auth_string", auth_string: { $env: INFRA_ENV.redisPassword } },
      tls_config: { disabled: true },
      max_connections: 20,
      min_connections: 0,
    };
  });
  /** @type {Record<string, unknown>} */
  const topics = {};
  for (const t of meta.topics) {
    if (!NSQ_NAME.test(t.name)) throw new Error(`topic ${t.name} is not a valid NSQ topic name`);
    /** @type {Record<string, unknown>} */
    const subscriptions = {};
    for (const s of t.subscriptions) {
      if (!NSQ_NAME.test(s.name))
        throw new Error(`subscription ${s.name} is not a valid NSQ channel name`);
      subscriptions[s.name] = { name: s.name };
    }
    topics[t.name] = { name: t.name, subscriptions };
  }
  /** @type {Record<string, unknown>} */
  const buckets = {};
  for (const b of meta.buckets) {
    const name = physicalBucket(b.name, o);
    buckets[b.name] = b.public ? { name, public_base_url: `${o.publicBaseUrl}/${name}` } : { name };
  }
  return {
    $schema: "https://encore.dev/schemas/infra.schema.json",
    metadata: {
      app_id: appId,
      env_name: o.envName,
      env_type: o.envType,
      cloud: o.cloud,
      base_url: o.baseUrl,
    },
    log_config: "info",
    graceful_shutdown: { total: 30, shutdown_hooks: 10, handlers: 20 },
    sql_servers: [{ host: o.sqlHost, tls_config: { disabled: true }, databases }],
    redis,
    pubsub: [{ type: "nsq", hosts: o.nsqHost, topics }],
    object_storage: [
      {
        type: "s3",
        region: o.s3Region,
        endpoint: o.s3Endpoint,
        access_key_id: o.s3AccessKeyId,
        secret_access_key: { $env: INFRA_ENV.s3SecretAccessKey },
        buckets,
      },
    ],
    secrets: { $env: SECRETS_ENV },
  };
}

/**
 * The physical bucket name for an Encore bucket (lowercase, ≤ 63 characters, S3 rules).
 *
 * @param {string} encoreName the bucket name in code
 * @param {Options} o the options
 * @returns {string} the physical name
 */
export function physicalBucket(encoreName, o) {
  const name = `${o.bucketPrefix}${encoreName}`.toLowerCase();
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(name))
    throw new Error(`bucket name ${name} breaks S3 naming rules`);
  return name;
}

/**
 * The migration plan: every migration of every database, in apply order, with its path under the app
 * root. Refuses duplicate numbers (Encore would too).
 *
 * @param {import("./lib/encore-meta.mjs").AppMeta} meta the app metadata
 * @returns {string} TSV lines `<db>\t<number>\t<relative path>`
 */
export function migrationPlan(meta) {
  const lines = [];
  for (const db of [...meta.databases].sort((a, b) => a.name.localeCompare(b.name))) {
    const seen = new Set();
    for (const m of db.migrations) {
      if (seen.has(m.number))
        throw new Error(`database ${db.name}: migration number ${m.number} appears twice`);
      seen.add(m.number);
      if (/[\t\n]/.test(m.filename + db.migrationRelPath))
        throw new Error(`database ${db.name}: bad path`);
      lines.push(`${db.name}\t${m.number}\t${db.migrationRelPath}/${m.filename}`);
    }
  }
  return lines.join("\n") + "\n";
}

/**
 * Every cron job with its endpoint's path and access type.
 *
 * @param {import("./lib/encore-meta.mjs").AppMeta} meta the app metadata
 * @returns {Array<{ id: string; title: string; schedule: string; service: string; endpoint: string; path: string; access: string }>} the jobs
 */
export function cronList(meta) {
  const eps = new Map(
    meta.services.flatMap((s) => s.endpoints.map((e) => [`${e.service}.${e.name}`, e])),
  );
  return meta.crons.map((c) => {
    const e = eps.get(`${c.service}.${c.endpoint}`);
    return {
      id: c.id,
      title: c.title,
      schedule: c.schedule.replace(/^schedule:/, "").replace(/^every:(\d+)$/, "every $1 min"),
      service: c.service,
      endpoint: c.endpoint,
      path: e?.path ?? "",
      access: e?.access ?? "unknown",
    };
  });
}

/**
 * The cron jobs self-hosted staging runs: the D7 click-through minimum set the CTO accepted (CRONS.md
 * "The minimum set for the D7 click-through"). Required first, then recommended. Every other job stays
 * off on this stack of test data.
 */
export const STAGING_CRONS = [
  "tenancy-workflows",
  "notifications-deliveries",
  "notifications-workflows",
  "notifications-background-jobs",
  "files-scan-sweep",
  "config-pubsub-canary",
  "iam-grant-outbox-relay",
  "commerce-outbox-relay",
  "attendance-outbox-relay",
  "development-outbox-relay",
  "people-facts-sweep",
  "tenancy-demo-seed-recover",
  "scheduling-waitlist-offers",
  "website-publish-due-pages",
];

/** A cron name goes into a URL path and a lock file name: lower-case words and hyphens only. */
const CRON_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * An Encore schedule as a five-field crontab expression in UTC. `every N min` must divide 24 h; Encore
 * runs it on the series that starts at midnight UTC, which is what these expressions give.
 *
 * @param {string} schedule `every N min` (as cronList writes it) or a five-field cron expression
 * @returns {string} the crontab expression
 */
export function toCrontab(schedule) {
  const every = /^every (\d+) min$/.exec(schedule);
  if (every) {
    const n = Number(every[1]);
    if (n <= 0 || (24 * 60) % n !== 0) throw new Error(`"${schedule}" does not divide 24 h`);
    if (n === 1) return "* * * * *";
    if (n < 60) return `*/${n} * * * *`;
    const hours = n / 60;
    if (!Number.isInteger(hours)) throw new Error(`"${schedule}" is not a whole number of hours`);
    if (hours === 1) return "0 * * * *";
    if (hours === 24) return "0 0 * * *";
    return `0 */${hours} * * *`;
  }
  const fields = schedule.trim().split(/\s+/);
  if (fields.length !== 5 || !fields.every((f) => /^[0-9*/,-]+$/.test(f)))
    throw new Error(`"${schedule}" is neither "every N min" nor a five-field cron expression`);
  return fields.join(" ");
}

/**
 * The compose scheduler's crontab (supercronic, UTC): one line per job of STAGING_CRONS, each running
 * `cron-call <name>`, which POSTs /internal/cron/<name> to the cron gateway with the key header. Refuses
 * a set job the metadata no longer has, so a renamed job is never dropped silently.
 *
 * @param {ReturnType<typeof cronList>} crons the cron list
 * @returns {string} the crontab
 */
export function schedulerCrontab(crons) {
  const byId = new Map(crons.map((c) => [c.id, c]));
  const missing = STAGING_CRONS.filter((id) => !byId.has(id));
  if (missing.length > 0)
    throw new Error(`STAGING_CRONS names jobs the app no longer has: ${missing.join(", ")}`);
  const lines = [
    "# GENERATED by infra/selfhost/gen-infra-config.mjs (STAGING_CRONS). Never edit by hand.",
    "# supercronic runs it in UTC; each line calls POST /internal/cron/<name> on the cron gateway.",
  ];
  for (const id of STAGING_CRONS) {
    const c = /** @type {ReturnType<typeof cronList>[number]} */ (byId.get(id));
    if (!CRON_NAME.test(id)) throw new Error(`cron name ${id} is not lower-case words and hyphens`);
    lines.push(
      `# ${c.service}.${c.endpoint} (${c.schedule})`,
      `${toCrontab(c.schedule)} /usr/local/bin/cron-call ${id}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

/**
 * The committed `app.env.example`. app.env holds NON-SECRET app config only (none today); no Encore
 * secret is ever written into it (up.sh refuses one). The secrets come from SSM by NAME into
 * SECRET_JSON, so this file lists their parameter NAMES as comment lines: no `NAME=` entry, nothing
 * a secret scanner can read as a key and a value.
 *
 * @param {import("./lib/encore-meta.mjs").AppMeta} meta the app metadata
 * @returns {string} the file
 */
export function appEnvExample(meta) {
  const path = secretsPath("staging");
  return [
    "# Generated by infra/selfhost/gen-infra-config.mjs --write-docs. NAMES ONLY: never put a value in this file.",
    "# Copy to an untracked app.env (chmod 600) on the host. It holds NON-SECRET app config only (none today):",
    "# no Encore secret is ever written into it, and up.sh refuses an app.env with a SECRET_ line.",
    "#",
    `# The app's Encore secrets (${meta.secrets.length}) are SSM SecureStrings, read by NAME: up.sh loads every`,
    `# parameter under ${path}/ into ${SECRETS_ENV} (a tmpfs env file) and infra-config.json`,
    `# reads {"$env": "${SECRETS_ENV}"}. One parameter per name below, ${path}/<Name>. Staging holds`,
    "# test data: test-mode values only; a provider whose parameter is absent stays off.",
    "#",
    ...meta.secrets.map((s) => `#   ${s}`),
    "",
  ].join("\n");
}

const CRONS_BEGIN = "<!-- BEGIN GENERATED CRON LIST (gen-infra-config.mjs --write-docs) -->";
const CRONS_END = "<!-- END GENERATED CRON LIST -->";

/**
 * Replaces the generated cron table in CRONS.md.
 *
 * @param {string} doc the current CRONS.md
 * @param {ReturnType<typeof cronList>} crons the cron list
 * @returns {string} the new CRONS.md
 */
export function withCronTable(doc, crons) {
  const b = doc.indexOf(CRONS_BEGIN);
  const e = doc.indexOf(CRONS_END);
  if (b < 0 || e < b) throw new Error("CRONS.md lacks the generated-list markers");
  const esc = (/** @type {string} */ s) => s.replaceAll("|", "\\|");
  const rows = crons.map(
    (c) =>
      `| ${c.service} | \`${c.id}\` | ${esc(c.schedule)} | \`${c.path}\` | ${c.access} | ${esc(c.title)} |`,
  );
  const table = [
    `${crons.length} cron jobs.`,
    "",
    "| Service | Job | Schedule | Endpoint path | Access | What it does |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
  return `${doc.slice(0, b + CRONS_BEGIN.length)}\n\n${table}\n\n${doc.slice(e)}`;
}

/**
 * The compose file names one MinIO network alias per bucket (virtual-host-style requests); refuse to
 * generate a config whose buckets the stack would not answer for.
 *
 * @param {import("./lib/encore-meta.mjs").AppMeta} meta the app metadata
 * @param {Options} o the options
 * @returns {void}
 */
export function checkComposeAliases(meta, o) {
  const compose = readFileSync(join(HERE, "docker-compose.yml"), "utf8");
  const missing = meta.buckets
    .map((b) => `${physicalBucket(b.name, o)}.minio`)
    .filter((a) => !compose.includes(`- ${a}`));
  if (missing.length > 0) {
    throw new Error(`docker-compose.yml: add these minio network aliases: ${missing.join(", ")}`);
  }
}

/**
 * Runs the generator.
 *
 * @param {string[]} argv the arguments after the script name
 * @returns {void}
 */
export function main(argv) {
  const o = parseArgs(argv);
  const appFile = JSON.parse(readFileSync(join(o.appRoot, "encore.app"), "utf8"));
  const meta = loadMeta({ appRoot: o.appRoot, metaFile: o.metaFile });
  if (meta.databases.length === 0)
    throw new Error("no databases in the metadata: wrong --app-root?");
  mkdirSync(o.out, { recursive: true });
  const config = buildInfraConfig(meta, o, appFile.id);
  writeFileSync(join(o.out, "infra-config.json"), `${JSON.stringify(config, null, 2)}\n`);
  writeFileSync(join(o.out, "env-name"), `${o.envName}\n`);
  writeFileSync(join(o.out, "migrations.tsv"), migrationPlan(meta));
  if (o.profile === "compose") checkComposeAliases(meta, o);
  const bucketLines = meta.buckets.map(
    (b) => `${physicalBucket(b.name, o)}\t${b.public ? "public" : "private"}`,
  );
  writeFileSync(join(o.out, "buckets.tsv"), bucketLines.join("\n") + "\n");
  const crons = cronList(meta);
  writeFileSync(join(o.out, "crons.json"), `${JSON.stringify(crons, null, 2)}\n`);
  writeFileSync(join(o.out, "scheduler.crontab"), schedulerCrontab(crons));
  if (o.writeDocs) {
    writeFileSync(join(HERE, "app.env.example"), appEnvExample(meta));
    const cronsMd = join(HERE, "CRONS.md");
    writeFileSync(cronsMd, withCronTable(readFileSync(cronsMd, "utf8"), crons));
  }
  const subs = meta.topics.reduce((n, t) => n + t.subscriptions.length, 0);
  process.stdout.write(
    `infra-config: ${meta.databases.length} databases, ${meta.cacheClusters.length} cache clusters, ` +
      `${meta.topics.length} topics / ${subs} subscriptions, ${meta.buckets.length} buckets, ` +
      `${meta.secrets.length} secrets (env names only), ${crons.length} crons → ${o.out}\n`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
