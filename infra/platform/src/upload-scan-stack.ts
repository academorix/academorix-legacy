import { createHash } from "node:crypto";

import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as events from "aws-cdk-lib/aws-events";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as guardduty from "aws-cdk-lib/aws-guardduty";
import * as iam from "aws-cdk-lib/aws-iam";
import * as sns from "aws-cdk-lib/aws-sns";
import * as ssm from "aws-cdk-lib/aws-ssm";
import type { Construct } from "constructs";

import {
  bucketNames,
  ENCORE_ENV,
  protectedBucketsParam,
  scanUserName,
  type StageName,
  type UploadScanConfig,
} from "./config.ts";
import { alertsTopicArn, tagAll } from "./constructs/common.ts";
import { LogBucket, SecureBucket } from "./constructs/secure-bucket.ts";

/*
 * Malware scanning for one Encore AWS environment (ADR 0044 §5, ADR 0004). Per stage
 * (staging → Encore `staging-aws`, production → `production-aws`), me-central-1:
 *
 * 1. The scan-staging bucket the files service copies each upload into today
 *    (`academorix-scan-<staging|prod>-aws`, the names in SCAN_BUCKET_BY_ENV_NAME,
 *    services/platform/files/src/modules/files/actions/scan.action.ts): private, TLS only, SSE-S3, versioned, every object and
 *    version gone after a day, access-logged; GuardDuty Malware Protection with tagging on
 *    (`GuardDutyMalwareScanStatus`, the tag scan.ts reads).
 * 2. GuardDuty Malware Protection on every Encore upload bucket of the environment
 *    (`care-files`), whose names are discovered at deploy time (`scripts/discover-encore-buckets.sh`
 *    → `-c uploadBuckets.<stage>=…`), tagging on. Encore's buckets live in this account, so the
 *    original is scanned too; when the app reads that tag directly the copy can go (ADR 0004
 *    "Revival trigger").
 * 3. The service role GuardDuty assumes (one per plan, scoped to its bucket).
 * 4. An EventBridge rule: THREATS_FOUND on any protected bucket → the alerts topic.
 * 5. The IAM user the files service signs scan-staging calls with, limited to its bucket. No access
 *    key: the owner creates one and sets it as an Encore secret (runbook §7).
 * 6. An SSM parameter listing the protected Encore buckets (audit trail of what discovery found).
 */

export interface UploadScanStackProps extends StackProps {
  stage: StageName;
  config: UploadScanConfig;
}

export const GUARDDUTY_TAG = "GuardDutyMalwareScanStatus";

/** A stable construct-id fragment for a bucket name (first 10 hex of its SHA-256). */
export const bucketIdHash = (name: string) =>
  createHash("sha256").update(name).digest("hex").slice(0, 10);

export class UploadScanStack extends Stack {
  constructor(scope: Construct, id: string, props: UploadScanStackProps) {
    super(scope, id, props);
    const { stage, config: c } = props;
    const prod = stage === "production";
    tagAll(this, "upload-scan", stage);

    const logBucket = new LogBucket(this, "AccessLogs", { retentionDays: 90, retain: prod }).bucket;

    // 1. The scan-staging bucket (transient copies; a day at most).
    const scanBucket = new SecureBucket(this, "ScanStaging", {
      bucketName: bucketNames.scanStaging(stage),
      logBucket,
      retain: false,
      noncurrentDays: 1,
      lifecycleRules: [{ id: "one-day", expiration: Duration.days(1) }],
    }).bucket;

    const protect = (
      constructId: string,
      bucketName: string,
      kind: "scan-staging" | "encore-upload",
    ) => {
      const role = new iam.Role(this, `${constructId}Role`, {
        description: `GuardDuty Malware Protection for S3 on ${bucketName}`,
        assumedBy: new iam.ServicePrincipal("malware-protection-plan.guardduty.amazonaws.com", {
          conditions: { StringEquals: { "aws:SourceAccount": this.account } },
        }),
      });
      const bucketArn = `arn:aws:s3:::${bucketName}`;
      const ruleArn = `arn:aws:events:${this.region}:${this.account}:rule/DO-NOT-DELETE-AmazonGuardDutyMalwareProtectionS3*`;
      role.addToPolicy(
        new iam.PolicyStatement({
          sid: "ManagedRule",
          actions: [
            "events:PutRule",
            "events:DeleteRule",
            "events:PutTargets",
            "events:RemoveTargets",
          ],
          resources: [ruleArn],
          conditions: {
            StringLike: { "events:ManagedBy": "malware-protection-plan.guardduty.amazonaws.com" },
          },
        }),
      );
      role.addToPolicy(
        new iam.PolicyStatement({
          sid: "ReadManagedRule",
          actions: ["events:DescribeRule", "events:ListTargetsByRule"],
          resources: [ruleArn],
        }),
      );
      role.addToPolicy(
        new iam.PolicyStatement({
          sid: "BucketEvents",
          actions: ["s3:PutBucketNotification", "s3:GetBucketNotification", "s3:ListBucket"],
          resources: [bucketArn],
        }),
      );
      role.addToPolicy(
        new iam.PolicyStatement({
          sid: "ScanAndTag",
          actions: [
            "s3:GetObject",
            "s3:GetObjectVersion",
            "s3:GetObjectTagging",
            "s3:GetObjectVersionTagging",
            "s3:PutObjectTagging",
            "s3:PutObjectVersionTagging",
          ],
          resources: [`${bucketArn}/*`],
        }),
      );
      role.addToPolicy(
        new iam.PolicyStatement({
          sid: "ValidationObject",
          actions: ["s3:PutObject"],
          resources: [`${bucketArn}/malware-protection-resource-validation-object`],
        }),
      );
      // Encore may encrypt with its own KMS key; S3 decrypts on the scanner's behalf only.
      role.addToPolicy(
        new iam.PolicyStatement({
          sid: "DecryptViaS3",
          actions: ["kms:GenerateDataKey", "kms:Decrypt"],
          resources: [`arn:aws:kms:${this.region}:${this.account}:key/*`],
          conditions: { StringLike: { "kms:ViaService": `s3.${this.region}.amazonaws.com` } },
        }),
      );
      const plan = new guardduty.CfnMalwareProtectionPlan(this, constructId, {
        role: role.roleArn,
        protectedResource: { s3Bucket: { bucketName } },
        actions: { tagging: { status: "ENABLED" } },
        tags: [{ key: "kind", value: kind }],
      });
      // The role's policy must exist before GuardDuty validates the bucket.
      plan.node.addDependency(role);
      return plan;
    };

    protect("ScanStagingProtection", scanBucket.bucketName, "scan-staging").node.addDependency(
      scanBucket,
    );
    // Logical ids come from the bucket name, never its position: adding or removing a bucket can't
    // replace another bucket's protection plan.
    for (const name of c.uploadBuckets)
      protect(`EncoreUpload${bucketIdHash(name)}Protection`, name, "encore-upload");

    // 4. Threats → the alerts topic (the security stack owns it; addressed by name).
    const topic = sns.Topic.fromTopicArn(this, "Alerts", alertsTopicArn(this));
    void new events.Rule(this, "ThreatsFound", {
      description: `GuardDuty Malware Protection found a threat in an upload (${stage})`,
      eventPattern: {
        source: ["aws.guardduty"],
        detailType: ["GuardDuty Malware Protection Object Scan Result"],
        detail: {
          scanResultDetails: { scanResultStatus: ["THREATS_FOUND"] },
          s3ObjectDetails: { bucketName: [scanBucket.bucketName, ...c.uploadBuckets] },
        },
      },
      targets: [new targets.SnsTopic(topic)],
    });
    void new events.Rule(this, "ScanFailed", {
      description: `GuardDuty Malware Protection could not scan an upload (${stage})`,
      eventPattern: {
        source: ["aws.guardduty"],
        detailType: ["GuardDuty Malware Protection Object Scan Result"],
        detail: {
          scanResultDetails: { scanResultStatus: ["ACCESS_DENIED", "FAILED"] },
          s3ObjectDetails: { bucketName: [scanBucket.bucketName, ...c.uploadBuckets] },
        },
      },
      targets: [new targets.SnsTopic(topic)],
    });

    // 5. The files service's scan user (ADR 0004 §4): only its own bucket, no key here.
    const user = new iam.User(this, "ScanUser", { userName: scanUserName(stage) });
    user.addToPolicy(
      new iam.PolicyStatement({
        sid: "List",
        actions: ["s3:ListBucket"],
        resources: [scanBucket.bucketArn],
      }),
    );
    user.addToPolicy(
      new iam.PolicyStatement({
        sid: "CopyReadTagDelete",
        actions: ["s3:PutObject", "s3:GetObjectTagging", "s3:DeleteObject"],
        resources: [scanBucket.arnForObjects("*")],
      }),
    );

    // 6. What discovery found (read by the drift job and the runbook check).
    void new ssm.StringParameter(this, "ProtectedBuckets", {
      parameterName: protectedBucketsParam(stage),
      description: `Encore ${ENCORE_ENV[stage]} upload buckets under GuardDuty Malware Protection (set by CDK)`,
      stringValue: c.uploadBuckets.length ? c.uploadBuckets.join(",") : "none-discovered",
    });

    void new CfnOutput(this, "ScanStagingBucket", { value: scanBucket.bucketName });
    void new CfnOutput(this, "ScanUserName", { value: user.userName });
    void new CfnOutput(this, "ProtectedEncoreBuckets", {
      value: c.uploadBuckets.join(",") || "none",
    });
  }
}
