import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { info, warn } from "encore.dev/log";

import { clientIp, consume, type RateLimitRule } from "../../lib/rate-limit";
import { readAppSecret } from "../../lib/secrets";
import { deployGuardCounters } from "./cache";
import { DEPLOY_DATABASES } from "./deploy-databases";
import {
  DEPLOY_GUARD_HEADER,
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
 */

/** The deploy guard's token (value set by a human per environment; names only in the repo). */
const deployGuardToken = secret("DeployGuardToken");

/** The configured token, or undefined when unset (always under `encore test`). */
export function configuredToken(): string | undefined {
  return readAppSecret(deployGuardToken);
}

/** Every call counts, before the token is compared: generous for a deploy, slow for a guesser. */
const DEPLOY_GUARD_RULE: RateLimitRule = { bucket: "deploy-guard-ip", max: 30, windowMs: 60_000 };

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
