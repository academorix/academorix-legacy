import { Duration, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as iam from "aws-cdk-lib/aws-iam";
import * as kms from "aws-cdk-lib/aws-kms";
import * as logs from "aws-cdk-lib/aws-logs";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import type { Construct, IConstruct } from "constructs";

import { ALERTS_TOPIC_NAME, TAGS, type Component } from "../config.ts";
import { image } from "./images.ts";

/** The tags every resource carries (cost allocation + ownership). */
export function tagAll(scope: IConstruct, component: Component | "ci", env: string) {
  Tags.of(scope).add("app", TAGS.app);
  Tags.of(scope).add("component", component);
  Tags.of(scope).add("env", env);
  Tags.of(scope).add("managed-by", TAGS.managedBy);
}

/** The UAE alerts topic's ARN (owned by the security stack; referenced by name, no export). */
export const alertsTopicArn = (stack: Stack) =>
  `arn:aws:sns:${stack.region}:${stack.account}:${ALERTS_TOPIC_NAME}`;

/** A customer managed key with rotation, usable by CloudWatch Logs in this region. */
export function stackKey(scope: Construct, id: string, alias: string, retain: boolean) {
  const stack = Stack.of(scope);
  const key = new kms.Key(scope, id, {
    alias,
    enableKeyRotation: true,
    description: `Academorix ${alias}`,
    removalPolicy: retain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    pendingWindow: Duration.days(30),
  });
  key.addToResourcePolicy(
    new iam.PolicyStatement({
      sid: "CloudWatchLogs",
      principals: [new iam.ServicePrincipal(`logs.${stack.region}.amazonaws.com`)],
      actions: [
        "kms:Encrypt*",
        "kms:Decrypt*",
        "kms:ReEncrypt*",
        "kms:GenerateDataKey*",
        "kms:Describe*",
      ],
      resources: ["*"],
      conditions: {
        ArnLike: {
          "kms:EncryptionContext:aws:logs:arn": `arn:aws:logs:${stack.region}:${stack.account}:log-group:*`,
        },
      },
    }),
  );
  return key;
}

export function logGroup(
  scope: Construct,
  id: string,
  name: string,
  days: number,
  key: kms.IKey,
  retain: boolean,
) {
  return new logs.LogGroup(scope, id, {
    logGroupName: name,
    retention: days as logs.RetentionDays,
    encryptionKey: key,
    removalPolicy: retain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
  });
}

/**
 * A Secrets Manager entry with a random value: either the app secret itself (generated once, never
 * output, never in the template) or a placeholder the owner overwrites (runbook §4).
 */
export function generatedSecret(
  scope: Construct,
  id: string,
  props: {
    name: string;
    description: string;
    key: kms.IKey;
    length?: number;
    retain: boolean;
  },
) {
  return new secretsmanager.Secret(scope, id, {
    secretName: props.name,
    description: props.description,
    encryptionKey: props.key,
    generateSecretString: {
      passwordLength: props.length ?? 48,
      // Alphanumeric only: safe inside connection URLs and shell without escaping.
      excludePunctuation: true,
      includeSpace: false,
    },
    removalPolicy: props.retain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
  });
}

/** A placeholder the owner fills by hand (never read by CI; a second version means "filled"). */
export function ownerSecret(
  scope: Construct,
  id: string,
  props: { name: string; what: string; key: kms.IKey; retain: boolean },
) {
  return generatedSecret(scope, id, {
    name: props.name,
    description: `OWNER FILLS (apps/academorix/docs/src/internal/runbooks/infra-platform.md §4): ${props.what}. Created with a random placeholder.`,
    key: props.key,
    retain: props.retain,
  });
}

/** Two fixed AZs (no AZ lookup at synth, so synth never needs AWS credentials). */
export const twoAzs = (scope: Construct) => {
  const region = Stack.of(scope).region;
  return [`${region}a`, `${region}b`];
};

/**
 * Public subnets only, no NAT (status page, CI cache): tasks get a public IP for outbound calls,
 * and their security groups take nothing in. An S3 gateway endpoint keeps S3 traffic private.
 */
export function egressOnlyVpc(scope: Construct, id: string, cidr: string, flowLogKey: kms.IKey) {
  const vpc = new ec2.Vpc(scope, id, {
    ipAddresses: ec2.IpAddresses.cidr(cidr),
    availabilityZones: twoAzs(scope),
    natGateways: 0,
    subnetConfiguration: [{ name: "public", subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 }],
    gatewayEndpoints: { S3: { service: ec2.GatewayVpcEndpointAwsService.S3 } },
    restrictDefaultSecurityGroup: true,
  });
  flowLogs(scope, vpc, flowLogKey, 30);
  return vpc;
}

export function flowLogs(scope: Construct, vpc: ec2.Vpc, key: kms.IKey, days: number) {
  const group = new logs.LogGroup(scope, "FlowLogs", {
    retention: days as logs.RetentionDays,
    encryptionKey: key,
    removalPolicy: RemovalPolicy.DESTROY,
  });
  vpc.addFlowLog("FlowLog", {
    destination: ec2.FlowLogDestination.toCloudWatchLogs(group),
    trafficType: ec2.FlowLogTrafficType.ALL,
  });
}

/**
 * cloudflared, the outbound-only Cloudflare Tunnel connector (remotely managed: the public
 * hostnames and their origins are set on the tunnel in Cloudflare, runbook §5). Its token comes
 * from Secrets Manager. It opens no port; the metrics server listens on localhost only.
 */
export function addCloudflared(
  task: ecs.FargateTaskDefinition,
  token: ecs.Secret,
  log: logs.ILogGroup,
  opts: { essential?: boolean; useRegistry?: boolean } = {},
) {
  return task.addContainer("cloudflared", {
    image: image(task, "cloudflared", opts.useRegistry ?? false),
    essential: opts.essential ?? true,
    command: ["tunnel", "--no-autoupdate", "--metrics", "127.0.0.1:20241", "run"],
    secrets: { TUNNEL_TOKEN: token },
    logging: ecs.LogDrivers.awsLogs({ logGroup: log, streamPrefix: "cloudflared" }),
    readonlyRootFilesystem: true,
    user: "65532",
  });
}
