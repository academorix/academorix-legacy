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
import { allowPullThrough, image } from "./constructs/images.ts";
import { LogBucket, SecureBucket } from "./constructs/secure-bucket.ts";

/*
 * Turborepo remote cache for CI (ADR 0044 §11), me-central-1. Build artifacts only: no personal
 * data, nothing from an academy.
 *
 * Pull requests must never write (PR code could poison results that main later replays). The
 * server's static-token mode has no read-only token, so the task runs it twice on one bucket:
 *   turbo-cache-ro  READ_ONLY=true, localhost:3001, TURBO_TOKEN_READ  → turbo-cache.academorix.com
 *   turbo-cache-rw  read-write,     localhost:3000, TURBO_TOKEN_WRITE → turbo-cache-write.academorix.com
 *   cloudflared     publishes both hostnames through one Cloudflare Tunnel
 * Pull-request jobs get only the read host and TURBO_TOKEN_READ; the write token is released only
 * to push jobs on main / integrate/* (runbook §10). A write sent to the read host is refused by the
 * server whatever token it carries.
 *
 * One Fargate task (ARM64, public subnet for outbound only, no inbound rule; the servers listen on
 * localhost only, cloudflared is their one client).
 * Fargate, not Lambda: a function URL caps request bodies at 6 MB and turbo uploads larger
 * artifacts; Cloudflare's 100 MB request limit is the ceiling here.
 *
 * The bucket: private, KMS, TLS only, versioned, access-logged; artifacts expire after 14 days.
 * CI reads TURBO_API / TURBO_TOKEN_READ / TURBO_TOKEN_WRITE / TURBO_TEAM (runbook §10).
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
    const tokenRead = generatedSecret(this, "TurboTokenRead", {
      name: secretNames.ciCache.turboTokenRead,
      description:
        "TURBO_TOKEN_READ: the read-only cache (generated; the owner copies it into Infisical /ci)",
      key,
      length: 64,
      retain: false,
    });
    const tokenWrite = generatedSecret(this, "TurboTokenWrite", {
      name: secretNames.ciCache.turboTokenWrite,
      description:
        "TURBO_TOKEN_WRITE: the read-write cache, push jobs on main / integrate/* only (generated; the owner copies it into Infisical)",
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
      cpu: c.ciCache.cpu,
      memoryLimitMiB: c.ciCache.memoryMiB,
      runtimePlatform: {
        cpuArchitecture: ecs.CpuArchitecture.ARM64,
        operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
      },
    });
    const executionRole = task.obtainExecutionRole();
    key.grantDecrypt(executionRole);
    allowPullThrough(executionRole, c.ciCache.useRegistry);
    bucket.grantReadWrite(task.taskRole);

    const server = (name: string, port: number, token: typeof tokenRead, readOnly: boolean) =>
      task.addContainer(name, {
        image: image(this, "turboCache", c.ciCache.useRegistry),
        environment: {
          NODE_ENV: "production",
          PORT: String(port),
          HOST: "127.0.0.1",
          STORAGE_PROVIDER: "s3",
          STORAGE_PATH: bucket.bucketName,
          S3_REGION: UAE_REGION,
          LOG_LEVEL: "info",
          BODY_LIMIT: String(100 * 1024 * 1024),
          READ_ONLY: String(readOnly),
        },
        secrets: { TURBO_TOKEN: ecs.Secret.fromSecretsManager(token) },
        logging: ecs.LogDrivers.awsLogs({ logGroup: log, streamPrefix: name }),
      });
    const ro = server("turbo-cache-ro", 3001, tokenRead, true);
    const rw = server("turbo-cache-rw", 3000, tokenWrite, false);
    addCloudflared(task, ecs.Secret.fromSecretsManager(tunnelToken), log, {
      useRegistry: c.ciCache.useRegistry,
    }).addContainerDependencies(
      { container: ro, condition: ecs.ContainerDependencyCondition.START },
      { container: rw, condition: ecs.ContainerDependencyCondition.START },
    );

    const sg = new ec2.SecurityGroup(this, "TaskSg", {
      vpc,
      description: "Academorix CI cache task: no inbound; outbound to S3 and Cloudflare",
      allowAllOutbound: true,
    });
    void new ecs.FargateService(this, "Service", {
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

    void new CfnOutput(this, "TurboApiRead", {
      value: `https://${hostnames.ciCache}`,
      description:
        "TURBO_API for pull requests and every read (tunnel origin http://localhost:3001)",
    });
    void new CfnOutput(this, "TurboApiWrite", {
      value: `https://${hostnames.ciCacheWrite}`,
      description:
        "TURBO_API for push jobs on main / integrate/* only (tunnel origin http://localhost:3000)",
    });
    void new CfnOutput(this, "TurboTokenSecretNames", {
      value: `${secretNames.ciCache.turboTokenRead},${secretNames.ciCache.turboTokenWrite}`,
      description:
        "Secrets Manager entries holding TURBO_TOKEN_READ / TURBO_TOKEN_WRITE (values never output)",
    });
  }
}
