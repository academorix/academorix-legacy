// Academorix file contract:
// Purpose: the stateful half of production-selfhost (ACA-3137 part B): VPC, KMS keys, RDS Postgres, ElastiCache, the Encore buckets and the endpoint parameters, kept apart from the host so a host change can never replace a database.
// Boundary: no secret value in the template (generated secrets are CloudFormation-generated, SecureStrings are set by a person by name); nothing here is reachable from the internet.
// Runtime: node (CDK synth)
// Governing contract: infra/selfhost/RUNBOOK-PROD.md
import { CfnResource, Duration, RemovalPolicy, Stack, Tags, type StackProps } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as elasticache from "aws-cdk-lib/aws-elasticache";
import * as iam from "aws-cdk-lib/aws-iam";
import * as kms from "aws-cdk-lib/aws-kms";
import * as logs from "aws-cdk-lib/aws-logs";
import * as rds from "aws-cdk-lib/aws-rds";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as ssm from "aws-cdk-lib/aws-ssm";
import type { Construct } from "constructs";

import {
  bucketName,
  cacheGroupId,
  DB_INSTANCE_ID,
  edgeReaderUserName,
  generatedSecretNames,
  LOG_GROUPS,
  NAME_PREFIX,
  RESTRICT_DEFAULT_SG_FUNCTION,
  ssmPaths,
  type SelfhostConfig,
} from "./config.ts";
import type { EncoreResources } from "./resources.ts";
import { removalUnlessTeardown } from "./teardown.ts";

/** Props of {@link SelfhostDataStack}. */
export interface SelfhostDataStackProps extends StackProps {
  config: SelfhostConfig;
  resources: EncoreResources;
}

/**
 * The RDS engine of a PostgreSQL major (`-c pgMajor=`, default 18 in config.ts
 * `DEFAULT_POSTGRES_MAJOR`), major version only: RDS applies minor upgrades in the maintenance
 * window. The parameter group family follows the major (`postgres<major>`).
 */
const postgresVersion = (major: string) => rds.PostgresEngineVersion.of(major, major);

/**
 * `log_connections` for a major: PostgreSQL 18 made it a list, not a boolean ("1" is refused there):
 * log the connection receipt, authentication and authorization steps. Before 18 it is a boolean.
 */
export const logConnections = (major: string) =>
  Number(major) >= 18 ? "receipt,authentication,authorization" : "1";

/** Tags every selfhost resource carries (cost allocation + ownership). */
export function tagSelfhost(scope: Construct, component: string) {
  Tags.of(scope).add("app", "academorix");
  Tags.of(scope).add("component", component);
  Tags.of(scope).add("env", "production-selfhost");
  Tags.of(scope).add("managed-by", "cdk");
  Tags.of(scope).add("data-class", "personal");
}

/**
 * VPC (public subnets for the NAT only, private-with-egress for the host, isolated for data), the
 * data and messaging KMS keys, RDS Postgres (one instance; one database per Encore database is
 * created by the migration container), one ElastiCache group per Encore cache cluster (its eviction
 * policy kept), the private Encore buckets and plain-String endpoint parameters for the
 * infra-config generator.
 */
export class SelfhostDataStack extends Stack {
  readonly vpc: ec2.Vpc;
  /** Encrypts the database, caches, buckets, logs, generated secrets and SSM SecureStrings. */
  readonly dataKey: kms.Key;
  /** Encrypts SNS topics and SQS queues (its policy lets SNS deliver into encrypted queues). */
  readonly messagingKey: kms.Key;
  /** Attached to the host; the database and caches admit only it. No inbound rule. */
  readonly hostSg: ec2.SecurityGroup;
  readonly db: rds.DatabaseInstance;
  readonly dbMasterSecret: secretsmanager.ISecret;
  readonly dbAppSecret: secretsmanager.Secret;
  readonly cacheAuth: secretsmanager.Secret[];
  readonly buckets: s3.Bucket[];
  /**
   * One read-only IAM user per Encore bucket declared `public: true` (today: brand-assets). The
   * Cloudflare edge reader Worker (`edge-reader/`) signs its S3 GETs with this user's access key,
   * which a person creates and puts into the Worker's secrets; CloudFormation never creates a key.
   * The users are made by bootstrap/bootstrap.sh (`READER_USERS`) with the selfhost boundary; this
   * stack references them by name and attaches only their read policy.
   */
  readonly edgeReaders: iam.IUser[] = [];
  /** The read policy attached to each edge reader user (same order as {@link edgeReaders}). */
  readonly edgeReaderPolicies: iam.Policy[] = [];
  /** Plain-String endpoint parameters (db host, one per cache) read by the infra-config generator. */
  readonly endpointParams: ssm.StringParameter[] = [];

  constructor(scope: Construct, id: string, props: SelfhostDataStackProps) {
    super(scope, id, props);
    const c = props.config;
    const postgres = postgresVersion(c.pgMajor);
    tagSelfhost(this, "selfhost-data");

    // --- keys ------------------------------------------------------------------------------------
    this.dataKey = new kms.Key(this, "DataKey", {
      alias: `${NAME_PREFIX}-data`,
      description: "Academorix production-selfhost data (RDS, cache, S3, logs, secrets, SSM)",
      enableKeyRotation: true,
      pendingWindow: Duration.days(30),
      removalPolicy: RemovalPolicy.RETAIN,
    });
    // Key policies: `Resource: "*"` is how KMS names the key the policy is attached to (it is
    // required there and means this key only). The actions are exact, and the log groups too.
    this.dataKey.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: "CloudWatchLogs",
        principals: [new iam.ServicePrincipal(`logs.${this.region}.amazonaws.com`)],
        actions: [
          "kms:Encrypt",
          "kms:Decrypt",
          "kms:ReEncryptFrom",
          "kms:ReEncryptTo",
          "kms:GenerateDataKey",
          "kms:GenerateDataKeyWithoutPlaintext",
          "kms:DescribeKey",
        ],
        resources: ["*"],
        conditions: {
          ArnEquals: {
            "kms:EncryptionContext:aws:logs:arn": Object.values(LOG_GROUPS).map(
              (name) => `arn:aws:logs:${this.region}:${this.account}:log-group:${name}`,
            ),
          },
        },
      }),
    );
    this.messagingKey = new kms.Key(this, "MessagingKey", {
      alias: `${NAME_PREFIX}-messaging`,
      description: "Academorix production-selfhost Pub/Sub (SNS topics, SQS queues)",
      enableKeyRotation: true,
      pendingWindow: Duration.days(30),
      removalPolicy: RemovalPolicy.RETAIN,
    });
    this.messagingKey.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: "SnsDeliversToEncryptedQueues",
        principals: [new iam.ServicePrincipal("sns.amazonaws.com")],
        actions: ["kms:GenerateDataKey", "kms:Decrypt"],
        resources: ["*"],
        conditions: { StringEquals: { "aws:SourceAccount": this.account } },
      }),
    );

    // --- network ---------------------------------------------------------------------------------
    this.vpc = new ec2.Vpc(this, "Vpc", {
      ipAddresses: ec2.IpAddresses.cidr(c.vpcCidr),
      availabilityZones: [...c.azs],
      natGateways: 1,
      subnetConfiguration: [
        { name: "public", subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
        { name: "app", subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 22 },
        { name: "data", subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
      ],
      gatewayEndpoints: { S3: { service: ec2.GatewayVpcEndpointAwsService.S3 } },
      restrictDefaultSecurityGroup: true,
    });
    this.scopeRestrictDefaultSgProvider();
    const flowLogGroup = new logs.LogGroup(this, "FlowLogs", {
      logGroupName: LOG_GROUPS.vpcFlow,
      retention: c.logRetentionDays as logs.RetentionDays,
      encryptionKey: this.dataKey,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    this.vpc.addFlowLog("FlowLog", {
      destination: ec2.FlowLogDestination.toCloudWatchLogs(flowLogGroup),
      trafficType: ec2.FlowLogTrafficType.ALL,
    });

    this.hostSg = new ec2.SecurityGroup(this, "HostSg", {
      vpc: this.vpc,
      description:
        "Academorix selfhost host: no inbound; outbound for the tunnel, AWS APIs and providers",
      allowAllOutbound: true,
    });
    const dbSg = new ec2.SecurityGroup(this, "DbSg", {
      vpc: this.vpc,
      description: "Academorix selfhost database: PostgreSQL from the host only",
      allowAllOutbound: false,
    });
    dbSg.addIngressRule(this.hostSg, ec2.Port.tcp(5432), "selfhost host");
    const cacheSg = new ec2.SecurityGroup(this, "CacheSg", {
      vpc: this.vpc,
      description: "Academorix selfhost caches: Redis protocol from the host only",
      allowAllOutbound: false,
    });
    cacheSg.addIngressRule(this.hostSg, ec2.Port.tcp(6379), "selfhost host");

    // --- database --------------------------------------------------------------------------------
    const instanceIdentifier = DB_INSTANCE_ID;
    const dbLogs = new logs.LogGroup(this, "DbLogs", {
      logGroupName: LOG_GROUPS.db,
      retention: c.logRetentionDays as logs.RetentionDays,
      encryptionKey: this.dataKey,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const parameterGroup = new rds.ParameterGroup(this, "DbParams", {
      engine: rds.DatabaseInstanceEngine.postgres({ version: postgres }),
      description: "Academorix selfhost: TLS only; slow queries logged without parameters",
      parameters: {
        "rds.force_ssl": "1",
        log_min_duration_statement: "1000",
        // Statement text only, never bound values: no personal data in the database log.
        log_parameter_max_length: "0",
        log_parameter_max_length_on_error: "0",
        // A list from PostgreSQL 18 on, a boolean before (`logConnections`). log_disconnections
        // stays a boolean.
        log_connections: logConnections(c.pgMajor),
        log_disconnections: "1",
      },
    });
    const masterSecret = new rds.DatabaseSecret(this, "DbMaster", {
      username: "academorix_admin",
      secretName: generatedSecretNames.rdsMaster,
      encryptionKey: this.dataKey,
      excludeCharacters: " %+~`#$&*()|[]{}:;<>?!'/@\"\\,=^",
    });
    masterSecret.applyRemovalPolicy(RemovalPolicy.RETAIN);
    const monitoringRole = this.dbMonitoringRole();
    this.db = new rds.DatabaseInstance(this, "Db", {
      instanceIdentifier,
      engine: rds.DatabaseInstanceEngine.postgres({ version: postgres }),
      instanceType: new ec2.InstanceType(c.rdsInstanceType),
      vpc: this.vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [dbSg],
      publiclyAccessible: false,
      multiAz: false,
      credentials: rds.Credentials.fromSecret(masterSecret),
      databaseName: "academorix_admin",
      storageEncrypted: true,
      storageEncryptionKey: this.dataKey,
      storageType: rds.StorageType.GP3,
      allocatedStorage: c.rdsAllocatedGb,
      maxAllocatedStorage: c.rdsAllocatedGb * 4,
      // Automated backups = point-in-time recovery over this window.
      backupRetention: Duration.days(c.backupDays),
      preferredBackupWindow: "22:00-23:00", // UTC: 02:00-03:00 UAE, 01:00-02:00 Bahrain
      preferredMaintenanceWindow: "fri:23:30-sat:00:30",
      copyTagsToSnapshot: true,
      deletionProtection: true,
      removalPolicy: RemovalPolicy.SNAPSHOT,
      autoMinorVersionUpgrade: true,
      caCertificate: rds.CaCertificate.RDS_CA_RSA2048_G1,
      monitoringInterval: Duration.seconds(60),
      monitoringRole,
      enablePerformanceInsights: true,
      performanceInsightEncryptionKey: this.dataKey,
      cloudwatchLogsExports: ["postgresql"],
      parameterGroup,
      iamAuthentication: false,
    });
    this.db.node.addDependency(dbLogs);
    // The role and its policy exist before RDS starts Enhanced Monitoring with them.
    this.db.node.addDependency(monitoringRole);
    this.dbMasterSecret = this.db.secret!;
    // The app's login role (created by the migration container; owns every Encore database).
    this.dbAppSecret = new secretsmanager.Secret(this, "DbApp", {
      secretName: generatedSecretNames.dbApp,
      description: "Password of the academorix_app database role (generated; never output)",
      encryptionKey: this.dataKey,
      generateSecretString: { passwordLength: 48, excludePunctuation: true, includeSpace: false },
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // --- caches (one replication group per Encore CacheCluster: the eviction policy is per server)
    const cacheSubnets = new elasticache.CfnSubnetGroup(this, "CacheSubnets", {
      description: "Academorix selfhost caches",
      subnetIds: this.vpc.selectSubnets({ subnetType: ec2.SubnetType.PRIVATE_ISOLATED }).subnetIds,
    });
    this.cacheAuth = [];
    for (const cache of props.resources.caches) {
      const cid = pascal(cache.name);
      const auth = new secretsmanager.Secret(this, `CacheAuth${cid}`, {
        secretName: generatedSecretNames.cacheAuth(cache.name),
        description: `AUTH token of the ${cache.name} cache (generated; never output)`,
        encryptionKey: this.dataKey,
        generateSecretString: { passwordLength: 64, excludePunctuation: true, includeSpace: false },
        removalPolicy: RemovalPolicy.RETAIN,
      });
      this.cacheAuth.push(auth);
      const params = new elasticache.CfnParameterGroup(this, `CacheParams${cid}`, {
        cacheParameterGroupFamily: "valkey7",
        description: `Academorix selfhost ${cache.name}: maxmemory-policy ${cache.evictionPolicy}`,
        properties: { "maxmemory-policy": cache.evictionPolicy },
      });
      const group = new elasticache.CfnReplicationGroup(this, `Cache${cid}`, {
        // Fixed id: the monitor stack's alarms name the node without a cross-stack lookup.
        replicationGroupId: cacheGroupId(cache.name),
        replicationGroupDescription: `Academorix selfhost cache ${cache.name}`,
        engine: "valkey",
        engineVersion: "7.2",
        cacheNodeType: c.cacheNodeType,
        numCacheClusters: 1,
        automaticFailoverEnabled: false,
        multiAzEnabled: false,
        cacheParameterGroupName: params.ref,
        cacheSubnetGroupName: cacheSubnets.ref,
        securityGroupIds: [cacheSg.securityGroupId],
        port: 6379,
        transitEncryptionEnabled: true,
        transitEncryptionMode: "required",
        atRestEncryptionEnabled: true,
        kmsKeyId: this.dataKey.keyArn,
        authToken: auth.secretValue.unsafeUnwrap(), // a {{resolve:secretsmanager}} reference, never the value
        snapshotRetentionLimit: 0,
        autoMinorVersionUpgrade: true,
        preferredMaintenanceWindow: "sat:00:30-sat:01:30",
      });
      group.node.addDependency(auth);
      this.endpointParams.push(
        new ssm.StringParameter(this, `CacheHost${cid}`, {
          parameterName: `${ssmPaths.endpoints}/cache-${cache.name}`,
          description: `Host of the ${cache.name} cache (not secret)`,
          stringValue: group.attrPrimaryEndPointAddress,
        }),
      );
    }

    // --- buckets ---------------------------------------------------------------------------------
    const logBucket = new s3.Bucket(this, "AccessLogs", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      minimumTLSVersion: 1.2,
      versioned: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      lifecycleRules: [
        {
          id: "expire-logs",
          expiration: Duration.days(365),
          noncurrentVersionExpiration: Duration.days(7),
          abortIncompleteMultipartUploadAfter: Duration.days(1),
        },
      ],
      // RETAIN, except in the move-back teardown of the EU stacks (src/teardown.ts).
      removalPolicy: removalUnlessTeardown(c, RemovalPolicy.RETAIN),
      autoDeleteObjects: c.euTeardown,
    });
    // Every Encore bucket is private here, `public: true` ones included (brand-assets): reads go
    // through signed URLs or an edge reader, never a public bucket (RUNBOOK-PROD.md §8).
    this.buckets = props.resources.buckets.map(
      (b) =>
        new s3.Bucket(this, `Bucket${pascal(b.name)}`, {
          bucketName: bucketName(b.name, c.account),
          blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
          objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
          enforceSSL: true,
          minimumTLSVersion: 1.2,
          versioned: true,
          encryption: s3.BucketEncryption.KMS,
          encryptionKey: this.dataKey,
          bucketKeyEnabled: true,
          serverAccessLogsBucket: logBucket,
          serverAccessLogsPrefix: `${b.name}/`,
          lifecycleRules: [
            {
              id: "tidy",
              abortIncompleteMultipartUploadAfter: Duration.days(7),
              noncurrentVersionExpiration: Duration.days(30),
              expiredObjectDeleteMarker: true,
            },
          ],
          // RETAIN and kept objects, except in the move-back teardown of the EU stacks.
          removalPolicy: removalUnlessTeardown(c, RemovalPolicy.RETAIN),
          autoDeleteObjects: c.euTeardown,
        }),
    );

    // --- edge readers (public Encore buckets stay private; the Worker reads them signed) ----------
    props.resources.buckets.forEach((b, i) => {
      if (!b.public) return;
      const bucket = this.buckets[i]!;
      // The user itself is made by bootstrap/bootstrap.sh (the boundary denies iam:CreateUser to
      // CloudFormation); this stack only attaches the read policy, by the user's NAME.
      const user = iam.User.fromUserName(
        this,
        `EdgeReader${pascal(b.name)}`,
        edgeReaderUserName(b.name),
      );
      const read = new iam.Policy(this, `EdgeReader${pascal(b.name)}Read`, {
        users: [user],
        statements: [
          // GET / HEAD of objects only: no list, no write, no other bucket.
          new iam.PolicyStatement({
            sid: "ReadObjects",
            actions: ["s3:GetObject"],
            resources: [bucket.arnForObjects("*")],
          }),
          // Decrypt with the data key only for S3 reads of this one bucket (bucket keys: the
          // encryption context is the bucket ARN), so the key opens nothing else for this user.
          new iam.PolicyStatement({
            sid: "DecryptThisBucketOnly",
            actions: ["kms:Decrypt"],
            resources: [this.dataKey.keyArn],
            conditions: {
              StringEquals: {
                "kms:ViaService": `s3.${this.region}.amazonaws.com`,
                "kms:EncryptionContext:aws:s3:arn": bucket.bucketArn,
              },
            },
          }),
        ],
      });
      this.edgeReaders.push(user);
      this.edgeReaderPolicies.push(read);
    });

    // --- endpoint parameters (plain String: hosts are not secrets) ---------------------------------
    this.endpointParams.push(
      new ssm.StringParameter(this, "DbHost", {
        parameterName: `${ssmPaths.endpoints}/db-host`,
        description: "Host:port of the selfhost database (not secret)",
        stringValue: `${this.db.dbInstanceEndpointAddress}:${this.db.dbInstanceEndpointPort}`,
      }),
    );
  }

  /**
   * The RDS Enhanced Monitoring role, written out instead of CDK's default (the AWS managed
   * AmazonRDSEnhancedMonitoringRole, which allows every `RDS*` log group in every region and
   * account): the `RDSOSMetrics` log group of this account and region only. Its streams are named
   * by the instance's resource id, which exists only after the instance that needs this role, so
   * the streams of that one group are `log-stream:*`.
   */
  private dbMonitoringRole(): iam.Role {
    const group = `arn:aws:logs:${this.region}:${this.account}:log-group:RDSOSMetrics`;
    const role = new iam.Role(this, "DbMonitoringRole", {
      description: "RDS Enhanced Monitoring of the selfhost database",
      assumedBy: new iam.ServicePrincipal("monitoring.rds.amazonaws.com", {
        conditions: { StringEquals: { "aws:SourceAccount": this.account } },
      }),
    });
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: "OsMetricsLogGroup",
        actions: ["logs:CreateLogGroup", "logs:PutRetentionPolicy"],
        resources: [group, `${group}:*`],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: "OsMetricsLogStreams",
        actions: [
          "logs:CreateLogStream",
          "logs:PutLogEvents",
          "logs:DescribeLogStreams",
          "logs:GetLogEvents",
        ],
        resources: [`${group}:log-stream:*`],
      }),
    );
    return role;
  }

  /**
   * The VPC's `restrictDefaultSecurityGroup` custom resource is a CDK deploy-time Lambda whose role
   * CDK gives the AWS managed AWSLambdaBasicExecutionRole (logs on `*`). Here the function gets a
   * fixed name and its role, in place of that managed policy, writes only that function's log group.
   * @throws when CDK no longer builds the provider under the expected ids (the scoping would be lost).
   */
  private scopeRestrictDefaultSgProvider(): void {
    const provider = this.node.tryFindChild(
      "Custom::VpcRestrictDefaultSGCustomResourceProvider",
    ) as (Construct & { addToRolePolicy?: (statement: unknown) => void }) | undefined;
    const role = provider?.node.tryFindChild("Role");
    const handler = provider?.node.tryFindChild("Handler");
    if (
      !(role instanceof CfnResource) ||
      !(handler instanceof CfnResource) ||
      typeof provider?.addToRolePolicy !== "function"
    )
      throw new Error("restrict-default-SG provider not found: its role would keep logs on *");
    handler.addPropertyOverride("FunctionName", RESTRICT_DEFAULT_SG_FUNCTION);
    const group = `arn:aws:logs:${this.region}:${this.account}:log-group:/aws/lambda/${RESTRICT_DEFAULT_SG_FUNCTION}`;
    role.addPropertyDeletionOverride("ManagedPolicyArns");
    provider.addToRolePolicy({
      Sid: "CreateOwnLogGroup",
      Effect: "Allow",
      Action: "logs:CreateLogGroup",
      Resource: [group, `${group}:*`],
    });
    provider.addToRolePolicy({
      Sid: "WriteOwnLogGroup",
      Effect: "Allow",
      Action: ["logs:CreateLogStream", "logs:PutLogEvents"],
      Resource: `${group}:*`,
    });
  }
}

/** `care-files` → `CareFiles` (construct ids). */
export const pascal = (s: string) =>
  s
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join("");
