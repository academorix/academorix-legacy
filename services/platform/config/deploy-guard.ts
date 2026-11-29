import type { ServerResponse } from "node:http";

import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { info, warn } from "encore.dev/log";

import { clientIp, consume, type RateLimitRule } from "../../lib/rate-limit";
import { readAppSecret } from "../../lib/secrets";
import { deployGuardCounters } from "./cache";
import { DEPLOY_DATABASES } from "./deploy-databases";
import {
  LEDGER_MAX_BODY_BYTES,
  readLimitedBody,
  serveReadRolls,
  serveRecordRoll,
  type LedgerAuditLine,
  type RunningBuild,
} from "./deploy-ledger";
import { appendRoll, readRollPage } from "./deploy-ledger-store";
import {
  DEPLOY_GUARD_HEADER,
  readAll,
  readDatabase,
  serveDeployMigrations,
  type AuditLine,
} from "./deploy-migrations";
import { assertNoSecret } from "./sentinel";

/*
 * `GET /internal/deploy/migrations` (ACA-2851, CTO 29 Nov 2026, FIG-88): the applied migration
 * versions of every database, for the deploy-time migration-order guard, so that neither box 1 nor
 * CI ever holds a database credential. The rules (answer shape, token, order, audit) are in
 * deploy-migrations.ts; this file wires Encore.
 *
 * Exposed, `auth: false` (the guard has no session), and guarded only by `X-Deploy-Guard-Token`
 * = the Encore secret `DeployGuardToken`, read here only through readAppSecret. No other endpoint
 * reads that secret or that header (deploy-migrations.test.ts). `sensitive: true` keeps the
 * request headers (the token) and the answer out of Encore traces. Unset secret: 404 for everyone
 * (it is also unset under `encore test`, by readAppSecret's rule).
 *
 * The roll ledger (ACA-2851 r3, CTO Idris 29 Nov 2026, FIG-88) shares the token, the header and the order:
 * `POST /internal/deploy/rolls` appends one record after a successful roll (bound to the build serving it: this
 * environment, this revision, Encore's deploy id from the runtime; one record per deploy), `GET /internal/deploy/rolls`
 * pages through this environment's records. No route changes or removes a record. Rules in deploy-ledger.ts, SQL in
 * deploy-ledger-store.ts.
 */

/** The deploy guard's token (value set by a human per environment; names only in the repo). */
const deployGuardToken = secret("DeployGuardToken");

/** The configured token, or undefined when unset (always under `encore test`). */
export function configuredToken(): string | undefined {
  return readAppSecret(deployGuardToken);
}

/** Every call counts, before the token is compared: generous for a deploy, slow for a guesser. */
const DEPLOY_GUARD_RULE: RateLimitRule = { bucket: "deploy-guard-ip", max: 30, windowMs: 60_000 };
/** The ledger's two routes, counted apart: a deploy appends once and pages through a few times. */
const LEDGER_WRITE_RULE: RateLimitRule = {
  bucket: "deploy-ledger-write-ip",
  max: 10,
  windowMs: 60_000,
};
const LEDGER_READ_RULE: RateLimitRule = {
  bucket: "deploy-ledger-read-ip",
  max: 60,
  windowMs: 60_000,
};

/** Every database of the app, with its read (also used by the Encore test against real databases). */
export const deployDatabaseReads = DEPLOY_DATABASES.map((d) => ({
  name: d.name,
  read: () => readDatabase(d),
}));

function writeAudit(line: AuditLine): void {
  // One structured line per call; the presented header and the secret are never in it.
  if (line.outcome === "served") info("audit deploy.migrations.read", { ...line });
  else warn("audit deploy.migrations.read", { ...line });
}

export const deployMigrations = api.raw(
  {
    expose: true,
    auth: false,
    sensitive: true,
    method: "GET",
    path: "/internal/deploy/migrations",
  },
  async (req, res) => {
    const answer = await serveDeployMigrations({
      header: req.headers[DEPLOY_GUARD_HEADER],
      configured: configuredToken(),
      admit: async () =>
        (await consume(deployGuardCounters, DEPLOY_GUARD_RULE, clientIp())).allowed,
      databases: deployDatabaseReads,
      audit: writeAudit,
      revision: appMeta().build.revision,
    });
    assertNoSecret(answer.body);
    res.writeHead(answer.status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(answer.body));
  },
);

function writeLedgerAudit(line: LedgerAuditLine): void {
  // One structured line per call; the presented header and the secret are never in it.
  if (line.outcome === "refused") warn(`audit ${line.audit}`, { ...line });
  else info(`audit ${line.audit}`, { ...line });
}

/** The build serving this request, from Encore's runtime (never from the caller). */
function runningBuild(): RunningBuild {
  const meta = appMeta();
  return { env: meta.environment.name, revision: meta.build.revision, deployId: meta.deploy.id };
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  assertNoSecret(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

export const recordDeployRoll = api.raw(
  {
    expose: true,
    auth: false,
    sensitive: true,
    method: "POST",
    path: "/internal/deploy/rolls",
  },
  async (req, res) => {
    const answer = await serveRecordRoll({
      header: req.headers[DEPLOY_GUARD_HEADER],
      configured: configuredToken(),
      admit: async () =>
        (await consume(deployGuardCounters, LEDGER_WRITE_RULE, clientIp())).allowed,
      readBody: () => readLimitedBody(req, LEDGER_MAX_BODY_BYTES),
      running: runningBuild(),
      knownDatabases: DEPLOY_DATABASES.map((d) => d.name),
      stamp: () => readAll(deployDatabaseReads),
      append: appendRoll,
      audit: writeLedgerAudit,
    });
    sendJson(res, answer.status, answer.body);
  },
);

export const readDeployRolls = api.raw(
  {
    expose: true,
    auth: false,
    sensitive: true,
    method: "GET",
    path: "/internal/deploy/rolls",
  },
  async (req, res) => {
    const query = new URL(req.url ?? "/", "http://ledger.invalid").searchParams;
    const answer = await serveReadRolls({
      header: req.headers[DEPLOY_GUARD_HEADER],
      configured: configuredToken(),
      admit: async () => (await consume(deployGuardCounters, LEDGER_READ_RULE, clientIp())).allowed,
      after: query.get("after"),
      limit: query.get("limit"),
      running: runningBuild(),
      page: readRollPage,
      audit: writeLedgerAudit,
    });
    sendJson(res, answer.status, answer.body);
  },
);
