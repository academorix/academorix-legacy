import { createHash } from "node:crypto";

import { Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as firehose from "aws-cdk-lib/aws-kinesisfirehose";
import * as iam from "aws-cdk-lib/aws-iam";
import * as logs from "aws-cdk-lib/aws-logs";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import type { Construct } from "constructs";

import type { LogForwardingConfig, LogLevel, StageName } from "./config.ts";
import { tagAll } from "./constructs/common.ts";
import { LogBucket, SecureBucket } from "./constructs/secure-bucket.ts";

/*
 * Backend (Encore) logs to a Better Stack logs source (ACA-2954). Per stage, me-central-1:
 *
 *   Encore environment's CloudWatch log groups
 *     → subscription filter (only the configured levels, JSON lines)
 *     → Amazon Data Firehose (HTTP endpoint = the Better Stack source, gzip, 60 s / 5 MiB batches)
 *     → Better Stack; a batch Better Stack refuses goes to a private bucket (kept 14 days).
 *
 * Off by default: the stack exists only when `configFromContext` returned a `logForwarding.<stage>`
 * (the owner supplied the token secret's NAME, the source endpoint and the log groups). The token is a
 * `{{resolve:secretsmanager:…}}` reference, so it is never in the template, a log or an output.
 *
 * Personal data: only the configured levels leave the account (default error and warn), and the
 * services' log lines carry ids and counts, never a name or a body (AGENTS.md "PII"). Better Stack is
 * a sub-processor outside the UAE; it may receive these lines only after the sub-processor list and the
 * DPA name it for backend logs (apps/academorix/docs/src/internal/policies/sub-processors.md).
 */

export interface LogForwardingStackProps extends StackProps {
  stage: StageName;
  config: LogForwardingConfig;
}

/** A stable construct-id fragment for a log group name (first 10 hex of its SHA-256). */
export const logGroupIdHash = (name: string) =>
  createHash("sha256").update(name).digest("hex").slice(0, 10);

/**
 * The CloudWatch Logs JSON filter pattern for the levels. Encore writes the level lower case; the
 * upper-case spelling is listed too so a runtime change can't silently stop the forwarding.
 */
export function levelFilterPattern(levels: readonly LogLevel[]): string {
  const terms = levels.flatMap((l) => [`($.level = "${l}")`, `($.level = "${l.toUpperCase()}")`]);
  return `{ ${terms.join(" || ")} }`;
}

export class LogForwardingStack extends Stack {
  /** One subscription filter per forwarded log group. */
  readonly subscriptionFilters: logs.CfnSubscriptionFilter[];

  constructor(scope: Construct, id: string, props: LogForwardingStackProps) {
    super(scope, id, props);
    const { stage, config: c } = props;
    const prod = stage === "production";
    tagAll(this, "log-forwarding", stage);

    const accessLogs = new LogBucket(this, "AccessLogs", { retentionDays: 90, retain: prod })
      .bucket;
    // Batches Better Stack could not accept; short-lived on purpose (they hold log lines).
    const failed = new SecureBucket(this, "FailedBatches", {
      logBucket: accessLogs,
      retain: false,
      noncurrentDays: 1,
      lifecycleRules: [{ id: "fourteen-days", expiration: Duration.days(14) }],
    }).bucket;

    const deliveryLogs = new logs.LogGroup(this, "DeliveryLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
    });
    const deliveryStream = deliveryLogs.addStream("BetterStack");

    const deliveryRole = new iam.Role(this, "DeliveryRole", {
      description: "Firehose writes refused batches to the failed-batches bucket and its own logs",
      assumedBy: new iam.ServicePrincipal("firehose.amazonaws.com", {
        conditions: { StringEquals: { "aws:SourceAccount": this.account } },
      }),
    });
    failed.grantReadWrite(deliveryRole);
    deliveryLogs.grantWrite(deliveryRole);

    // The token: a dynamic reference, resolved by CloudFormation at deploy time.
    const token = secretsmanager.Secret.fromSecretNameV2(this, "SourceToken", c.tokenSecretName);

    const stream = new firehose.CfnDeliveryStream(this, "Stream", {
      deliveryStreamName: `academorix-better-stack-logs-${stage}`,
      deliveryStreamType: "DirectPut",
      httpEndpointDestinationConfiguration: {
        endpointConfiguration: {
          name: "Better Stack",
          url: c.endpoint,
          accessKey: token.secretValue.unsafeUnwrap(),
        },
        requestConfiguration: { contentEncoding: "GZIP" },
        bufferingHints: { intervalInSeconds: 60, sizeInMBs: 5 },
        retryOptions: { durationInSeconds: 300 },
        roleArn: deliveryRole.roleArn,
        s3BackupMode: "FailedDataOnly",
        s3Configuration: {
          bucketArn: failed.bucketArn,
          roleArn: deliveryRole.roleArn,
          compressionFormat: "GZIP",
          prefix: "failed/",
          bufferingHints: { intervalInSeconds: 300, sizeInMBs: 5 },
        },
        cloudWatchLoggingOptions: {
          enabled: true,
          logGroupName: deliveryLogs.logGroupName,
          logStreamName: deliveryStream.logStreamName,
        },
      },
    });

    // CloudWatch Logs may put records on this one stream, and nowhere else.
    const subscriptionRole = new iam.Role(this, "SubscriptionRole", {
      description: "CloudWatch Logs puts the filtered lines on the Better Stack stream",
      assumedBy: new iam.ServicePrincipal(`logs.${this.region}.amazonaws.com`, {
        conditions: { StringEquals: { "aws:SourceAccount": this.account } },
      }),
    });
    subscriptionRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["firehose:PutRecord", "firehose:PutRecordBatch"],
        resources: [stream.attrArn],
      }),
    );

    const pattern = levelFilterPattern(c.levels);
    this.subscriptionFilters = c.logGroups.map(
      (name) =>
        new logs.CfnSubscriptionFilter(this, `Forward${logGroupIdHash(name)}`, {
          logGroupName: name,
          destinationArn: stream.attrArn,
          roleArn: subscriptionRole.roleArn,
          filterPattern: pattern,
          filterName: "academorix-better-stack",
        }),
    );
  }
}
