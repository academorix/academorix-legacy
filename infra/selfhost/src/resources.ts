// Academorix file contract:
// Purpose: typed reader of src/generated/encore-resources.json (the Encore resources the backend declares), the single input every selfhost stack builds from.
// Boundary: reads the committed JSON only; regenerate it with scripts/encore-resources.mjs, never edit it by hand.
// Runtime: node
// Governing contract: infra/selfhost/RUNBOOK-PROD.md
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** An Encore SQL database (one Postgres database on the RDS instance). */
export interface EncoreDatabase {
  name: string;
  service: string | null;
}

/** An Encore Pub/Sub topic (one SNS topic). */
export interface EncoreTopic {
  name: string;
  service: string | null;
  deliveryGuarantee: "at-least-once" | "exactly-once";
  ordered: boolean;
}

/** An Encore subscription (one SQS queue + its dead-letter queue, subscribed to the topic). */
export interface EncoreSubscription {
  topic: string;
  name: string;
  service: string | null;
  ackDeadlineSeconds: number;
  maxRetries: number;
}

/** An Encore object-storage bucket (one S3 bucket). */
export interface EncoreBucket {
  name: string;
  service: string | null;
  public: boolean;
}

/** An Encore cache cluster (one ElastiCache replication group). */
export interface EncoreCache {
  name: string;
  evictionPolicy: "allkeys-lru" | "noeviction" | "allkeys-lfu" | "volatile-lru" | "volatile-lfu";
}

/** An Encore secret name and the services that declare it (never a value). */
export interface EncoreSecret {
  name: string;
  services: string[];
}

/** An Encore cron job and the endpoint it calls. */
export interface EncoreCron {
  name: string;
  title: string | null;
  schedule: string | null;
  service: string | null;
  endpoint: string | null;
  path: string | null;
  expose: boolean;
  auth: boolean;
  declaredIn: string;
}

/** The whole generated file. */
export interface EncoreResources {
  databases: EncoreDatabase[];
  topics: EncoreTopic[];
  subscriptions: EncoreSubscription[];
  buckets: EncoreBucket[];
  caches: EncoreCache[];
  secrets: EncoreSecret[];
  crons: EncoreCron[];
}

const file = join(dirname(fileURLToPath(import.meta.url)), "generated/encore-resources.json");

/**
 * Loads the generated resource list.
 * @throws when the file is missing or a list is empty (a generator that stopped seeing declarations).
 */
export function loadEncoreResources(): EncoreResources {
  const r = JSON.parse(readFileSync(file, "utf8")) as EncoreResources;
  for (const k of ["databases", "topics", "subscriptions", "buckets", "caches"] as const)
    if (!Array.isArray(r[k]) || r[k].length === 0)
      throw new Error(
        `encore-resources.json has no ${k}: run node infra/selfhost/scripts/encore-resources.mjs`,
      );
  return r;
}
