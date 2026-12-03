// Academorix file contract:
// Purpose: production-selfhost alarms (ACA-3137 part B, CTO ruling 2 Dec): the alarm SNS topic, CloudWatch alarms on RDS, each ElastiCache cluster and the host, RDS event notifications (backup, failure, failover, low storage, recovery), and the Better Stack forwarding of alarms and (flag) logs.
// Boundary: synth only; Better Stack values are referenced by NAME (Secrets Manager / SSM), never written into the template, a log or an output. Alarm messages carry metric names and resource ids, never personal data.
// Runtime: node (CDK synth)
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §7
import { Duration, RemovalPolicy, SecretValue, Stack, type StackProps } from "aws-cdk-lib";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cwActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as iam from "aws-cdk-lib/aws-iam";
import * as firehose from "aws-cdk-lib/aws-kinesisfirehose";
import * as kms from "aws-cdk-lib/aws-kms";
import * as logs from "aws-cdk-lib/aws-logs";
import * as rds from "aws-cdk-lib/aws-rds";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subs from "aws-cdk-lib/aws-sns-subscriptions";
import type { Construct } from "constructs";

import { APP_LOG_GROUP, type SelfhostAppStack } from "./app-stack.ts";
import {
  ALARM_TOPIC,
  cacheNodeId,
  DB_INSTANCE_ID,
  NAME_PREFIX,
  ownerSecretNames,
  ssmPaths,
  type SelfhostConfig,
} from "./config.ts";
import { pascal, tagSelfhost, type SelfhostDataStack } from "./data-stack.ts";
import type { EncoreResources } from "./resources.ts";

/** Props of {@link SelfhostMonitorStack}. */
export interface SelfhostMonitorStackProps extends StackProps {
  config: SelfhostConfig;
  resources: EncoreResources;
  data: SelfhostDataStack;
  app: SelfhostAppStack;
}

/**
 * RDS event categories sent to the alarm topic. The instance is single-AZ with no read replica
 * (owner: Multi-AZ off), so there is no ReplicaLag metric; `failover` and `recovery` still report a
 * host replacement, and `backup` reports an automated backup that failed or did not run.
 */
export const RDS_EVENT_CATEGORIES = [
  "availability",
  "backup",
  "failover",
  "failure",
  "low storage",
  "maintenance",
  "notification",
  "recovery",
  "restoration",
] as const;

/**
 * Log levels forwarded to Better Stack when `betterStackLogs` is on (as infra/platform's
 * LogForwardingStack). The one log group holds the three containers' streams (app, tunnel,
 * scheduler), all JSON with a `level` field: the app (Encore: warn, error), cloudflared
 * (`--output json`: warn, error, fatal) and supercronic (`-json`: warning, error, fatal).
 */
export const FORWARDED_LEVELS = ["error", "warn", "warning", "fatal"] as const;

/** One alarm's metric, threshold and comparison. */
interface AlarmSpec {
  id: string;
  what: string;
  metric: cloudwatch.Metric;
  threshold: number;
  comparison: cloudwatch.ComparisonOperator;
  periods: number;
  missing?: cloudwatch.TreatMissingData;
}

/** The alarm topic, the alarms and the forwarding. Deployed after the data and app stacks. */
export class SelfhostMonitorStack extends Stack {
  readonly topic: sns.Topic;
  readonly alarms: cloudwatch.Alarm[] = [];
  /** RDS event notifications to the topic. */
  readonly dbEvents: rds.CfnEventSubscription;
  /** The app log group's Better Stack filter (only with `betterStackLogs`). */
  readonly logForwarding: logs.CfnSubscriptionFilter | undefined;

  constructor(scope: Construct, id: string, props: SelfhostMonitorStackProps) {
    super(scope, id, props);
    const { config: c, data, app, resources } = props;
    tagSelfhost(this, "selfhost-monitor");

    // --- the alarm topic ---------------------------------------------------------------------------
    const key = new kms.Key(this, "AlarmKey", {
      alias: `${NAME_PREFIX}-alarms`,
      description: "Academorix production-selfhost alarm topic",
      enableKeyRotation: true,
      pendingWindow: Duration.days(30),
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const publishers = ["cloudwatch.amazonaws.com", "events.rds.amazonaws.com"];
    key.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: "AlarmPublishers",
        principals: publishers.map((p) => new iam.ServicePrincipal(p)),
        // Exact actions; `Resource: "*"` in a key policy is this key (KMS requires it).
        actions: ["kms:GenerateDataKey", "kms:Decrypt"],
        resources: ["*"],
        conditions: { StringEquals: { "aws:SourceAccount": this.account } },
      }),
    );
    this.topic = new sns.Topic(this, "Alarms", {
      topicName: ALARM_TOPIC,
      displayName: "Academorix production-selfhost alarms",
      masterKey: key,
      enforceSSL: true,
    });
    for (const p of publishers)
      this.topic.addToResourcePolicy(
        new iam.PolicyStatement({
          sid: `Publish${pascal(p.split(".amazonaws")[0]!)}`,
          principals: [new iam.ServicePrincipal(p)],
          actions: ["sns:Publish"],
          resources: [this.topic.topicArn],
          conditions: { StringEquals: { "aws:SourceAccount": this.account } },
        }),
      );
    // Better Stack's Amazon CloudWatch integration confirms the subscription itself. The URL carries
    // the integration token, so it is the owner-filled Secrets Manager entry, by NAME (a dynamic
    // reference CloudFormation resolves at deploy; never the value).
    if (c.betterStackAlarms) {
      // `{{resolve:secretsmanager:<name>:SecretString:::}}`: resolved by name in this account and region.
      const url = SecretValue.secretsManager(ownerSecretNames.betterStackAlarmUrl);
      this.topic.addSubscription(
        new subs.UrlSubscription(url.unsafeUnwrap(), {
          protocol: sns.SubscriptionProtocol.HTTPS,
        }),
      );
    }
    const action = new cwActions.SnsAction(this.topic);

    // --- RDS ---------------------------------------------------------------------------------------
    const db = { DBInstanceIdentifier: DB_INSTANCE_ID };
    const rdsMetric = (metricName: string, statistic = "Average") =>
      new cloudwatch.Metric({
        namespace: "AWS/RDS",
        metricName,
        dimensionsMap: db,
        statistic,
        period: Duration.minutes(5),
      });
    const gib = 1024 ** 3;
    const specs: AlarmSpec[] = [
      {
        id: "DbCpu",
        what: "RDS CPU above 80 % for 15 minutes",
        metric: rdsMetric("CPUUtilization"),
        threshold: 80,
        comparison: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        periods: 3,
      },
      {
        id: "DbFreeStorage",
        what: "RDS free storage below 15 % of the allocated size (autoscaling may be stuck at its ceiling)",
        metric: rdsMetric("FreeStorageSpace", "Minimum"),
        threshold: Math.round(c.rdsAllocatedGb * 0.15 * gib),
        comparison: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
        periods: 1,
        missing: cloudwatch.TreatMissingData.BREACHING,
      },
      {
        id: "DbFreeMemory",
        what: "RDS freeable memory below 512 MiB for 15 minutes",
        metric: rdsMetric("FreeableMemory", "Minimum"),
        threshold: 512 * 1024 ** 2,
        comparison: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
        periods: 3,
      },
      {
        id: "DbConnections",
        what: `RDS connections above ${c.rdsConnectionsAlarm} for 10 minutes`,
        metric: rdsMetric("DatabaseConnections", "Maximum"),
        threshold: c.rdsConnectionsAlarm,
        comparison: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        periods: 2,
      },
      {
        id: "DbDiskQueue",
        what: "RDS disk queue depth above 20 for 15 minutes",
        metric: rdsMetric("DiskQueueDepth"),
        threshold: 20,
        comparison: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        periods: 3,
      },
    ];

    // --- caches (one node per replication group; no replica, so no ReplicationLag) ----------------
    for (const cache of resources.caches) {
      const node = { CacheClusterId: cacheNodeId(cache.name) };
      const m = (metricName: string, statistic = "Average") =>
        new cloudwatch.Metric({
          namespace: "AWS/ElastiCache",
          metricName,
          dimensionsMap: node,
          statistic,
          period: Duration.minutes(5),
        });
      const cid = pascal(cache.name);
      specs.push(
        {
          id: `Cache${cid}Cpu`,
          what: `${cache.name} cache engine CPU above 80 % for 15 minutes`,
          metric: m("EngineCPUUtilization"),
          threshold: 80,
          comparison: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
          periods: 3,
        },
        {
          id: `Cache${cid}Memory`,
          // noeviction refuses writes when full, so it warns earlier than an LRU cache.
          what: `${cache.name} cache memory above ${cache.evictionPolicy === "noeviction" ? 80 : 95} % (${cache.evictionPolicy})`,
          metric: m("DatabaseMemoryUsagePercentage", "Maximum"),
          threshold: cache.evictionPolicy === "noeviction" ? 80 : 95,
          comparison: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
          periods: 2,
        },
        {
          id: `Cache${cid}Connections`,
          what: `${cache.name} cache connections above 5000`,
          metric: m("CurrConnections", "Maximum"),
          threshold: 5000,
          comparison: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
          periods: 2,
        },
      );
    }

    // --- the host ----------------------------------------------------------------------------------
    specs.push({
      id: "HostStatus",
      what: "Host failed an EC2 status check (instance or system) for 2 minutes",
      metric: new cloudwatch.Metric({
        namespace: "AWS/EC2",
        metricName: "StatusCheckFailed",
        dimensionsMap: { InstanceId: app.instance.instanceId },
        statistic: "Maximum",
        period: Duration.minutes(1),
      }),
      threshold: 0,
      comparison: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      periods: 2,
      missing: cloudwatch.TreatMissingData.BREACHING,
    });

    for (const s of specs) {
      const alarm = new cloudwatch.Alarm(this, s.id, {
        alarmName: `${NAME_PREFIX}-${kebab(s.id)}`,
        alarmDescription: `Academorix production-selfhost: ${s.what}. Runbook: infra/selfhost/RUNBOOK-PROD.md §7.`,
        metric: s.metric,
        threshold: s.threshold,
        comparisonOperator: s.comparison,
        evaluationPeriods: s.periods,
        datapointsToAlarm: s.periods,
        treatMissingData: s.missing ?? cloudwatch.TreatMissingData.MISSING,
      });
      alarm.addAlarmAction(action);
      alarm.addOkAction(action);
      this.alarms.push(alarm);
    }

    // --- RDS events (backup failures, failover, low storage, recovery …) -----------------------------
    this.dbEvents = new rds.CfnEventSubscription(this, "DbEvents", {
      subscriptionName: `${NAME_PREFIX}-db-events`,
      snsTopicArn: this.topic.topicArn,
      sourceType: "db-instance",
      sourceIds: [DB_INSTANCE_ID],
      eventCategories: [...RDS_EVENT_CATEGORIES],
      enabled: true,
    });

    // --- logs to Better Stack (OFF unless -c betterStackLogs=true) ----------------------------------
    this.logForwarding = c.betterStackLogs ? this.forwardLogs(c, data) : undefined;
  }

  /**
   * App log group → subscription filter (warn and error only) → Firehose → the Better Stack source,
   * like infra/platform's LogForwardingStack. The ingest URL is a plain SSM String read by NAME, the
   * source token a Secrets Manager entry by NAME; refused batches go to a private bucket for 14 days.
   */
  private forwardLogs(c: SelfhostConfig, data: SelfhostDataStack): logs.CfnSubscriptionFilter {
    const failed = new s3.Bucket(this, "FailedLogBatches", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      minimumTLSVersion: 1.2,
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: data.dataKey,
      bucketKeyEnabled: true,
      lifecycleRules: [{ id: "fourteen-days", expiration: Duration.days(14) }],
      // DESTROY, never autoDeleteObjects (a Lambda custom resource): the move-back teardown empties
      // it by name first (RUNBOOK-PROD.md §1b step 3).
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const deliveryLogs = new logs.LogGroup(this, "LogDelivery", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const deliveryStream = deliveryLogs.addStream("BetterStack");
    const deliveryRole = new iam.Role(this, "LogDeliveryRole", {
      description: "Firehose writes refused batches to its private bucket and its own logs",
      assumedBy: new iam.ServicePrincipal("firehose.amazonaws.com", {
        conditions: { StringEquals: { "aws:SourceAccount": this.account } },
      }),
    });
    // Written out instead of `grantReadWrite` (s3:Abort*, s3:List*, s3:GetObject* …): the actions
    // Firehose's S3 backup uses, on its one bucket, and the data key only for S3 in this bucket.
    deliveryRole.addToPolicy(
      new iam.PolicyStatement({
        sid: "FailedBatchesBucket",
        actions: ["s3:GetBucketLocation", "s3:ListBucket", "s3:ListBucketMultipartUploads"],
        resources: [failed.bucketArn],
      }),
    );
    deliveryRole.addToPolicy(
      new iam.PolicyStatement({
        sid: "FailedBatchesObjects",
        actions: ["s3:AbortMultipartUpload", "s3:GetObject", "s3:PutObject"],
        resources: [failed.arnForObjects("*")],
      }),
    );
    deliveryRole.addToPolicy(
      new iam.PolicyStatement({
        sid: "FailedBatchesKey",
        actions: ["kms:GenerateDataKey", "kms:Decrypt"],
        resources: [data.dataKey.keyArn],
        conditions: {
          StringEquals: {
            "kms:ViaService": `s3.${this.region}.amazonaws.com`,
            "kms:EncryptionContext:aws:s3:arn": failed.bucketArn,
          },
        },
      }),
    );
    deliveryLogs.grantWrite(deliveryRole);

    const token = SecretValue.secretsManager(c.betterStackLogsTokenSecret);
    const stream = new firehose.CfnDeliveryStream(this, "LogStream", {
      deliveryStreamName: `${NAME_PREFIX}-better-stack-logs`,
      deliveryStreamType: "DirectPut",
      httpEndpointDestinationConfiguration: {
        endpointConfiguration: {
          name: "Better Stack",
          // Plain String parameter by NAME (the ingest URL holds no token).
          url: `{{resolve:ssm:${ssmPaths.betterstackLogsEndpoint}}}`,
          accessKey: token.unsafeUnwrap(),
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
    const subscriptionRole = new iam.Role(this, "LogSubscriptionRole", {
      description: "CloudWatch Logs puts the filtered app lines on the Better Stack stream",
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
    const terms = FORWARDED_LEVELS.flatMap((l) => [
      `($.level = "${l}")`,
      `($.level = "${l.toUpperCase()}")`,
    ]);
    return new logs.CfnSubscriptionFilter(this, "ForwardAppLogs", {
      logGroupName: APP_LOG_GROUP,
      destinationArn: stream.attrArn,
      roleArn: subscriptionRole.roleArn,
      filterPattern: `{ ${terms.join(" || ")} }`,
      filterName: "academorix-better-stack",
    });
  }
}

/** `DbFreeStorage` → `db-free-storage`. */
const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
