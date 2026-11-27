import { Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as accessanalyzer from "aws-cdk-lib/aws-accessanalyzer";
import * as cloudtrail from "aws-cdk-lib/aws-cloudtrail";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cwActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as config from "aws-cdk-lib/aws-config";
import * as events from "aws-cdk-lib/aws-events";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as guardduty from "aws-cdk-lib/aws-guardduty";
import * as iam from "aws-cdk-lib/aws-iam";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subs from "aws-cdk-lib/aws-sns-subscriptions";
import type { Construct } from "constructs";

import { ALERTS_TOPIC_NAME, secretNames, type PlatformConfig } from "./config.ts";
import { logGroup, ownerSecret, stackKey, tagAll } from "./constructs/common.ts";
import { LogBucket, SecureBucket } from "./constructs/secure-bucket.ts";

/*
 * The account's security baseline in the UAE region (ADR 0044 §4). Account-wide, one copy:
 *
 * - the alerts topic (`academorix-infra-alerts`, KMS-encrypted): every alarm and security event in
 *   me-central-1 lands here, including the upload-scan and ops stacks' (they address it by name).
 *   It sends to Better Stack's Amazon CloudWatch integration once the owner filled its endpoint
 *   (ACA-8), and to the alert email until then;
 * - CloudTrail: all regions, management events, log file validation, KMS-encrypted into a
 *   private bucket kept 400 days, mirrored to CloudWatch Logs for the CIS-style alarms below;
 * - IAM Access Analyzer (external access; free);
 * - GuardDuty threat detection (flag `security.guardDutyDetector`, on) with findings of medium
 *   severity and up to the topic;
 * - AWS Config (flag `security.awsConfig`, on): a cheap recorder (a few resource types, daily
 *   recording) and a handful of managed rules; non-compliance goes to the topic.
 */

export interface SecurityStackProps extends StackProps {
  config: PlatformConfig;
}

export class SecurityStack extends Stack {
  readonly topic: sns.Topic;

  constructor(scope: Construct, id: string, props: SecurityStackProps) {
    super(scope, id, props);
    const c = props.config;
    tagAll(this, "security", "account");

    const key = stackKey(this, "Key", "academorix-security", true);
    // Services that publish to the encrypted topic need to use the key.
    key.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: "AlertPublishers",
        principals: [
          new iam.ServicePrincipal("events.amazonaws.com"),
          new iam.ServicePrincipal("cloudwatch.amazonaws.com"),
        ],
        actions: ["kms:GenerateDataKey*", "kms:Decrypt"],
        resources: ["*"],
        conditions: { StringEquals: { "aws:SourceAccount": this.account } },
      }),
    );

    // CloudTrail encrypts log files with this key (its documented key policy): data keys only for
    // trails of this account, bound to our trail by SourceArn; describe to validate the key.
    const trailName = "academorix-account-trail";
    const trailArn = `arn:aws:cloudtrail:${this.region}:${this.account}:trail/${trailName}`;
    if (c.security.cloudTrail) {
      key.addToResourcePolicy(
        new iam.PolicyStatement({
          sid: "CloudTrailEncryptLogs",
          principals: [new iam.ServicePrincipal("cloudtrail.amazonaws.com")],
          actions: ["kms:GenerateDataKey*"],
          resources: ["*"],
          conditions: {
            StringLike: {
              "kms:EncryptionContext:aws:cloudtrail:arn": `arn:aws:cloudtrail:*:${this.account}:trail/*`,
            },
            StringEquals: { "aws:SourceArn": trailArn },
          },
        }),
      );
      key.addToResourcePolicy(
        new iam.PolicyStatement({
          sid: "CloudTrailDescribeKey",
          principals: [new iam.ServicePrincipal("cloudtrail.amazonaws.com")],
          actions: ["kms:DescribeKey"],
          resources: ["*"],
          conditions: { StringEquals: { "aws:SourceArn": trailArn } },
        }),
      );
    }

    // --- alerts ---------------------------------------------------------------------------------
    this.topic = new sns.Topic(this, "Alerts", {
      topicName: ALERTS_TOPIC_NAME,
      displayName: "Academorix infra alerts",
      masterKey: key,
      enforceSSL: true,
    });
    // AWS alarms reach the on-call through Better Stack's Amazon CloudWatch integration (CTO
    // decision on ACA-8, 26 Nov): the topic subscribes the integration's HTTPS endpoint, which Better
    // Stack confirms by itself, so no personal inbox has to confirm a subscription. The endpoint is
    // an owner-filled secret (it carries the integration token); the template holds only a
    // {{resolve:secretsmanager}} reference, never the value. Until the owner has filled it
    // (ci-context.sh passes alerts.betterStack=true), the alert email stays subscribed, so an alarm
    // never goes nowhere.
    const betterStackEndpoint = ownerSecret(this, "BetterStackCloudWatchUrl", {
      name: secretNames.alerts.betterStackCloudWatchUrl,
      what: "the SNS endpoint URL of the Better Stack Amazon CloudWatch integration (https://…)",
      key,
      retain: true,
    });
    if (c.alerts.betterStack)
      this.topic.addSubscription(
        new subs.UrlSubscription(betterStackEndpoint.secretValue.unsafeUnwrap(), {
          protocol: sns.SubscriptionProtocol.HTTPS,
        }),
      );
    else this.topic.addSubscription(new subs.EmailSubscription(c.alertEmail));
    for (const service of ["events.amazonaws.com", "cloudwatch.amazonaws.com"])
      this.topic.addToResourcePolicy(
        new iam.PolicyStatement({
          sid: `Publish${service.split(".")[0]}`,
          principals: [new iam.ServicePrincipal(service)],
          actions: ["sns:Publish"],
          resources: [this.topic.topicArn],
          conditions: { StringEquals: { "aws:SourceAccount": this.account } },
        }),
      );
    const toTopic = new targets.SnsTopic(this.topic);
    const alarmAction = new cwActions.SnsAction(this.topic);

    // --- CloudTrail -----------------------------------------------------------------------------
    const logBucket = new LogBucket(this, "AccessLogs", { retentionDays: 365, retain: true })
      .bucket;
    // Off when the account already had a multi-region trail (bootstrap.sh sets security.cloudTrail).
    if (c.security.cloudTrail) {
      const trailBucket = new SecureBucket(this, "Trail", {
        encryptionKey: key,
        logBucket,
        retain: true,
        noncurrentDays: 30,
        lifecycleRules: [
          {
            id: "archive-then-expire",
            transitions: [
              {
                storageClass: s3.StorageClass.GLACIER_INSTANT_RETRIEVAL,
                transitionAfter: Duration.days(90),
              },
            ],
            expiration: Duration.days(400),
          },
        ],
      }).bucket;
      const trailLogs = logGroup(this, "TrailLogs", "/academorix/cloudtrail", 90, key, true);
      void new cloudtrail.Trail(this, "CloudTrail", {
        trailName,
        bucket: trailBucket,
        encryptionKey: key,
        isMultiRegionTrail: true,
        includeGlobalServiceEvents: true,
        enableFileValidation: true,
        managementEvents: cloudtrail.ReadWriteType.ALL,
        sendToCloudWatchLogs: true,
        cloudWatchLogGroup: trailLogs,
      });

      // CIS-style metric filters on the trail → alarms on the topic.
      const watch: Record<string, string> = {
        RootUsage:
          '{ $.userIdentity.type = "Root" && $.userIdentity.invokedBy NOT EXISTS && $.eventType != "AwsServiceEvent" }',
        ConsoleLoginWithoutMfa:
          '{ ($.eventName = "ConsoleLogin") && ($.additionalEventData.MFAUsed != "Yes") && ($.userIdentity.type = "IAMUser") && ($.responseElements.ConsoleLogin = "Success") }',
        IamPolicyChange:
          "{ ($.eventSource = iam.amazonaws.com) && (($.eventName = DeleteGroupPolicy) || ($.eventName = DeleteRolePolicy) || ($.eventName = DeleteUserPolicy) || ($.eventName = PutGroupPolicy) || ($.eventName = PutRolePolicy) || ($.eventName = PutUserPolicy) || ($.eventName = CreatePolicy) || ($.eventName = DeletePolicy) || ($.eventName = CreatePolicyVersion) || ($.eventName = AttachRolePolicy) || ($.eventName = DetachRolePolicy) || ($.eventName = AttachUserPolicy) || ($.eventName = DetachUserPolicy) || ($.eventName = CreateAccessKey)) }",
        TrailChange:
          "{ ($.eventName = CreateTrail) || ($.eventName = UpdateTrail) || ($.eventName = DeleteTrail) || ($.eventName = StartLogging) || ($.eventName = StopLogging) }",
        KmsKeyDisabledOrDeleted:
          "{ ($.eventSource = kms.amazonaws.com) && (($.eventName = DisableKey) || ($.eventName = ScheduleKeyDeletion)) }",
      };
      for (const [name, pattern] of Object.entries(watch)) {
        const metric = new logs.MetricFilter(this, `${name}Filter`, {
          logGroup: trailLogs,
          filterPattern: logs.FilterPattern.literal(pattern),
          metricNamespace: "Academorix/Security",
          metricName: name,
          metricValue: "1",
          defaultValue: 0,
        }).metric({ statistic: "Sum", period: Duration.minutes(5) });
        new cloudwatch.Alarm(this, `${name}Alarm`, {
          alarmName: `academorix-security-${name}`,
          metric,
          threshold: 1,
          evaluationPeriods: 1,
          comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
          treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        }).addAlarmAction(alarmAction);
      }
    }

    // --- IAM Access Analyzer (one account analyzer per region; skipped when one already exists) ---
    if (c.security.accessAnalyzer)
      void new accessanalyzer.CfnAnalyzer(this, "AccessAnalyzer", {
        analyzerName: "academorix-account",
        type: "ACCOUNT",
      });
    void new events.Rule(this, "AccessAnalyzerFindings", {
      description: "IAM Access Analyzer: a resource shared outside the account",
      eventPattern: {
        source: ["aws.access-analyzer"],
        detailType: ["Access Analyzer Finding"],
        detail: { status: ["ACTIVE"] },
      },
      targets: [toTopic],
    });

    // --- GuardDuty threat detection -------------------------------------------------------------
    if (c.security.guardDutyDetector) {
      void new guardduty.CfnDetector(this, "GuardDuty", {
        enable: true,
        findingPublishingFrequency: "FIFTEEN_MINUTES",
      });
      void new events.Rule(this, "GuardDutyFindings", {
        description: "GuardDuty findings, medium severity and up",
        eventPattern: {
          source: ["aws.guardduty"],
          detailType: ["GuardDuty Finding"],
          detail: { severity: [{ numeric: [">=", 4] }] },
        },
        targets: [toTopic],
      });
    }

    // --- AWS Config (cheap profile) -------------------------------------------------------------
    if (c.security.awsConfig) {
      const configBucket = new SecureBucket(this, "Config", {
        logBucket,
        retain: true,
        lifecycleRules: [{ id: "expire", expiration: Duration.days(365) }],
      }).bucket;
      const role = new iam.Role(this, "ConfigRole", {
        assumedBy: new iam.ServicePrincipal("config.amazonaws.com"),
        managedPolicies: [
          iam.ManagedPolicy.fromAwsManagedPolicyName("service-role/AWS_ConfigRole"),
        ],
      });
      configBucket.grantPut(role);
      configBucket.addToResourcePolicy(
        new iam.PolicyStatement({
          sid: "ConfigAclCheck",
          principals: [new iam.ServicePrincipal("config.amazonaws.com")],
          actions: ["s3:GetBucketAcl", "s3:ListBucket"],
          resources: [configBucket.bucketArn],
          conditions: { StringEquals: { "AWS:SourceAccount": this.account } },
        }),
      );
      configBucket.addToResourcePolicy(
        new iam.PolicyStatement({
          sid: "ConfigWrite",
          principals: [new iam.ServicePrincipal("config.amazonaws.com")],
          actions: ["s3:PutObject"],
          resources: [configBucket.arnForObjects(`AWSLogs/${this.account}/Config/*`)],
          conditions: {
            StringEquals: {
              "AWS:SourceAccount": this.account,
              "s3:x-amz-acl": "bucket-owner-full-control",
            },
          },
        }),
      );
      const recorder = new config.CfnConfigurationRecorder(this, "Recorder", {
        name: "academorix",
        roleArn: role.roleArn,
        recordingGroup: {
          allSupported: false,
          includeGlobalResourceTypes: false,
          resourceTypes: [
            "AWS::S3::Bucket",
            "AWS::EC2::SecurityGroup",
            "AWS::RDS::DBInstance",
            // No AWS::IAM::* here: regions launched after 2022 (me-central-1) can't record IAM
            // (global) types; IAM changes are covered by the CloudTrail alarms above.
            "AWS::KMS::Key",
            "AWS::CloudTrail::Trail",
          ],
          recordingStrategy: { useOnly: "INCLUSION_BY_RESOURCE_TYPES" },
        },
        recordingMode: { recordingFrequency: "DAILY" },
      });
      const channel = new config.CfnDeliveryChannel(this, "Delivery", {
        name: "academorix",
        s3BucketName: configBucket.bucketName,
        configSnapshotDeliveryProperties: { deliveryFrequency: "TwentyFour_Hours" },
      });
      channel.node.addDependency(recorder);
      const rules: Record<string, string> = {
        S3PublicRead: "S3_BUCKET_PUBLIC_READ_PROHIBITED",
        S3PublicWrite: "S3_BUCKET_PUBLIC_WRITE_PROHIBITED",
        S3TlsOnly: "S3_BUCKET_SSL_REQUESTS_ONLY",
        RdsEncrypted: "RDS_STORAGE_ENCRYPTED",
        RdsNotPublic: "RDS_INSTANCE_PUBLIC_ACCESS_CHECK",
        NoOpenSsh: "INCOMING_SSH_DISABLED",
        RootNoAccessKey: "IAM_ROOT_ACCESS_KEY_CHECK",
        RootMfa: "ROOT_ACCOUNT_MFA_ENABLED",
        TrailOn: "CLOUD_TRAIL_ENABLED",
      };
      const periodic = new Set([
        "IAM_ROOT_ACCESS_KEY_CHECK",
        "ROOT_ACCOUNT_MFA_ENABLED",
        "CLOUD_TRAIL_ENABLED",
      ]);
      for (const [rid, identifier] of Object.entries(rules)) {
        const rule = new config.ManagedRule(this, rid, {
          identifier,
          configRuleName: `academorix-${rid}`,
          maximumExecutionFrequency: periodic.has(identifier)
            ? config.MaximumExecutionFrequency.TWENTY_FOUR_HOURS
            : undefined,
        });
        rule.node.addDependency(recorder);
      }
      void new events.Rule(this, "ConfigNonCompliant", {
        description: "AWS Config: a resource turned NON_COMPLIANT",
        eventPattern: {
          source: ["aws.config"],
          detailType: ["Config Rules Compliance Change"],
          detail: { newEvaluationResult: { complianceType: ["NON_COMPLIANT"] } },
        },
        targets: [toTopic],
      });
    }
  }
}
