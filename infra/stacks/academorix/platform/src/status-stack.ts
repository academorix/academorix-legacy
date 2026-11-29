import { readFileSync } from "node:fs";

import { CfnOutput, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as efs from "aws-cdk-lib/aws-efs";
import type { Construct } from "constructs";

import { hostnames, secretNames, type PlatformConfig } from "./config.ts";
import {
  addCloudflared,
  egressOnlyVpc,
  logGroup,
  ownerSecret,
  stackKey,
  tagAll,
} from "./constructs/common.ts";
import { IMAGES } from "./constructs/images.ts";

/*
 * The status page and outside-in monitor (ADR 0044 §7), eu-west-1 — deliberately outside the UAE so
 * it survives a me-central-1 outage; it holds no personal data (check results only).
 *
 * One Fargate task (ARM64, public subnet, public IP for outbound only, a security group with no
 * inbound rule):
 *   config-writer (busybox)  writes infra/stacks/academorix/platform/config/gatus.yaml from the task definition
 *   gatus                    the checks + the status page on localhost:8080; history in SQLite on EFS
 *   cloudflared              publishes status.academorix.com through a Cloudflare Tunnel
 * No load balancer, no inbound port. Alerts by email (Resend SMTP) and optionally Slack.
 */

export const GATUS_CONFIG_PATH = new URL("../config/gatus.yaml", import.meta.url);

/** The Gatus config with Slack switched on or off (see the header of gatus.yaml). */
export function gatusConfig(slack: boolean, raw = readFileSync(GATUS_CONFIG_PATH, "utf8")): string {
  if (!slack) return raw.replace(/^#SLACK-PROVIDER\n/m, "");
  return raw
    .replace(
      /^#SLACK-PROVIDER$/m,
      [
        "  slack:",
        '    webhook-url: "$SLACK_WEBHOOK_URL"',
        "    default-alert:",
        "      enabled: true",
        "      failure-threshold: 3",
        "      success-threshold: 2",
        "      send-on-resolved: true",
      ].join("\n"),
    )
    .replace(/^(\s*)- type: email$/gm, "$1- type: email\n$1- type: slack");
}

export interface StatusStackProps extends StackProps {
  config: PlatformConfig;
}

export class StatusStack extends Stack {
  constructor(scope: Construct, id: string, props: StatusStackProps) {
    super(scope, id, props);
    const c = props.config;
    tagAll(this, "status", "production");

    const key = stackKey(this, "Key", "academorix-status", false);
    const vpc = egressOnlyVpc(this, "Vpc", "10.50.0.0/16", key);

    const tunnelToken = ownerSecret(this, "TunnelToken", {
      name: secretNames.status.tunnelToken,
      what: "the Cloudflare Tunnel token of tunnel academorix-status",
      key,
      retain: false,
    });
    const smtpPassword = ownerSecret(this, "SmtpPassword", {
      name: secretNames.status.smtpPassword,
      what: "a Resend API key with Sending access to academorix.com, for status alerts",
      key,
      retain: false,
    });
    const slackWebhook = ownerSecret(this, "SlackWebhook", {
      name: secretNames.status.slackWebhookUrl,
      what: "OPTIONAL: a Slack incoming-webhook URL for status alerts (leave untouched to skip Slack)",
      key,
      retain: false,
    });

    const taskSg = new ec2.SecurityGroup(this, "TaskSg", {
      vpc,
      description: "Academorix status task: no inbound; outbound for checks and the tunnel",
      allowAllOutbound: true,
    });

    // Check history (SQLite). Encrypted, backed up by AWS Backup's default plan, NFS from the task only.
    const fsSg = new ec2.SecurityGroup(this, "FsSg", {
      vpc,
      description: "Academorix status EFS: NFS from the status task only",
      allowAllOutbound: false,
    });
    fsSg.addIngressRule(taskSg, ec2.Port.tcp(2049), "status task");
    const fileSystem = new efs.FileSystem(this, "Data", {
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      securityGroup: fsSg,
      encrypted: true,
      kmsKey: key,
      enableAutomaticBackups: true,
      lifecyclePolicy: efs.LifecyclePolicy.AFTER_30_DAYS,
      performanceMode: efs.PerformanceMode.GENERAL_PURPOSE,
      throughputMode: efs.ThroughputMode.BURSTING,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const accessPoint = fileSystem.addAccessPoint("Gatus", {
      path: "/gatus",
      posixUser: { uid: "1000", gid: "1000" },
      createAcl: { ownerUid: "1000", ownerGid: "1000", permissions: "750" },
    });

    const log = logGroup(this, "Logs", "/academorix/status", 30, key, false);
    const cluster = new ecs.Cluster(this, "Cluster", {
      clusterName: "academorix-status",
      vpc,
      containerInsightsV2: ecs.ContainerInsights.DISABLED,
    });
    const task = new ecs.FargateTaskDefinition(this, "Task", {
      family: "academorix-status",
      cpu: 256,
      memoryLimitMiB: 512,
      runtimePlatform: {
        cpuArchitecture: ecs.CpuArchitecture.ARM64,
        operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
      },
      volumes: [
        { name: "config" },
        {
          name: "data",
          efsVolumeConfiguration: {
            fileSystemId: fileSystem.fileSystemId,
            transitEncryption: "ENABLED",
            authorizationConfig: { accessPointId: accessPoint.accessPointId, iam: "ENABLED" },
          },
        },
      ],
    });
    key.grantDecrypt(task.obtainExecutionRole());
    fileSystem.grant(
      task.taskRole,
      "elasticfilesystem:ClientMount",
      "elasticfilesystem:ClientWrite",
    );

    const writer = task.addContainer("config-writer", {
      image: ecs.ContainerImage.fromRegistry(IMAGES.busybox),
      essential: false,
      entryPoint: ["sh", "-c"],
      // Root only to write into the task's scratch volume; the file is world-readable, nothing secret.
      command: [
        'printf "%s" "$GATUS_CONFIG" > /config/config.yaml && chmod 0644 /config/config.yaml',
      ],
      environment: { GATUS_CONFIG: gatusConfig(c.status.slack) },
      logging: ecs.LogDrivers.awsLogs({ logGroup: log, streamPrefix: "config" }),
    });
    writer.addMountPoints({ containerPath: "/config", sourceVolume: "config", readOnly: false });

    const gatus = task.addContainer("gatus", {
      image: ecs.ContainerImage.fromRegistry(IMAGES.gatus),
      user: "1000",
      environment: { GATUS_CONFIG_PATH: "/config/config.yaml", ALERT_EMAIL: c.alertEmail },
      secrets: {
        SMTP_PASSWORD: ecs.Secret.fromSecretsManager(smtpPassword),
        ...(c.status.slack
          ? { SLACK_WEBHOOK_URL: ecs.Secret.fromSecretsManager(slackWebhook) }
          : {}),
      },
      readonlyRootFilesystem: true,
      logging: ecs.LogDrivers.awsLogs({ logGroup: log, streamPrefix: "gatus" }),
    });
    gatus.addMountPoints(
      { containerPath: "/config", sourceVolume: "config", readOnly: true },
      { containerPath: "/data", sourceVolume: "data", readOnly: false },
    );
    gatus.addContainerDependencies({
      container: writer,
      condition: ecs.ContainerDependencyCondition.SUCCESS,
    });

    addCloudflared(task, ecs.Secret.fromSecretsManager(tunnelToken), log).addContainerDependencies({
      container: gatus,
      condition: ecs.ContainerDependencyCondition.START,
    });

    void new ecs.FargateService(this, "Service", {
      serviceName: "gatus",
      cluster,
      taskDefinition: task,
      desiredCount: c.status.run ? 1 : 0,
      assignPublicIp: true, // outbound only: the security group has no inbound rule
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      securityGroups: [taskSg],
      circuitBreaker: { enable: true, rollback: true },
      // SQLite has one writer: stop the old task before the new one starts.
      minHealthyPercent: 0,
      maxHealthyPercent: 100,
      platformVersion: ecs.FargatePlatformVersion.LATEST,
      propagateTags: ecs.PropagatedTagSource.SERVICE,
    });

    void new CfnOutput(this, "StatusUrl", { value: `https://${hostnames.status}` });
    void new CfnOutput(this, "TunnelOrigin", { value: "http://localhost:8080" });
  }
}
