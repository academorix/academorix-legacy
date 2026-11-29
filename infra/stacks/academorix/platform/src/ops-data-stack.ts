import { Duration, RemovalPolicy, Stack, Token, type StackProps } from "aws-cdk-lib";
import * as backup from "aws-cdk-lib/aws-backup";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cwActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as elasticache from "aws-cdk-lib/aws-elasticache";
import * as events from "aws-cdk-lib/aws-events";
import type * as kms from "aws-cdk-lib/aws-kms";
import * as rds from "aws-cdk-lib/aws-rds";
import * as s3 from "aws-cdk-lib/aws-s3";
import type * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as sns from "aws-cdk-lib/aws-sns";
import type { Construct } from "constructs";

import { secretNames, type OpsStageConfig, type StageName } from "./config.ts";
import {
  alertsTopicArn,
  flowLogs,
  generatedSecret,
  logGroup,
  ownerSecret,
  stackKey,
  tagAll,
  twoAzs,
} from "./constructs/common.ts";
import { LogBucket, SecureBucket } from "./constructs/secure-bucket.ts";

/*
 * The stateful half of the ops apps (ADR 0044 §3), me-central-1, one per stage. Kept apart from the
 * compute (`OpsAppsStack`) so a service change can never replace a database.
 *
 * - VPC: public subnets (NAT only), private subnets with egress (Fargate tasks), isolated subnets
 *   (database, cache). Flow logs to CloudWatch. Nothing here has a public address.
 * - KMS key (rotation on) for the database, cache, secrets, buckets and logs.
 * - RDS PostgreSQL 17, one instance with a database per app (created by the apps' init container),
 *   encrypted, TLS forced, 14-day automated backups, deletion protection and snapshot-on-delete in
 *   production, Multi-AZ by flag (on for production).
 * - ElastiCache Valkey (one small replication group, one logical database per app), TLS, AUTH
 *   token, encrypted at rest, a replica + automatic failover when Multi-AZ.
 * - S3 attachment buckets for Chatwoot, Twenty and GlitchTip (SecureBucket: KMS, versioned,
 *   lifecycle, access-logged, TLS only, private).
 * - Secrets Manager: generated app secrets (never output) and the owner-filled placeholders.
 * - AWS Backup: daily (35 days) and monthly (1 year) recovery points of the database in a
 *   KMS-encrypted vault, on top of RDS's own 14-day point-in-time recovery.
 * - Alarms (database CPU, free storage, memory; cache memory) to the alerts topic.
 */

export interface OpsDataStackProps extends StackProps {
  config: OpsStageConfig;
}

/** Major version only: RDS picks the current minor and applies minor upgrades in the maintenance window. */
const POSTGRES = rds.PostgresEngineVersion.of("17", "17");

export const APP_DATABASES = ["chatwoot", "twenty", "glitchtip"] as const;
export type OpsApp = (typeof APP_DATABASES)[number];
/** Logical Valkey database per app (one replication group, no key collisions). */
export const CACHE_DB: Record<OpsApp, number> = { chatwoot: 0, twenty: 1, glitchtip: 2 };

export class OpsDataStack extends Stack {
  readonly stage: StageName;
  readonly vpc: ec2.Vpc;
  readonly key: kms.Key;
  /** Attached to every ops task; the database and cache admit it. */
  readonly clientSg: ec2.SecurityGroup;
  readonly db: rds.DatabaseInstance;
  readonly dbMasterSecret: secretsmanager.ISecret;
  readonly cacheHost: string;
  readonly cacheAuth: secretsmanager.Secret;
  readonly buckets: Record<OpsApp, s3.Bucket>;
  readonly appSecrets: {
    dbPassword: Record<OpsApp, secretsmanager.Secret>;
    chatwootSecretKeyBase: secretsmanager.Secret;
    twentyEncryptionKey: secretsmanager.Secret;
    twentyAppSecret: secretsmanager.Secret;
    glitchtipSecretKey: secretsmanager.Secret;
    smtpPassword: secretsmanager.Secret;
    tunnelToken: secretsmanager.Secret;
  };

  constructor(scope: Construct, id: string, props: OpsDataStackProps) {
    super(scope, id, props);
    const c = props.config;
    this.stage = c.stage;
    const retain = c.protectData;
    tagAll(this, "ops-apps", c.stage);
    const names = secretNames.ops(c.stage);

    this.key = stackKey(this, "Key", `academorix-ops-${c.stage}`, true);

    // --- network ---------------------------------------------------------------------------------
    this.vpc = new ec2.Vpc(this, "Vpc", {
      ipAddresses: ec2.IpAddresses.cidr(c.vpcCidr),
      availabilityZones: twoAzs(this),
      natGateways: c.natGateways,
      subnetConfiguration: [
        { name: "public", subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
        { name: "app", subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 22 },
        { name: "data", subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
      ],
      gatewayEndpoints: { S3: { service: ec2.GatewayVpcEndpointAwsService.S3 } },
      restrictDefaultSecurityGroup: true,
    });
    flowLogs(this, this.vpc, this.key, c.logRetentionDays);

    this.clientSg = new ec2.SecurityGroup(this, "ClientSg", {
      vpc: this.vpc,
      description: "Academorix ops tasks (database and cache clients); no inbound",
      allowAllOutbound: true,
    });
    const dbSg = new ec2.SecurityGroup(this, "DbSg", {
      vpc: this.vpc,
      description: "Academorix ops database: PostgreSQL from ops tasks only",
      allowAllOutbound: false,
    });
    dbSg.addIngressRule(this.clientSg, ec2.Port.tcp(5432), "ops tasks");
    const cacheSg = new ec2.SecurityGroup(this, "CacheSg", {
      vpc: this.vpc,
      description: "Academorix ops cache: Valkey from ops tasks only",
      allowAllOutbound: false,
    });
    cacheSg.addIngressRule(this.clientSg, ec2.Port.tcp(6379), "ops tasks");

    const topic = sns.Topic.fromTopicArn(this, "Alerts", alertsTopicArn(this));
    const alarmAction = new cwActions.SnsAction(topic);

    // --- database --------------------------------------------------------------------------------
    const instanceIdentifier = `academorix-ops-${c.stage}`;
    // Pre-created so retention and encryption are ours (no log-retention Lambda).
    const dbLogs = logGroup(
      this,
      "DbLogs",
      `/aws/rds/instance/${instanceIdentifier}/postgresql`,
      c.logRetentionDays,
      this.key,
      retain,
    );
    const parameterGroup = new rds.ParameterGroup(this, "DbParams", {
      engine: rds.DatabaseInstanceEngine.postgres({ version: POSTGRES }),
      description: "Academorix ops: TLS only, slow-query and connection logging",
      parameters: {
        "rds.force_ssl": "1",
        log_min_duration_statement: "1000",
        log_connections: "1",
        log_disconnections: "1",
        "rds.log_retention_period": "1440",
      },
    });
    const masterSecret = new rds.DatabaseSecret(this, "DbMaster", {
      username: "ops_admin",
      secretName: names.rdsMaster,
      encryptionKey: this.key,
      excludeCharacters: " %+~`#$&*()|[]{}:;<>?!'/@\"\\,=^",
    });
    masterSecret.applyRemovalPolicy(retain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY);
    this.db = new rds.DatabaseInstance(this, "Db", {
      instanceIdentifier,
      engine: rds.DatabaseInstanceEngine.postgres({ version: POSTGRES }),
      instanceType: new ec2.InstanceType(c.rdsInstanceType),
      vpc: this.vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [dbSg],
      publiclyAccessible: false,
      multiAz: c.multiAz,
      credentials: rds.Credentials.fromSecret(masterSecret),
      databaseName: "ops",
      storageEncrypted: true,
      storageEncryptionKey: this.key,
      storageType: rds.StorageType.GP3,
      allocatedStorage: c.rdsAllocatedGb,
      maxAllocatedStorage: c.rdsAllocatedGb * 4,
      backupRetention: Duration.days(14),
      preferredBackupWindow: "22:00-23:00", // 02:00-03:00 UAE
      preferredMaintenanceWindow: "fri:23:30-sat:00:30",
      copyTagsToSnapshot: true,
      deletionProtection: retain,
      removalPolicy: retain ? RemovalPolicy.SNAPSHOT : RemovalPolicy.DESTROY,
      autoMinorVersionUpgrade: true,
      caCertificate: rds.CaCertificate.RDS_CA_RSA2048_G1,
      monitoringInterval: Duration.seconds(60),
      cloudwatchLogsExports: ["postgresql"],
      parameterGroup,
      iamAuthentication: false,
    });
    this.db.node.addDependency(dbLogs);
    this.dbMasterSecret = this.db.secret!;

    // --- cache -----------------------------------------------------------------------------------
    this.cacheAuth = generatedSecret(this, "CacheAuth", {
      name: names.redisAuth,
      description: "Valkey AUTH token for the ops cache (generated; never output)",
      key: this.key,
      length: 64,
      retain,
    });
    const cacheSubnets = new elasticache.CfnSubnetGroup(this, "CacheSubnets", {
      description: `Academorix ops cache (${c.stage})`,
      subnetIds: this.vpc.selectSubnets({ subnetType: ec2.SubnetType.PRIVATE_ISOLATED }).subnetIds,
    });
    const cacheLogs = logGroup(
      this,
      "CacheLogs",
      `/academorix/ops/${c.stage}/valkey`,
      c.logRetentionDays,
      this.key,
      retain,
    );
    const cache = new elasticache.CfnReplicationGroup(this, "Cache", {
      replicationGroupDescription: `Academorix ops cache (${c.stage})`,
      engine: "valkey",
      engineVersion: "7.2",
      cacheNodeType: c.cacheNodeType,
      numCacheClusters: c.cacheNodes,
      automaticFailoverEnabled: c.cacheNodes === 2,
      multiAzEnabled: c.cacheNodes === 2,
      cacheSubnetGroupName: cacheSubnets.ref,
      securityGroupIds: [cacheSg.securityGroupId],
      port: 6379,
      transitEncryptionEnabled: true,
      transitEncryptionMode: "required",
      atRestEncryptionEnabled: true,
      kmsKeyId: this.key.keyArn,
      authToken: this.cacheAuth.secretValue.unsafeUnwrap(), // a {{resolve:secretsmanager}} reference, never the value
      snapshotRetentionLimit: retain ? 3 : 0,
      autoMinorVersionUpgrade: true,
      preferredMaintenanceWindow: "sat:00:30-sat:01:30",
      logDeliveryConfigurations: [
        {
          destinationType: "cloudwatch-logs",
          logFormat: "json",
          logType: "slow-log",
          destinationDetails: { cloudWatchLogsDetails: { logGroup: cacheLogs.logGroupName } },
        },
      ],
    });
    cache.applyRemovalPolicy(retain ? RemovalPolicy.SNAPSHOT : RemovalPolicy.DESTROY);
    cache.node.addDependency(this.cacheAuth);
    this.cacheHost = cache.attrPrimaryEndPointAddress;

    // --- buckets ---------------------------------------------------------------------------------
    const logBucket = new LogBucket(this, "AccessLogs", { retentionDays: 365, retain }).bucket;
    const appBucket = (app: OpsApp) =>
      new SecureBucket(this, `${app[0]!.toUpperCase()}${app.slice(1)}Files`, {
        encryptionKey: this.key,
        logBucket,
        retain,
        noncurrentDays: 90,
        lifecycleRules: [
          {
            id: "infrequent-after-90-days",
            transitions: [
              {
                storageClass: s3.StorageClass.INFREQUENT_ACCESS,
                transitionAfter: Duration.days(90),
              },
            ],
          },
        ],
      }).bucket;
    this.buckets = {
      chatwoot: appBucket("chatwoot"),
      twenty: appBucket("twenty"),
      glitchtip: appBucket("glitchtip"),
    };

    // --- secrets ---------------------------------------------------------------------------------
    const gen = (sid: string, name: string, description: string, length = 48) =>
      generatedSecret(this, sid, { name, description, key: this.key, length, retain });
    this.appSecrets = {
      dbPassword: {
        chatwoot: gen(
          "ChatwootDb",
          names.chatwootDb,
          "Chatwoot database role password (generated)",
        ),
        twenty: gen("TwentyDb", names.twentyDb, "Twenty database role password (generated)"),
        glitchtip: gen(
          "GlitchtipDb",
          names.glitchtipDb,
          "GlitchTip database role password (generated)",
        ),
      },
      chatwootSecretKeyBase: gen(
        "ChatwootSecretKeyBase",
        names.chatwootSecretKeyBase,
        "Chatwoot SECRET_KEY_BASE (generated)",
        128,
      ),
      twentyEncryptionKey: gen(
        "TwentyEncryptionKey",
        names.twentyEncryptionKey,
        "Twenty ENCRYPTION_KEY (generated; rotating needs FALLBACK_ENCRYPTION_KEY)",
        64,
      ),
      twentyAppSecret: gen(
        "TwentyAppSecret",
        names.twentyAppSecret,
        "Twenty APP_SECRET (generated; signs tokens)",
        64,
      ),
      glitchtipSecretKey: gen(
        "GlitchtipSecretKey",
        names.glitchtipSecretKey,
        "GlitchTip SECRET_KEY (generated)",
        64,
      ),
      smtpPassword: ownerSecret(this, "SmtpPassword", {
        name: names.smtpPassword,
        what: "a Resend API key with Sending access to academorix.com (SMTP user is `resend`)",
        key: this.key,
        retain,
      }),
      tunnelToken: ownerSecret(this, "TunnelToken", {
        name: names.tunnelToken,
        what: `the Cloudflare Tunnel token of tunnel academorix-ops-${c.stage}`,
        key: this.key,
        retain,
      }),
    };

    // --- backups ---------------------------------------------------------------------------------
    const vault = new backup.BackupVault(this, "Vault", {
      backupVaultName: `academorix-ops-${c.stage}`,
      encryptionKey: this.key,
      removalPolicy: retain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });
    const plan = new backup.BackupPlan(this, "BackupPlan", {
      backupPlanName: `academorix-ops-${c.stage}`,
      backupVault: vault,
      backupPlanRules: [
        new backup.BackupPlanRule({
          ruleName: "daily-35d",
          scheduleExpression: events.Schedule.cron({ hour: "23", minute: "30" }),
          deleteAfter: Duration.days(35),
        }),
        ...(retain
          ? [
              new backup.BackupPlanRule({
                ruleName: "monthly-1y",
                scheduleExpression: events.Schedule.cron({ day: "1", hour: "0", minute: "30" }),
                deleteAfter: Duration.days(365),
              }),
            ]
          : []),
      ],
    });
    plan.addSelection("Database", {
      resources: [backup.BackupResource.fromRdsDatabaseInstance(this.db)],
    });

    // --- alarms ----------------------------------------------------------------------------------
    const alarm = (aid: string, metric: cloudwatch.IMetric, threshold: number, below = false) =>
      new cloudwatch.Alarm(this, aid, {
        alarmName: `academorix-ops-${c.stage}-${aid}`,
        metric,
        threshold,
        evaluationPeriods: 3,
        comparisonOperator: below
          ? cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD
          : cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.MISSING,
      }).addAlarmAction(alarmAction);
    alarm("DbCpuHigh", this.db.metricCPUUtilization({ period: Duration.minutes(5) }), 80);
    alarm(
      "DbStorageLow",
      this.db.metricFreeStorageSpace({ period: Duration.minutes(5) }),
      Token.asNumber(5 * 1024 ** 3),
      true,
    );
    alarm(
      "DbMemoryLow",
      this.db.metricFreeableMemory({ period: Duration.minutes(5) }),
      200 * 1024 ** 2,
      true,
    );
    alarm(
      "CacheMemoryHigh",
      new cloudwatch.Metric({
        namespace: "AWS/ElastiCache",
        metricName: "DatabaseMemoryUsagePercentage",
        dimensionsMap: { CacheClusterId: `${cache.ref}-001` },
        period: Duration.minutes(5),
        statistic: "Maximum",
      }),
      80,
    );
  }
}
