import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecs from "aws-cdk-lib/aws-ecs";
import type { Construct } from "constructs";

import { hostnames, secretNames, UAE_REGION, type PlatformConfig } from "./config.ts";
import {
  addCloudflared,
  egressOnlyVpc,
  generatedSecret,
  logGroup,
  ownerSecret,
  stackKey,
  tagAll,
} from "./constructs/common.ts";
import { IMAGES } from "./constructs/images.ts";
import { LogBucket, SecureBucket } from "./constructs/secure-bucket.ts";

/*
 * Turborepo remote cache for CI (ADR 0044 §11), me-central-1. Build artifacts only: no personal
 * data, nothing from an academy.
 *
 * One Fargate task (ARM64, public subnet for outbound only, no inbound rule):
 *   turbo-cache   ducktors/turborepo-remote-cache (open source) on localhost:3000, S3 storage
 *                 through the task role, bearer-token auth (TURBO_TOKEN from Secrets Manager)
 *   cloudflared   publishes https://turbo-cache.academorix.com through a Cloudflare Tunnel
 * Fargate, not Lambda: a function URL caps request bodies at 6 MB and turbo uploads larger
 * artifacts; Cloudflare's 100 MB request limit is the ceiling here.
 *
 * The bucket: private, KMS, TLS only, versioned, access-logged; artifacts expire after 14 days.
 * CI reads TURBO_API / TURBO_TOKEN / TURBO_TEAM from Infisical `/ci` (runbook §10).
 */

export interface CiCacheStackProps extends StackProps {
  config: PlatformConfig;
}

export class CiCacheStack extends Stack {
  constructor(scope: Construct, id: string, props: CiCacheStackProps) {
    super(scope, id, props);
    const c = props.config;
    tagAll(this, "ci-cache", "production");

    const key = stackKey(this, "Key", "academorix-ci-cache", false);
    const vpc = egressOnlyVpc(this, "Vpc", "10.60.0.0/16", key);
    const logBucket = new LogBucket(this, "AccessLogs", { retentionDays: 30, retain: false })
      .bucket;
    const bucket = new SecureBucket(this, "Artifacts", {
      encryptionKey: key,
      logBucket,
      retain: false,
      noncurrentDays: 1,
      lifecycleRules: [{ id: "expire-artifacts", expiration: Duration.days(14) }],
    }).bucket;

    const tunnelToken = ownerSecret(this, "TunnelToken", {
      name: secretNames.ciCache.tunnelToken,
      what: "the Cloudflare Tunnel token of tunnel academorix-ci-cache",
      key,
      retain: false,
    });
    const turboToken = generatedSecret(this, "TurboToken", {
      name: secretNames.ciCache.turboToken,
      description:
        "TURBO_TOKEN for the CI cache (generated; the owner copies it into Infisical /ci as TURBO_TOKEN)",
      key,
      length: 64,
      retain: false,
    });

    const log = logGroup(this, "Logs", "/academorix/ci-cache", 30, key, false);
    const cluster = new ecs.Cluster(this, "Cluster", {
      clusterName: "academorix-ci-cache",
      vpc,
      containerInsightsV2: ecs.ContainerInsights.DISABLED,
    });
    const task = new ecs.FargateTaskDefinition(this, "Task", {
      family: "academorix-ci-cache",
      cpu: 512,
      memoryLimitMiB: 1024,
      runtimePlatform: {
        cpuArchitecture: ecs.CpuArchitecture.ARM64,
        operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
      },
    });
    key.grantDecrypt(task.obtainExecutionRole());
    bucket.grantReadWrite(task.taskRole);

    const server = task.addContainer("turbo-cache", {
      image: ecs.ContainerImage.fromRegistry(IMAGES.turboCache),
      environment: {
        NODE_ENV: "production",
        PORT: "3000",
        HOST: "127.0.0.1",
        STORAGE_PROVIDER: "s3",
        STORAGE_PATH: bucket.bucketName,
        S3_REGION: UAE_REGION,
        LOG_LEVEL: "info",
        BODY_LIMIT: String(100 * 1024 * 1024),
      },
      secrets: { TURBO_TOKEN: ecs.Secret.fromSecretsManager(turboToken) },
      logging: ecs.LogDrivers.awsLogs({ logGroup: log, streamPrefix: "server" }),
    });
    addCloudflared(task, ecs.Secret.fromSecretsManager(tunnelToken), log).addContainerDependencies({
      container: server,
      condition: ecs.ContainerDependencyCondition.START,
    });

    const sg = new ec2.SecurityGroup(this, "TaskSg", {
      vpc,
      description: "Academorix CI cache task: no inbound; outbound to S3 and Cloudflare",
      allowAllOutbound: true,
    });
    new ecs.FargateService(this, "Service", {
      serviceName: "turbo-cache",
      cluster,
      taskDefinition: task,
      desiredCount: c.ciCache.run ? 1 : 0,
      assignPublicIp: true, // outbound only: the security group has no inbound rule
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      securityGroups: [sg],
      circuitBreaker: { enable: true, rollback: true },
      minHealthyPercent: 100,
      maxHealthyPercent: 200,
      platformVersion: ecs.FargatePlatformVersion.LATEST,
      propagateTags: ecs.PropagatedTagSource.SERVICE,
    });

    new CfnOutput(this, "TurboApi", {
      value: `https://${hostnames.ciCache}`,
      description: "TURBO_API for CI (Infisical /ci)",
    });
    new CfnOutput(this, "TurboTokenSecretName", {
      value: secretNames.ciCache.turboToken,
      description:
        "Secrets Manager entry holding TURBO_TOKEN (copy its value into Infisical /ci; never output)",
    });
  }
}
