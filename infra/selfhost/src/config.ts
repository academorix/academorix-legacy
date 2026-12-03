// Academorix file contract:
// Purpose: parameters, names and fixed facts of the production-selfhost CDK app (ACA-3137 part B), read from CDK context; every name another file, script or runbook relies on is defined here once.
// Boundary: no secret value and no account id lives here; the account comes from context (`-c account=`) or CDK_DEFAULT_ACCOUNT.
// Runtime: node
// Governing contract: infra/selfhost/RUNBOOK-PROD.md
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// The self-host marker's ONE definition (ACA-3982 wave r3): the region model's import-free file, read
// by path (infra/selfhost does not depend on the domain package; node strips the types at synth).
import {
  SELFHOST_ENV_NAME_VAR,
  SELFHOST_MARKER_NAME,
  SELFHOST_MARKER_VALUE,
} from "../../../packages/academorix/domain/src/core/platform/selfhost-marker.ts";

/** The only stage this app builds (part A, staging-selfhost, is docker compose, not CDK). */
export type SelfhostStage = "production";

/**
 * A region production-selfhost may run in. Residency rule: GCC only (owner decision, ADR 0044 §1):
 * me-central-1 (UAE). Written out, not computed from {@link GCC_REGIONS}. ACA-3982 wave r7 (CTO
 * 3 Dec): me-south-1 is not one: it is unreachable and runway.yaml `regions.data` does not list it,
 * so it is refused everywhere until it is reachable AND the owner signs it ({@link UNSIGNED_REGIONS}).
 */
export type GccRegion = "me-central-1";

/**
 * Every GCC region the stacks, the bootstrap policies and the secret sync accept. There is no
 * default region (ACA-3987): every synth, deploy and bootstrap names its region, {@link parseRegion}
 * refuses one without it.
 */
export const GCC_REGIONS = ["me-central-1"] as const satisfies readonly GccRegion[];

/**
 * The interim EU regions. AWS me-south-1 is unreachable and me-central-1 is impaired (3 Dec), so
 * the owner ruled, through the CTO on FIG-88 (3 Dec), that production goes to an EU region "until
 * we figure this out": eu-south-1 (Milan, the owner's choice, closer to the Gulf; an opt-in region).
 * It is OUTSIDE the GCC residency rule, so it is accepted only with `-c interimEu=true` and every
 * synth with it carries {@link interimEuWarning} naming the region. Written out, not computed from
 * {@link INTERIM_REGIONS}. ACA-3982 wave r6: eu-west-3 is not an interim region: the root
 * runway.yaml `regions.data` does not list it, it needs a new owner signature before any use, and
 * until then {@link parseRegion} refuses it with or without the flag ({@link UNSIGNED_REGIONS}).
 */
export type InterimRegion = "eu-south-1";

/** Every interim (non-GCC) region; each needs `-c interimEu=true`. */
export const INTERIM_REGIONS = ["eu-south-1"] as const satisfies readonly InterimRegion[];

/**
 * The ONE signed/unsigned region gate (ACA-3982 waves r6, r7): `infra/selfhost/unsigned-regions.txt`,
 * one region code per line (`#` lines are comments). The CDK app ({@link parseRegion}), bootstrap.sh,
 * build-image.sh and the SSM secret sync read that same file and refuse every region in it before
 * any AWS call, with or without any interim flag; the edge reader's and service-kit's written-out
 * allow lists are checked against it by a test. A missing or unreadable file fails closed.
 */
export const UNSIGNED_REGIONS_FILE = new URL("../unsigned-regions.txt", import.meta.url);

/**
 * Reads the gate file's text into its region codes.
 * @param text - the file's contents.
 * @throws when a non-comment line is not exactly one region code (a malformed gate never passes).
 */
export function parseUnsignedRegions(text: string): readonly string[] {
  const regions: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (line === "" || line.startsWith("#")) continue;
    if (!/^[a-z]+-[a-z]+-\d+$/.test(line))
      throw new Error(`unsigned-regions.txt: '${line}' is not one region code on its own line`);
    regions.push(line);
  }
  return regions;
}

/**
 * Regions refused everywhere until the owner signs them, read from {@link UNSIGNED_REGIONS_FILE}:
 * eu-west-3 (needs a new owner signature, wave r6) and me-south-1 (unreachable and unsigned, wave
 * r7). Signing one is a change to runway.yaml `regions.data` first, then to that file.
 */
export const UNSIGNED_REGIONS: readonly string[] = parseUnsignedRegions(
  readFileSync(UNSIGNED_REGIONS_FILE, "utf8"),
);

/** True when `region` is in the unsigned-region gate. */
export const isUnsignedRegion = (region: string): boolean => UNSIGNED_REGIONS.includes(region);

/** The refusal for an {@link UNSIGNED_REGIONS} entry (the same words in every script). */
export const unsignedRegionRefusal = (region: string): string =>
  `region: ${region} is refused: it needs a new owner signature before any use (runway.yaml regions.data does not list it; ACA-3982), with or without -c interimEu=true`;

/** A region a production-selfhost stack may be synthesised for: a GCC region, or an interim EU region. */
export type SelfhostRegion = GccRegion | InterimRegion;

/**
 * Every region a selfhost stack may run in: the GCC region and the interim EU region (never an
 * {@link UNSIGNED_REGIONS} entry).
 * The bootstrap has two global IAM document pairs (CTO, 3 Dec): the default pair allows
 * {@link GCC_REGIONS} only; the EU-interim pair (`*-eu-interim.json`, applied only by
 * `bootstrap.sh <eu> --interim-eu`) allows all of these. The interim gate lives in the scripts, in
 * {@link parseRegion} and in that choice of pair.
 */
export const SELFHOST_REGIONS = [
  ...GCC_REGIONS,
  ...INTERIM_REGIONS,
] as const satisfies readonly SelfhostRegion[];

/**
 * The refusal when no region is given (ACA-3987, CTO 3 Dec): the self-host region is REQUIRED. There
 * is no default, so a synth, a deploy or a bootstrap never lands in a region nobody named.
 */
export const REGION_REQUIRED = `region: -c region=<region> is required, there is no default (ACA-3987). Name one of ${GCC_REGIONS.join(", ")} (GCC), or ${INTERIM_REGIONS.join(", ")} with -c interimEu=true`;

/** True for an interim EU region (outside the GCC). */
export const isInterimRegion = (r: SelfhostRegion): r is InterimRegion =>
  INTERIM_REGIONS.some((i) => i === r);

/**
 * The interim EU hosting notice, printed to stderr and attached as a CDK warning to every stack of an
 * interim synth. It names only `region` on purpose: an interim synth names no other region anywhere
 * (no me-* region, not the other EU region). Neutral words since the owner signed the interim EU
 * package (FIG-88, 3 Dec; honest region lane wave h3): the gate and the warning stay, only the words
 * changed.
 * @param region - the interim EU region the stacks are synthesised for.
 */
export const interimEuWarning = (region: InterimRegion): string =>
  `Interim EU hosting (${region}): personal data is served from the EU under the owner-signed interim package (FIG-88, 3 Dec). Moving back to a GCC region is a new deploy, never a copy (RUNBOOK-PROD.md section 1a).`;

/**
 * Reads `-c region=`, which is required (ACA-3987): no default region.
 * @param v - the raw context value.
 * @param interimEu - `-c interimEu=true`: admits an interim EU region (and only those regions).
 * @throws {@link REGION_REQUIRED} when the value is missing, empty or blank; the unsigned-region
 *   refusal for an {@link UNSIGNED_REGIONS} entry (checked FIRST, whatever `interimEu` says); when it
 *   is neither a GCC region nor, with `interimEu`, an interim EU region (residency rule: personal
 *   data stays in the GCC); or when `interimEu` is set for a GCC region.
 */
export function parseRegion(v: unknown, interimEu = false): SelfhostRegion {
  const r = v === undefined || v === null ? "" : String(v).trim();
  if (r === "") throw new Error(REGION_REQUIRED);
  if (isUnsignedRegion(r)) throw new Error(unsignedRegionRefusal(r));
  const gcc = GCC_REGIONS.find((g) => g === r);
  if (gcc !== undefined) {
    if (interimEu)
      throw new Error(
        `interimEu: -c interimEu=true is only for an interim EU region (${INTERIM_REGIONS.join(", ")}); ${gcc} is a GCC region, drop the flag`,
      );
    return gcc;
  }
  const interim = INTERIM_REGIONS.find((g) => g === r);
  if (interim !== undefined) {
    if (!interimEu)
      throw new Error(
        `region: ${interim} is refused without -c interimEu=true. Residency rule: production-selfhost holds personal data and runs in the GCC only (${GCC_REGIONS.join(" or ")}); ${interim} is an interim EU region of the owner (FIG-88, 3 Dec), outside the GCC, and needs the explicit flag`,
      );
    return interim;
  }
  throw new Error(
    `region: ${r} is refused. Production-selfhost holds personal data and runs in the GCC only: ${GCC_REGIONS.join(" or ")} (the interim EU regions ${INTERIM_REGIONS.join(", ")} only with -c interimEu=true)`,
  );
}

/**
 * Reads the EU teardown switch of the move back (RUNBOOK-PROD.md §1b step 3; CTO go, 3 Dec: the
 * signed interim text promises the EU copies are deleted, backups included, within 90 days).
 * `-c euTeardown=true` turns every protection and RETAIN / SNAPSHOT policy of the stacks off
 * (src/teardown.ts) so `cdk destroy` deletes everything. It is accepted ONLY with an interim EU
 * region AND `-c moveBack=true`, the second explicit context the runbook's teardown command sets.
 * The live interim deploy (an EU region without `moveBack`) and every GCC region refuse it, and
 * `-c moveBack=true` alone is refused too (it means nothing without the teardown).
 * @param euTeardown - `-c euTeardown=true`.
 * @param moveBack - `-c moveBack=true`.
 * @param region - the region the stacks are synthesised for (already checked by {@link parseRegion}).
 * @returns whether the teardown policies apply.
 * @throws when the pair is given anywhere but an interim EU region at the move back.
 */
export function parseEuTeardown(
  euTeardown: boolean,
  moveBack: boolean,
  region: SelfhostRegion,
): boolean {
  if (!euTeardown) {
    if (moveBack)
      throw new Error(
        "moveBack: -c moveBack=true only goes with -c euTeardown=true, in the teardown of the EU stacks at the move back (RUNBOOK-PROD.md section 1b step 3)",
      );
    return false;
  }
  if (!isInterimRegion(region))
    throw new Error(
      `euTeardown: refused in ${region}. The teardown switch is only for the EU stacks of an interim EU region (${INTERIM_REGIONS.join(", ")}) at the move back; a GCC stack keeps its protections and is never torn down by a context switch`,
    );
  if (!moveBack)
    throw new Error(
      `euTeardown: refused in ${region} without -c moveBack=true. The live interim deploy keeps its protections (termination protection, RDS deletion protection and final snapshot, RETAIN); only the move-back teardown of RUNBOOK-PROD.md section 1b step 3 sets both -c euTeardown=true and -c moveBack=true`,
    );
  return true;
}

/** Stack ids. Each starts with `Academorix` so the bootstrap's PassRole / role-name rules admit its roles. */
export const stackIds = {
  data: "AcademorixSelfhostData-production",
  pubsub: (n: number) => `AcademorixSelfhostPubsub-production-${n}`,
  app: "AcademorixSelfhostApp-production",
  monitor: "AcademorixSelfhostMonitor-production",
} as const;

/** Prefix of every physical name (topics, queues, buckets, parameters, log groups). */
export const NAME_PREFIX = "academorix-shp";

/** The stage this CDK app builds; every SSM name and the host role's parameter grants sit under its root. */
export const STAGE: SelfhostStage = "production";

/**
 * SSM Parameter Store root of one stage: `/academorix/selfhost/<stage>`. The host role reads only
 * names under `<root>/` (IAM ruling, CTO 2 Dec: per-stage parameter reads, never `*`).
 */
export const ssmRoot = (stage: SelfhostStage) => `/academorix/selfhost/${stage}` as const;

const ROOT = ssmRoot(STAGE);

/** SSM Parameter Store paths. SecureString values are set by a person by NAME (runbook §3); CDK only grants access. */
export const ssmPaths = {
  /** One SecureString per Encore `secret("Name")`: `<root>/secrets/<Name>`. */
  root: ROOT,
  secrets: `${ROOT}/secrets`,
  /**
   * The Cloudflare Tunnel token (token mode, remotely managed tunnel): the owner places it. It sits
   * under `secrets/` by the CTO's naming, but it is NOT an Encore secret: academorix-up leaves it
   * out of SECRET_JSON ({@link TUNNEL_TOKEN_NAME}) and hands it to cloudflared only as a tmpfs file
   * (`--token-file`), never on a command line or in an environment.
   */
  tunnelToken: `${ROOT}/secrets/CloudflareTunnelToken`,
  /**
   * Optional SecureString, the backend's Sentry DSN: the owner places the value. Unset = Sentry
   * off (app-stack.ts `sentryUp`). The staging host reads `/academorix/selfhost/staging/sentry-dsn` (up.sh).
   */
  sentryDsn: `${ROOT}/sentry-dsn`,
  betterstackHeartbeatUrl: `${ROOT}/betterstack-heartbeat-url`,
  /**
   * The cron gateway key (lane k2-crongw's `CronGatewayKey` Encore secret, option (a) of
   * CRONS-PROD.md §4). The same SecureString feeds the app (inside SECRET_JSON) and the scheduler
   * (its header file); it is read by NAME only.
   */
  cronGatewayKey: `${ROOT}/secrets/CronGatewayKey`,
  /** Plain String: the Better Stack logs ingest URL (no token in it), used only when `betterStackLogs` is on. */
  betterstackLogsEndpoint: `${ROOT}/betterstack/logs-endpoint`,
  /** Plain String (not secret), written by the deploy step: the image tag the host runs. */
  imageTag: `${ROOT}/image-tag`,
  /** Plain String parameters CDK writes with the endpoints the infra-config generator needs. */
  endpoints: `${ROOT}/endpoints`,
} as const;

/**
 * The permissions boundary of production-selfhost (IAM ruling, CTO 2 Dec): its own policy
 * `academorix-selfhost-boundary` (document `bootstrap/selfhost-boundary.json`, GCC only, or its
 * EU-interim twin `bootstrap/selfhost-boundary-eu-interim.json` applied only by
 * `bootstrap.sh <eu> --interim-eu`; created by `bootstrap/bootstrap.sh`). It bounds the CloudFormation execution role
 * (`--custom-permissions-boundary`) and every role the stacks create (`app.ts` applies it to each
 * stack). infra/platform's `academorix-cdk-boundary` is a different policy and is not used here.
 */
export const SELFHOST_BOUNDARY = "academorix-selfhost-boundary";

/** Last segment of {@link ssmPaths.tunnelToken}: the one name under `secrets/` kept out of SECRET_JSON. */
export const TUNNEL_TOKEN_NAME = "CloudflareTunnelToken";

/** Secrets Manager names of the values CloudFormation generates (never output, never in a file). */
export const generatedSecretNames = {
  rdsMaster: "academorix/selfhost/production/rds-master",
  dbApp: "academorix/selfhost/production/db-app",
  cacheAuth: (cache: string) => `academorix/selfhost/production/cache-auth/${cache}`,
} as const;

/**
 * Secrets Manager entries filled by a person, referenced by NAME only (CloudFormation resolves a
 * `{{resolve:secretsmanager:…}}` reference at deploy; the value is never in the template).
 */
export const ownerSecretNames = {
  /**
   * The SNS endpoint URL of the Better Stack Amazon CloudWatch integration. It carries the
   * integration token, so it is a secret. It already exists in the KS account: infra/platform's
   * security stack declares it (`secretNames.alerts.betterStackCloudWatchUrl`), so selfhost reuses
   * the same entry and asks the owner for no new value.
   */
  betterStackAlarmUrl: "academorix/alerts/betterstack-cloudwatch-url",
  /** Default name of the Better Stack logs source token (only with `betterStackLogs`; needs the owner). */
  betterStackLogsToken: "academorix/selfhost/production/betterstack-logs-token",
} as const;

/** RDS instance identifier (fixed: the alarms and the runbook name it). */
export const DB_INSTANCE_ID = `${NAME_PREFIX}-db`;

/**
 * CloudWatch Logs groups encrypted with the data key, by fixed name: the data key's CloudWatch Logs
 * statement admits exactly these (IAM rule, CTO 2 Dec).
 */
export const LOG_GROUPS = {
  /** The containers' log group (awslogs driver). */
  app: "/academorix/selfhost/production/app",
  /** VPC flow logs. */
  vpcFlow: "/academorix/selfhost/production/vpc-flow",
  /** RDS PostgreSQL log export (RDS fixes this name). */
  db: `/aws/rds/instance/${DB_INSTANCE_ID}/postgresql`,
} as const;

/** The SNS topic every production-selfhost alarm and RDS event goes to. */
export const ALARM_TOPIC = `${NAME_PREFIX}-alarms`;

/**
 * The cron gateway (CRONS-PROD.md §4; the endpoint itself is built by lane k2-crongw in
 * `services/platform/cron-gateway`). The scheduler container calls
 * `POST <path>/<name>` on the private Docker network with `header: <key>`; the tunnel answers 404
 * for every path that matches `tunnelBlock` (cloudflared ingress `path` is an RE2 regex).
 */
export const CRON_GATEWAY = {
  path: "/internal/cron",
  header: "X-Academorix-Cron-Key",
  appOrigin: "http://academorix-app:8080",
  tunnelBlock: "(?i)^/+internal/+cron(/|$)",
} as const;

/**
 * The self-host marker the cron gateway requires (services/platform/cron-gateway, CTO ruling 2 Dec,
 * option 1): exactly `ACADEMORIX_SELFHOST=1` in the app container's environment. Without it the
 * gateway answers `not_found` to every scheduler call, whatever the key (as on Encore Cloud).
 * Not a second definition: the name and the value are the region model's (`SELFHOST_MARKER_NAME`,
 * `SELFHOST_MARKER_VALUE` in packages/academorix/domain selfhost-marker.ts, ACA-3982 wave r3), the
 * same constants every backend reader decides with (`isSelfhostMarker`) and the boot check reads.
 */
export const SELFHOST_MARKER = {
  name: SELFHOST_MARKER_NAME,
  value: SELFHOST_MARKER_VALUE,
} as const;

/**
 * The host's expected environment name (ACA-3982 fix round 1): `academorix-up` runs the app container
 * with `ACADEMORIX_SELFHOST_ENV_NAME=production-selfhost`. The image's own name is baked in at build
 * (`build-image.sh <sha> --env-name production-selfhost`, the infra config's env_name); the boot check
 * refuses when the two differ, so a `staging-selfhost` image never boots on this stack. The variable's
 * name is the region model's (`SELFHOST_ENV_NAME_VAR`, selfhost-marker.ts), not a second definition.
 */
export const SELFHOST_HOST_ENV_NAME = {
  name: SELFHOST_ENV_NAME_VAR,
  value: "production-selfhost",
} as const;

/**
 * The care-files bring-up guard (ACA-3142, flag-off-fails-closed; RUNBOOK-PROD.md §8.6).
 * Production-selfhost has no upload scanner yet, so `academorix-up` starts the app only while the
 * global override `flag` reads exactly `true` in `table` of the Encore database `database`, read by
 * NAME as `dbUser`. OFF, a missing row or an unreadable database refuses the bring-up (exit 1).
 * `systemActor` is the nil user, the codebase's system actor for writes no person made (config
 * migration 3, website migration 8): the first-boot step writes the row with it.
 * `stagingOverride` is the staging-only env var of ACA-3142; production never passes it.
 */
export const CARE_FILES_GUARD = {
  flag: "files.careFiles.requireScanner",
  database: "config",
  table: "flag_overrides_global",
  dbUser: "academorix_app",
  systemActor: "00000000-0000-0000-0000-000000000000",
  stagingOverride: "ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER",
} as const;

/**
 * The assistant's inbound mail (ACA-3137, CTO ruling 2 Dec, FIG-88): SES Mail Manager in the
 * configured self-host region (`mail-ingress.ts`; `-c region`, no region is fixed). Its rule set's one action writes the raw message under `prefix`
 * of a private SSE-KMS bucket; the app (services/academorix/assistant channels/email.ts) polls the
 * prefix every minute and deletes each object after its parse. `retentionDays` is the backstop: an
 * object the app has not deleted (app down, unreadable) expires after ONE day, S3's shortest
 * lifecycle period. `maxMessageBytes` is the app's `EMAIL_MAX_RAW` (the same number).
 */
export const MAIL_INGRESS = {
  prefix: "inbound",
  retentionDays: 1,
  maxMessageBytes: 10 * 1024 * 1024,
  ingressPointName: `${NAME_PREFIX}-assistant-mail`,
  ruleSetName: `${NAME_PREFIX}-assistant-mail`,
  trafficPolicyName: `${NAME_PREFIX}-assistant-mail`,
} as const;

/** ElastiCache replication group id of an Encore cache cluster (fixed, so alarms need no lookup; ≤ 40 chars). */
export const cacheGroupId = (cache: string) => `${NAME_PREFIX}-${cache}`.slice(0, 40);
/** The first (only) node of a one-node replication group: the CloudWatch `CacheClusterId` dimension. */
export const cacheNodeId = (cache: string) => `${cacheGroupId(cache)}-001`;

/**
 * IAM user the brand-assets edge reader Worker signs with. The boundary denies iam:CreateUser, so
 * `bootstrap/bootstrap.sh` creates it (with the boundary, no policy, no key) and the Data stack only
 * attaches its read policy by name.
 */
export const edgeReaderUserName = (bucket: string) => `${NAME_PREFIX}-${bucket}-reader`;

/** The ECR repository the production image is pushed to (immutable tags). */
export const ECR_REPOSITORY = "academorix/backend-selfhost";

/** One AZ suffix of a selfhost region. */
export type AzSuffix = "a" | "b" | "c";

/**
 * Every AZ suffix of each region. They are recorded as the region's AZs in context, so synth never
 * looks them up.
 */
export const REGION_AZ_SUFFIXES: Record<SelfhostRegion, readonly AzSuffix[]> = {
  "me-central-1": ["a", "b", "c"],
  "eu-south-1": ["a", "b", "c"],
};

/**
 * The AZ suffixes the VPC spans when `-c azs=` is not given, per region. The app host runs in the
 * first one.
 * - me-central-1: a and c. On 3 Dec 2026 EC2 refused subnets in me-central-1b (mec1-az2):
 *   "Availability Zone mec1-az2 is unavailable", even though describe-availability-zones listed it
 *   as available. That rolled back the production Data deploy (CTO, ACA-3137).
 * - eu-south-1 (interim EU, only with `-c interimEu=true`): a, b and c.
 */
export const DEFAULT_AZ_SUFFIXES: Record<SelfhostRegion, readonly AzSuffix[]> = {
  "me-central-1": ["a", "c"],
  "eu-south-1": ["a", "b", "c"],
};

/** Full AZ names, at least two (the first holds the app host). */
export type AzList = [string, string, ...string[]];

/**
 * Reads `-c azs=a,c` (a comma list of suffixes, or full names such as me-central-1a) into full AZ
 * names of `region`. It needs at least two distinct AZs of the region, because the RDS subnet
 * group spans two.
 * @param v - the raw context value (a string, or an array from cdk.json).
 * @param region - the region the AZs belong to (`-c region=`).
 * @throws when a name is not an AZ of the region, is repeated, or fewer than two are given.
 */
export function parseAzs(v: unknown, region: SelfhostRegion): AzList {
  const raw =
    v === undefined || v === ""
      ? [...DEFAULT_AZ_SUFFIXES[region]]
      : Array.isArray(v)
        ? v.map(String)
        : String(v).split(",");
  const names = raw
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => (/^[a-z]+-[a-z]+-\d+[a-z]$/.test(s) ? s : `${region}${s}`));
  const suffixes = REGION_AZ_SUFFIXES[region];
  const allowed = new Set(suffixes.map((s) => `${region}${s}`));
  for (const n of names)
    if (!allowed.has(n))
      throw new Error(`azs: ${n} is not an AZ of ${region} (${suffixes.join(", ")})`);
  if (new Set(names).size !== names.length) throw new Error("azs: an AZ is listed twice");
  const [first, second, ...rest] = names;
  if (first === undefined || second === undefined)
    throw new Error("azs: at least two AZs are needed (the RDS subnet group spans two)");
  return [first, second, ...rest];
}

/**
 * PostgreSQL 18, major version only: RDS applies minor upgrades in the maintenance window. Staging
 * compose runs the same major (pgvector/pgvector:*-pg18) and the psql clients are 18
 * (`Dockerfile.migrate`, `PSQL_IMAGE`). `-c pgMajor=` overrides it for a region that does not
 * offer it yet; the default does not change without the CTO's word.
 */
export const DEFAULT_POSTGRES_MAJOR = "18";

/**
 * Reads `-c pgMajor=` (default {@link DEFAULT_POSTGRES_MAJOR}).
 * @param v - the raw context value.
 * @throws when it is not a whole major version from 16 up.
 */
export function parsePgMajor(v: unknown): string {
  if (v === undefined || v === "") return DEFAULT_POSTGRES_MAJOR;
  const m = String(v).trim();
  if (!/^[1-9][0-9]$/.test(m) || Number(m) < 16)
    throw new Error(`pgMajor: ${m} is not a PostgreSQL major version from 16 up (e.g. 17, 18)`);
  return m;
}

/** Everything the CDK app takes from context. */
export interface SelfhostConfig {
  account: string;
  /**
   * The region of every stack (`-c region=`, required, no default; GCC only: me-central-1), or an
   * interim EU region (eu-south-1) with `-c interimEu=true` (RUNBOOK-PROD.md §1a). eu-west-3 and
   * me-south-1 are refused ({@link UNSIGNED_REGIONS}, ACA-3982 waves r6, r7).
   */
  region: SelfhostRegion;
  /**
   * `-c interimEu=true`: the stacks run in an interim EU region, outside the GCC. Only valid with
   * an interim region; every stack then carries {@link interimEuWarning} for that region.
   */
  interimEu: boolean;
  /**
   * `-c euTeardown=true` with `-c moveBack=true` ({@link parseEuTeardown}): the EU stacks are synthesised
   * for deletion at the move back (src/teardown.ts). Always false for a GCC region and for the
   * live interim deploy.
   */
  euTeardown: boolean;
  /**
   * The AZs the VPC spans, as full names (`-c azs=a,c`; default per region: me-central-1 a,c,
   * eu-south-1 a,b,c). The app host runs in the first one.
   */
  azs: AzList;
  vpcCidr: string;
  /**
   * EC2 host size (`-c instanceType=`): m7i.xlarge = 4 vCPU (me-central-1's quota is 5; the KS
   * account's eu-west-3 headroom is probably 4, eu-south-1 not yet known). The host is the only EC2
   * instance of the stacks. Not guessed per region: the CTO sends an override if a region lacks it.
   */
  instanceType: string;
  /** Optional pinned AMI id; without it CloudFormation resolves the current Amazon Linux 2023 at deploy. */
  amiId: string | undefined;
  /** RDS instance class without the `db.` prefix (`-c rdsInstanceType=`). */
  rdsInstanceType: string;
  rdsAllocatedGb: number;
  /**
   * PostgreSQL major of RDS (`-c pgMajor=`, default {@link DEFAULT_POSTGRES_MAJOR}); the parameter
   * group family follows it (`postgres<major>`).
   */
  pgMajor: string;
  /** ElastiCache node type (`-c cacheNodeType=`). */
  cacheNodeType: string;
  /** RDS automated backup retention (point-in-time recovery window), days. */
  backupDays: number;
  logRetentionDays: number;
  /** Most resources one pub/sub stack may hold (CloudFormation's hard limit is 500). */
  pubsubStackBudget: number;
  /**
   * Subscribe the alarm topic to Better Stack (`-c betterStackAlarms=true`). Off until the owner has
   * filled `ownerSecretNames.betterStackAlarmUrl`; until then the alarms still fire into the topic
   * and show in the CloudWatch console, and the runbook's apply gate requires it on for production.
   */
  betterStackAlarms: boolean;
  /**
   * Forward warn/error app log lines to Better Stack through Firehose (`-c betterStackLogs=true`).
   * OFF by default: Better Stack is outside the UAE, so it needs the sub-processor entry first
   * (RUNBOOK-PROD.md §7).
   */
  betterStackLogs: boolean;
  /** Secrets Manager NAME of the Better Stack logs source token (`-c betterStackLogsTokenSecret=`). */
  betterStackLogsTokenSecret: string;
  /** DatabaseConnections alarm threshold (t4g.large allows about 900). */
  rdsConnectionsAlarm: number;
  /**
   * The assistant's inbound address (`-c mailInboundAddress=<address>`, ACA-3137). Unset = no mail
   * ingress is built (empty = off). The traffic policy admits this one recipient, and the rule set
   * stores mail for it only.
   */
  mailInboundAddress: string | undefined;
}

const str = (ctx: (k: string) => unknown, k: string): string | undefined => {
  const v = ctx(k);
  return typeof v === "string" && v.length > 0 ? v : undefined;
};
const bool = (ctx: (k: string) => unknown, k: string): boolean => {
  const v = ctx(k);
  return v === true || v === "true";
};
const num = (ctx: (k: string) => unknown, k: string, d: number): number => {
  const v = ctx(k);
  return v === undefined ? d : Number(v);
};

/**
 * Reads and checks the context.
 * @param ctx - CDK context reader.
 * @throws when the account is missing or a value is out of range.
 */
export function configFromContext(ctx: (k: string) => unknown): SelfhostConfig {
  const account = str(ctx, "account") ?? process.env.CDK_DEFAULT_ACCOUNT;
  if (!account || !/^\d{12}$/.test(account))
    throw new Error(
      "context `account` (12 digits) is required: cdk synth -c account=<KS account id> (or CDK_DEFAULT_ACCOUNT)",
    );
  const interimEu = bool(ctx, "interimEu");
  const region = parseRegion(ctx("region"), interimEu);
  const c: SelfhostConfig = {
    account,
    region,
    interimEu,
    euTeardown: parseEuTeardown(bool(ctx, "euTeardown"), bool(ctx, "moveBack"), region),
    azs: parseAzs(ctx("azs"), region),
    vpcCidr: str(ctx, "vpcCidr") ?? "10.60.0.0/16",
    instanceType: str(ctx, "instanceType") ?? "m7i.xlarge",
    amiId: str(ctx, "amiId"),
    rdsInstanceType: str(ctx, "rdsInstanceType") ?? "t4g.large",
    rdsAllocatedGb: num(ctx, "rdsAllocatedGb", 100),
    pgMajor: parsePgMajor(ctx("pgMajor")),
    cacheNodeType: str(ctx, "cacheNodeType") ?? "cache.t4g.small",
    backupDays: num(ctx, "backupDays", 7),
    logRetentionDays: num(ctx, "logRetentionDays", 90),
    pubsubStackBudget: num(ctx, "pubsubStackBudget", 450),
    betterStackAlarms: bool(ctx, "betterStackAlarms"),
    betterStackLogs: bool(ctx, "betterStackLogs"),
    betterStackLogsTokenSecret:
      str(ctx, "betterStackLogsTokenSecret") ?? ownerSecretNames.betterStackLogsToken,
    rdsConnectionsAlarm: num(ctx, "rdsConnectionsAlarm", 700),
    mailInboundAddress: str(ctx, "mailInboundAddress")?.trim().toLowerCase(),
  };
  if (c.backupDays < 7 || c.backupDays > 35) throw new Error("backupDays must be 7–35");
  if (c.pubsubStackBudget < 50 || c.pubsubStackBudget > 480)
    throw new Error("pubsubStackBudget must be 50–480 (CloudFormation allows 500 resources)");
  if (
    c.mailInboundAddress !== undefined &&
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(c.mailInboundAddress)
  )
    throw new Error("mailInboundAddress must be one email address");
  return c;
}

/**
 * A physical name `<prefix>-<parts>` cut to `max` characters with a stable hash suffix when too long.
 * @param max - the service's name limit (SQS 80, SNS 256, S3 63).
 */
export function physicalName(parts: string[], max: number): string {
  const full = [NAME_PREFIX, ...parts].join("-");
  if (full.length <= max) return full;
  const hash = createHash("sha256").update(full).digest("hex").slice(0, 8);
  return `${full.slice(0, max - 9)}-${hash}`;
}

/** SNS topic name of an Encore topic. */
export const topicName = (topic: string) => physicalName([topic], 256);
/** SQS queue name of an Encore subscription (`--` separates topic and subscription). */
export const queueName = (topic: string, sub: string) => physicalName([`${topic}--${sub}`], 80);
/** SQS dead-letter queue name of an Encore subscription. */
export const dlqName = (topic: string, sub: string) =>
  physicalName([`${topic}--${sub}`], 76) + "-dlq";
/** S3 bucket name of an Encore bucket (account-scoped so it is globally unique). */
export const bucketName = (bucket: string, account: string) => physicalName([bucket, account], 63);

/**
 * The match video bucket of production-selfhost (ADR 0088 P4: S3, in the configured self-host
 * region; the files service's `VIDEO_BUCKET_BY_ENV_NAME["production-selfhost"]`), account-scoped like the Encore
 * buckets. These stacks do NOT create it: production's video store stays `fake` and the privacy flag
 * off until the new consent version and its notice are out (ADR 0088 R1). When infrastructure creates
 * it, it is private, SSE-KMS under the data key WITH a bucket key (the host's `ObjectsKey` grant
 * names the bucket ARN as the encryption context). The host role reaches it keyless (x7, no IAM user
 * keys): `VideoObjects` and `VideoList`, only in this account (`s3:ResourceAccount`).
 */
export const videoBucketName = (account: string) => physicalName(["video", account], 63);
/** The assistant's inbound-mail bucket (account-scoped so it is globally unique). */
export const mailBucketName = (account: string) => physicalName(["assistant-mail", account], 63);
