// Academorix file contract:
// Purpose: the EU teardown of the move back (ACA-3137, CTO go 3 Dec; RUNBOOK-PROD.md §1b step 3): with `-c euTeardown=true -c moveBack=true` in an interim EU region (src/config.ts parseEuTeardown), every protection and RETAIN / SNAPSHOT policy of the stacks is turned off so `cdk destroy` deletes the EU copies, backups included, within the 90 days the signed interim text promises.
// Boundary: synth only, and only for a config whose `euTeardown` is true (an interim EU region at the move back); a GCC synth and the live interim synth never reach this file, so their templates stay byte-for-byte as they were.
// Runtime: node (CDK synth)
// Governing contract: infra/selfhost/RUNBOOK-PROD.md
import {
  Annotations,
  Aspects,
  CfnResource,
  RemovalPolicy,
  type IAspect,
  type Stack,
} from "aws-cdk-lib";
import * as ecr from "aws-cdk-lib/aws-ecr";
import * as kms from "aws-cdk-lib/aws-kms";
import * as rds from "aws-cdk-lib/aws-rds";
import type { IConstruct } from "constructs";

import type { SelfhostConfig } from "./config.ts";

/** The shortest KMS deletion window AWS allows, days: the teardown schedules every key with it. */
export const TEARDOWN_KMS_PENDING_DAYS = 7;

/** The id of the CDK warning every stack of a teardown synth carries. */
export const EU_TEARDOWN_ANNOTATION_ID = "@academorix/selfhost:eu-teardown";

/*
 * What the stacks keep on delete outside a teardown, and what the teardown does to each (the
 * runbook, RUNBOOK-PROD.md §1b step 3, repeats this list; eu-teardown.test.ts asserts the result):
 * - Data: DataKey, MessagingKey (KMS, RETAIN, 30-day window) -> DESTROY, deletion in 7 days;
 * - Data: Db (RDS, deletion protection, SNAPSHOT) -> protection off, DESTROY, no final snapshot,
 *   automated backups deleted with the instance;
 * - Data: DbMaster, DbApp, CacheAuth* (Secrets Manager, RETAIN) -> DESTROY;
 * - Data: DbLogs; App: AppLogs (log groups, RETAIN) -> DESTROY;
 * - Data: AccessLogs, every Encore bucket and, with `-c mailInboundAddress`, the assistant's mail
 *   bucket (mail-ingress.ts) (S3, RETAIN) -> DESTROY; no autoDeleteObjects (CDK
 *   makes it a Lambda custom resource, and the KS account allows no Lambda, not even here): the
 *   runbook empties every bucket by name before `cdk destroy`;
 * - Data: Cache* (ElastiCache, CloudFormation's own default) -> explicit Delete, no final snapshot;
 * - App: Repository (ECR, RETAIN) -> DESTROY with EmptyOnDelete;
 * - Monitor: AlarmKey (KMS, RETAIN, 30-day window) -> DESTROY, deletion in 7 days;
 * - Monitor: FailedLogBatches (S3, only with betterStackLogs) -> DESTROY as before, emptied by the
 *   runbook like the others;
 * - every other resource -> explicit Delete;
 * - Data, Pubsub-*: termination protection -> off (App and Monitor have none).
 */

/**
 * The removal policy of a resource the stacks keep outside a teardown: `policy` as written, or
 * DESTROY in a teardown synth. Used for the S3 buckets, which get it where they are built (CDK's
 * bucket removal policy); everything else is swept by {@link applyEuTeardown}.
 * @param c - the synth's config.
 * @param policy - the policy outside a teardown.
 */
export const removalUnlessTeardown = (c: SelfhostConfig, policy: RemovalPolicy): RemovalPolicy =>
  c.euTeardown ? RemovalPolicy.DESTROY : policy;

/**
 * The warning of a teardown synth, printed to stderr and attached to every stack.
 * @param region - the interim EU region being torn down.
 */
export const euTeardownWarning = (region: string): string =>
  `EU TEARDOWN in ${region} (move back, RUNBOOK-PROD.md section 1b step 3): termination protection, RDS deletion protection, the final snapshot and every RETAIN policy are OFF. A deploy of this synth followed by 'cdk destroy' deletes the EU stacks and every copy they hold, backups included. Run it only after the Gulf restore is verified.`;

/** Gives one resource the teardown policies ({@link applyEuTeardown}). */
const teardownAspect: IAspect = {
  visit(node: IConstruct): void {
    if (!CfnResource.isCfnResource(node)) return;
    node.applyRemovalPolicy(RemovalPolicy.DESTROY);
    if (node instanceof kms.CfnKey) node.pendingWindowInDays = TEARDOWN_KMS_PENDING_DAYS;
    if (node instanceof rds.CfnDBInstance) {
      node.deletionProtection = false;
      node.deleteAutomatedBackups = true;
    }
    if (node instanceof ecr.CfnRepository) node.emptyOnDelete = true;
  },
};

/**
 * Turns every protection of `stacks` off and gives every resource DeletionPolicy and
 * UpdateReplacePolicy `Delete`: termination protection off; KMS keys scheduled for deletion with the
 * minimum window; RDS deletion protection off, automated backups deleted with the instance and no
 * final snapshot (CloudFormation takes none under `Delete`); ECR `EmptyOnDelete` (a plain
 * CloudFormation property). S3 buckets get DESTROY where they are built
 * ({@link removalUnlessTeardown}) and nothing else: no custom resource and no Lambda, even in the
 * teardown (the KS account blocks Lambda; `no-lambda.test.ts`), so the runbook empties every bucket
 * by name before the destroy. Secrets Manager secrets have no recovery-window setting in
 * CloudFormation or CDK: they get `Delete`, and the runbook's deletion check force-deletes any still
 * pending.
 * @param stacks - every stack of the app.
 * @param warning - the teardown warning attached to each stack.
 */
export function applyEuTeardown(stacks: readonly Stack[], warning: string): void {
  for (const stack of stacks) {
    stack.terminationProtection = false;
    // An aspect, not a walk of the tree now: some resources only exist once synthesis runs the
    // other aspects (the host's IMDSv2 launch template), and aspects also visit those.
    Aspects.of(stack).add(teardownAspect);
    Annotations.of(stack).addWarningV2(EU_TEARDOWN_ANNOTATION_ID, warning);
  }
}
