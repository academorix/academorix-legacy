// Academorix file contract:
// Purpose: the assistant's inbound mail kept in the configured self-host region (ACA-3137, CTO ruling 2 Dec; region model 3 Dec): SES Mail Manager in the stack's region (an OPEN ingress point, a default-deny traffic policy that admits the assistant's one address, a rule set whose ONLY action writes the raw message to a private SSE-KMS bucket) and that bucket with a one-day lifecycle.
// Boundary: synth only. No Lambda or custom resource (no autoDeleteObjects, no log retention: the KS account blocks Lambda), no SNS, archive or relay; the bucket is RETAIN except in the move-back EU teardown (src/teardown.ts removalUnlessTeardown; RUNBOOK-PROD.md §1b step 3 empties it by name before the destroy); nothing leaves the stack's region. The writer role is SES's alone (aws:SourceAccount + Mail Manager rule-set ARN), carries academorix-selfhost-boundary like every role here, and may only put objects under the prefix with the data key via S3.
// Runtime: node (CDK synth)
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §11
import { CfnOutput, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type * as kms from "aws-cdk-lib/aws-kms";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as ses from "aws-cdk-lib/aws-ses";
import { Construct } from "constructs";

import { MAIL_INGRESS, mailBucketName, type SelfhostConfig } from "./config.ts";
import { removalUnlessTeardown } from "./teardown.ts";

/** Props of {@link AssistantMailIngress}. */
export interface AssistantMailIngressProps {
  /** The one recipient admitted (lower case). */
  address: string;
  /** The stage's data key (SSE-KMS of the raw mail). */
  dataKey: kms.IKey;
  /** The access-log bucket of the data stack. */
  accessLogs: s3.IBucket;
  /**
   * The synth's config: its region (`-c region`) is the one every ARN and `kms:ViaService` here
   * names; its `euTeardown` (the move back, src/teardown.ts) makes the bucket DESTROY.
   */
  config: SelfhostConfig;
}

/**
 * SES Mail Manager → private S3, in the stack's region only (the configured self-host region).
 *
 * - Traffic policy: DEFAULT DENY; one ALLOW statement, recipient EQUALS the address; messages over
 *   `MAIL_INGRESS.maxMessageBytes` refused.
 * - Rule set: one rule. Conditions: recipient EQUALS the address AND Mail Manager's SPF verdict PASS
 *   AND its DKIM verdict PASS. Its ONLY action: WriteToS3 under `MAIL_INGRESS.prefix`, SSE-KMS with
 *   the data key, failure policy DROP. Mail matching no rule is not stored.
 * - Ingress point: OPEN (public MX for the internet's senders), TLS REQUIRED. No archive.
 * - Bucket: block all public access, owner-enforced, TLS only, SSE-KMS with the data key and a
 *   bucket key, NOT versioned (a delete removes the message), lifecycle: expire after
 *   `MAIL_INGRESS.retentionDays` day(s) and abort uploads after one day; only the writer role may put.
 *   RETAIN, except in the move-back EU teardown (DESTROY; the runbook empties it by name first).
 *
 * Mail Manager vouches for SPF and DKIM only. It has no DMARC pass result (its DMARC condition
 * reads the sender domain's policy) and no spam or virus verdict without a paid add-on. The app
 * computes DMARC itself (ACA-3137, CTO ruling 3 Dec: the assistant's channels/dmarc.ts, alignment
 * of the Return-Path / DKIM d= domains with From per the `_dmarc` record, failing closed) and never
 * processes attachments (the scan rule), so no add-on is bought (RUNBOOK-PROD.md §11).
 */
export class AssistantMailIngress extends Construct {
  readonly bucket: s3.Bucket;
  readonly writer: iam.Role;
  readonly trafficPolicy: ses.CfnMailManagerTrafficPolicy;
  readonly ruleSet: ses.CfnMailManagerRuleSet;
  readonly ingressPoint: ses.CfnMailManagerIngressPoint;
  /** The bucket name, prefix and MX target, as stack outputs (names, never values). */
  readonly outputs: CfnOutput[];

  constructor(scope: Construct, id: string, props: AssistantMailIngressProps) {
    super(scope, id);
    const stack = Stack.of(this);
    const prefix = MAIL_INGRESS.prefix;
    const region = props.config.region;

    this.bucket = new s3.Bucket(this, "Bucket", {
      bucketName: mailBucketName(stack.account),
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      minimumTLSVersion: 1.2,
      versioned: false,
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: props.dataKey,
      bucketKeyEnabled: true,
      serverAccessLogsBucket: props.accessLogs,
      serverAccessLogsPrefix: "assistant-mail/",
      lifecycleRules: [
        {
          id: "expire-raw-mail",
          expiration: Duration.days(MAIL_INGRESS.retentionDays),
          abortIncompleteMultipartUploadAfter: Duration.days(1),
        },
      ],
      // RETAIN, except in the move-back teardown of the EU stacks (src/teardown.ts). Never
      // autoDeleteObjects (a Lambda custom resource): the runbook empties the bucket by name.
      removalPolicy: removalUnlessTeardown(props.config, RemovalPolicy.RETAIN),
    });

    this.writer = new iam.Role(this, "Writer", {
      description: "SES Mail Manager writes the assistant's inbound mail to its bucket",
      assumedBy: new iam.ServicePrincipal("ses.amazonaws.com", {
        conditions: {
          StringEquals: { "aws:SourceAccount": stack.account },
          ArnLike: {
            "aws:SourceArn": `arn:aws:ses:${region}:${stack.account}:mailmanager-rule-set/*`,
          },
        },
      }),
    });
    this.writer.addToPolicy(
      new iam.PolicyStatement({
        sid: "MailManagerWritesInbound",
        actions: ["s3:PutObject"],
        resources: [this.bucket.arnForObjects(`${prefix}/*`)],
      }),
    );
    this.writer.addToPolicy(
      new iam.PolicyStatement({
        sid: "MailManagerEncryptsInbound",
        actions: ["kms:Encrypt", "kms:GenerateDataKey"],
        resources: [props.dataKey.keyArn],
        conditions: {
          StringEquals: {
            "kms:ViaService": `s3.${region}.amazonaws.com`,
            "kms:EncryptionContext:aws:s3:arn": this.bucket.bucketArn,
          },
        },
      }),
    );
    // Only Mail Manager's role writes here: an object under the prefix is one Mail Manager stored
    // after its SPF and DKIM PASS (the app trusts those two verdicts from where the object is).
    this.bucket.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: "OnlyMailManagerWrites",
        effect: iam.Effect.DENY,
        principals: [new iam.AnyPrincipal()],
        actions: ["s3:PutObject"],
        resources: [this.bucket.arnForObjects("*")],
        conditions: { ArnNotEquals: { "aws:PrincipalArn": this.writer.roleArn } },
      }),
    );

    const recipient = {
      evaluate: { attribute: "RECIPIENT" },
      operator: "EQUALS",
      values: [props.address],
    };
    this.trafficPolicy = new ses.CfnMailManagerTrafficPolicy(this, "TrafficPolicy", {
      trafficPolicyName: MAIL_INGRESS.trafficPolicyName,
      defaultAction: "DENY",
      maxMessageSizeBytes: MAIL_INGRESS.maxMessageBytes,
      policyStatements: [{ action: "ALLOW", conditions: [{ stringExpression: recipient }] }],
    });

    this.ruleSet = new ses.CfnMailManagerRuleSet(this, "RuleSet", {
      ruleSetName: MAIL_INGRESS.ruleSetName,
      rules: [
        {
          name: "assistant-inbound-to-bucket",
          conditions: [
            { stringExpression: recipient },
            {
              verdictExpression: {
                evaluate: { attribute: "SPF" },
                operator: "EQUALS",
                values: ["PASS"],
              },
            },
            {
              verdictExpression: {
                evaluate: { attribute: "DKIM" },
                operator: "EQUALS",
                values: ["PASS"],
              },
            },
          ],
          actions: [
            {
              writeToS3: {
                roleArn: this.writer.roleArn,
                s3Bucket: this.bucket.bucketName,
                s3Prefix: prefix,
                s3SseKmsKeyId: props.dataKey.keyArn,
                actionFailurePolicy: "DROP",
              },
            },
          ],
        },
      ],
    });
    // The role and its policy exist before Mail Manager is told to use them.
    this.ruleSet.node.addDependency(this.writer);

    this.ingressPoint = new ses.CfnMailManagerIngressPoint(this, "IngressPoint", {
      ingressPointName: MAIL_INGRESS.ingressPointName,
      type: "OPEN",
      ruleSetId: this.ruleSet.attrRuleSetId,
      trafficPolicyId: this.trafficPolicy.attrTrafficPolicyId,
      tlsPolicy: "REQUIRED",
    });

    // Names only (not secrets): what the owner puts into env-config and DNS (RUNBOOK-PROD.md §11).
    this.outputs = [
      new CfnOutput(stack, "AssistantMailBucket", { value: this.bucket.bucketName }),
      new CfnOutput(stack, "AssistantMailPrefix", { value: prefix }),
      new CfnOutput(stack, "AssistantMailIngressARecord", {
        value: this.ingressPoint.attrARecord,
        description: "MX target of the assistant's inbound domain (RUNBOOK-PROD.md §11)",
      }),
    ];
  }
}
