// Academorix file contract:
// Purpose: the one-click production release's AWS side (ACA-3137; owner yes FIG-88, 3 Dec): the IAM role the GitHub job `selfhost-release.yml` assumes through the account's GitHub OIDC provider (exact immutable subject `repo:academorix@298895523/academorix-legacy@1394036842:environment:production:job_workflow_ref:academorix/academorix-legacy/.github/workflows/selfhost-release.yml@refs/heads/main`: this one workflow file, run from main, in Environment production; audience sts.amazonaws.com), and the SSM Command document the host runs for each release step (`migrate`: the one-shot migration container; `restart`: systemctl restart academorix, then wait until the app answers /health on the released tag).
// Boundary: least privilege, resource-scoped: ECR push to the one repository, a pre-release snapshot of the one RDS instance, Run Command of this one document on the one host, the one image-tag parameter. No secret, no iam:*, no sts:AssumeRole; the role carries academorix-selfhost-boundary (app.ts). The OIDC provider is imported by ARN, never created here (infra/platform owns it).
// Runtime: node (CDK synth)
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §4b
import { CfnOutput, Duration } from "aws-cdk-lib";
import type * as ec2 from "aws-cdk-lib/aws-ec2";
import type * as ecr from "aws-cdk-lib/aws-ecr";
import * as iam from "aws-cdk-lib/aws-iam";
import * as ssm from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";

import {
  DB_INSTANCE_ID,
  generatedSecretNames,
  GITHUB_OIDC_HOST,
  RELEASE,
  ssmPaths,
  type SelfhostRegion,
} from "./config.ts";

/** The two steps the release document runs on the host, in this order around the image-tag write. */
export type ReleaseStep = "migrate" | "restart";
/** Every release step, checked against {@link ReleaseStep}. */
export const RELEASE_STEPS = ["migrate", "restart"] as const satisfies readonly ReleaseStep[];

/** How long the host waits for the restarted app to answer /health: attempts × seconds. */
export const HEALTH_WAIT = { attempts: 60, seconds: 5 } as const;

/**
 * The script the release document writes to a private temporary folder on the host and runs with
 * bash, as `release.sh <step> <40-hex sha>`. It mirrors RUNBOOK-PROD.md §4 steps 4 and 6:
 * - `migrate`: the release's migration image as a one-shot container; the RDS master user and both
 *   passwords go from Secrets Manager into shell variables and reach the container only as `-e NAME`
 *   (no value on a command line, nothing printed);
 * - `restart`: refuses unless the image-tag parameter already names this sha (the release job set
 *   it), restarts the `academorix` unit (academorix-up pulls that tag), then waits until
 *   `academorix-app` runs exactly `<repo>:<sha>` and answers /health on the private network.
 * No `{{` appears in it: SSM would read that as a document parameter.
 * @param repositoryUri - the ECR repository (`<account>.dkr.ecr.<region>.amazonaws.com/academorix/backend-selfhost`).
 * @param region - the stack's region: every AWS CLI call names it.
 */
export function releaseScript(repositoryUri: string, region: SelfhostRegion): string[] {
  const { attempts, seconds } = HEALTH_WAIT;
  return [
    "#!/bin/bash",
    "# release.sh <migrate|restart> <sha>: one step of a production-selfhost release (ACA-3137). No value is echoed.",
    "set -euo pipefail",
    'STEP="${1:-}"',
    'TAG="${2:-}"',
    `case "$STEP" in ${RELEASE_STEPS.join(" | ")}) ;; *) echo "release: unknown step" >&2; exit 2 ;; esac`,
    '[[ "$TAG" =~ ^[0-9a-f]{40}$ ]] || { echo "release: the tag is not a full commit sha" >&2; exit 2; }',
    `REGION=${region}`,
    `ROOT=${ssmPaths.root}`,
    `REPO=${repositoryUri}`,
    'aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "${REPO%%/*}" >/dev/null',
    'if [ "$STEP" = migrate ]; then',
    '  DBH=$(aws ssm get-parameter --region "$REGION" --name "$ROOT/endpoints/db-host" --query Parameter.Value --output text)',
    `  MS=$(aws secretsmanager get-secret-value --region "$REGION" --secret-id ${generatedSecretNames.rdsMaster} --query SecretString --output text)`,
    "  DB_ADMIN_USER=$(printf '%s' \"$MS\" | jq -r .username)",
    "  DB_ADMIN_PASSWORD=$(printf '%s' \"$MS\" | jq -r .password)",
    "  unset MS",
    `  DB_APP_PASSWORD=$(aws secretsmanager get-secret-value --region "$REGION" --secret-id ${generatedSecretNames.dbApp} --query SecretString --output text)`,
    "  export DB_ADMIN_USER DB_ADMIN_PASSWORD DB_APP_PASSWORD",
    '  docker pull -q "$REPO:migrate-$TAG" >/dev/null',
    '  docker run --rm -e PGHOST="${DBH%:*}" -e PGPORT="${DBH##*:}" -e PGSSLMODE=require -e DB_ADMIN_USER -e DB_ADMIN_PASSWORD -e DB_APP_PASSWORD "$REPO:migrate-$TAG"',
    "  unset DB_ADMIN_USER DB_ADMIN_PASSWORD DB_APP_PASSWORD",
    '  echo "release: migrate done for ${TAG:0:12}"',
    "  exit 0",
    "fi",
    "# restart: only the tag the release job wrote to image-tag, never another one.",
    `CUR=$(aws ssm get-parameter --region "$REGION" --name ${ssmPaths.imageTag} --query Parameter.Value --output text)`,
    'if [ "$CUR" != "$TAG" ]; then echo "release: image-tag is ${CUR:0:12}, not ${TAG:0:12}: refused" >&2; exit 3; fi',
    "systemctl restart academorix",
    `for _ in $(seq 1 ${attempts}); do`,
    "  if [ -n \"$(docker ps -q --filter 'name=^academorix-app$' --filter status=running)\" ] &&",
    '    [ "$(docker inspect academorix-app | jq -r \'.[0].Config.Image\')" = "$REPO:$TAG" ] &&',
    "    docker exec academorix-app node -e \"fetch('http://127.0.0.1:8080/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))\" >/dev/null 2>&1; then",
    '    echo "release: academorix-app healthy on ${TAG:0:12}"',
    "    exit 0",
    "  fi",
    `  sleep ${seconds}`,
    "done",
    `echo "release: academorix-app not healthy on \${TAG:0:12} after ${attempts * seconds} s" >&2`,
    "exit 1",
  ];
}

/**
 * The SSM Command document (schema 2.2). Its two parameters are closed: `Step` is one of
 * {@link RELEASE_STEPS}, `Tag` a full 40-hex sha, so nothing a caller passes can reach the shell as
 * code. The script is written to a fresh `mktemp -d` folder (mode 0700) and removed after the run.
 * @param repositoryUri - the ECR repository.
 * @param region - the stack's region.
 */
export function releaseDocument(repositoryUri: string, region: SelfhostRegion) {
  return {
    schemaVersion: "2.2",
    description:
      "Academorix production-selfhost release step (ACA-3137, RUNBOOK-PROD.md §4b): migrate (one-shot migration container) or restart (systemctl restart academorix, wait until /health answers on the tag).",
    parameters: {
      Step: {
        type: "String",
        description: "migrate or restart",
        allowedValues: [...RELEASE_STEPS],
      },
      Tag: {
        type: "String",
        description: "The full 40-character commit sha of the release",
        allowedPattern: "^[0-9a-f]{40}$",
      },
    },
    mainSteps: [
      {
        action: "aws:runShellScript",
        name: "release",
        inputs: {
          timeoutSeconds: "3600",
          runCommand: [
            "set -eu",
            "umask 077",
            "D=$(mktemp -d /run/academorix-release.XXXXXX)",
            "cat > \"$D/release.sh\" <<'ACADEMORIX_RELEASE'",
            ...releaseScript(repositoryUri, region),
            "ACADEMORIX_RELEASE",
            "rc=0",
            "bash \"$D/release.sh\" '{{ Step }}' '{{ Tag }}' || rc=$?",
            'rm -rf -- "${D:?}"',
            'exit "$rc"',
          ],
        },
      },
    ],
  };
}

/** Props of {@link SelfhostReleaseCi}. */
export interface SelfhostReleaseCiProps {
  region: SelfhostRegion;
  account: string;
  /** The account's GitHub OIDC provider (config `githubOidcProviderArn`). */
  githubOidcProviderArn: string;
  repository: ecr.IRepository;
  instance: ec2.Instance;
}

/** The release role and the release document (a construct of the App stack: it names the one host). */
export class SelfhostReleaseCi extends Construct {
  readonly role: iam.Role;
  readonly document: ssm.CfnDocument;

  constructor(scope: Construct, id: string, props: SelfhostReleaseCiProps) {
    super(scope, id);
    const { region, account } = props;
    const arn = (service: string, resource: string) =>
      `arn:aws:${service}:${region}:${account}:${resource}`;

    // A fixed name, updated in place (NewVersion), so the role's grant names one document ARN.
    this.document = new ssm.CfnDocument(this, "Document", {
      name: RELEASE.document,
      documentType: "Command",
      documentFormat: "JSON",
      updateMethod: "NewVersion",
      content: releaseDocument(props.repository.repositoryUri, region),
    });

    // Trust: the GitHub OIDC provider only, audience and subject matched EXACTLY (StringEquals). The
    // subject is the repository's immutable one and names selfhost-release.yml on refs/heads/main.
    this.role = new iam.Role(this, "Role", {
      roleName: RELEASE.roleName,
      maxSessionDuration: Duration.hours(RELEASE.maxSessionHours),
      description:
        "GitHub Actions selfhost-release.yml (Environment production): one-click production-selfhost release",
      assumedBy: new iam.WebIdentityPrincipal(props.githubOidcProviderArn, {
        StringEquals: {
          [`${GITHUB_OIDC_HOST}:aud`]: RELEASE.audience,
          [`${GITHUB_OIDC_HOST}:sub`]: RELEASE.subject,
        },
      }),
    });
    const allow = (sid: string, actions: string[], resources: string[]) =>
      this.role.addToPolicy(new iam.PolicyStatement({ sid, actions, resources }));

    // ecr:GetAuthorizationToken has no resource-level permission: AWS requires `*`.
    allow("ReleaseEcrToken", ["ecr:GetAuthorizationToken"], ["*"]);
    // Push the release's three tags to the one repository (immutable tags; DescribeImages to skip a
    // tag an earlier attempt of the same sha already pushed). No pull of layers, no delete.
    allow(
      "ReleasePushImages",
      [
        "ecr:BatchCheckLayerAvailability",
        "ecr:InitiateLayerUpload",
        "ecr:UploadLayerPart",
        "ecr:CompleteLayerUpload",
        "ecr:PutImage",
        "ecr:BatchGetImage",
        "ecr:DescribeImages",
      ],
      [props.repository.repositoryArn],
    );
    // The one RDS instance: its status before the snapshot, and the snapshot of it. RDS authorises
    // CreateDBSnapshot on the instance AND on the new snapshot (next statement).
    allow(
      "ReleaseDbInstance",
      ["rds:DescribeDBInstances", "rds:CreateDBSnapshot", "rds:DescribeDBSnapshots"],
      [arn("rds", `db:${DB_INSTANCE_ID}`)],
    );
    // Pre-release snapshots only (`pre-<sha12>-<run id>-<attempt>`); the instance copies its tags
    // to snapshots (copyTagsToSnapshot), which RDS authorises as rds:AddTagsToResource of the caller.
    allow(
      "ReleaseSnapshot",
      ["rds:CreateDBSnapshot", "rds:DescribeDBSnapshots", "rds:AddTagsToResource"],
      [arn("rds", `snapshot:${RELEASE.snapshotPrefix}*`)],
    );
    // Run Command: this document on this host, nothing else.
    allow(
      "ReleaseRunCommand",
      ["ssm:SendCommand"],
      [
        arn("ec2", `instance/${props.instance.instanceId}`),
        arn("ssm", `document/${RELEASE.document}`),
      ],
    );
    // ssm:GetCommandInvocation has no resource-level permission: AWS requires `*`. It reads the
    // status and output of a command (the document echoes no value).
    allow("ReleaseCommandResults", ["ssm:GetCommandInvocation"], ["*"]);
    // The one parameter a release writes: the tag the host runs (a plain String, no key).
    allow(
      "ReleaseImageTag",
      ["ssm:GetParameter", "ssm:PutParameter"],
      [arn("ssm", `parameter${ssmPaths.imageTag}`)],
    );
    // Belt and braces: whatever else is ever attached, this role reads no data and no secret, and
    // changes no identity.
    this.role.addToPolicy(
      new iam.PolicyStatement({
        sid: "ReleaseNeverData",
        effect: iam.Effect.DENY,
        actions: [
          "secretsmanager:GetSecretValue",
          "ssm:GetParameters",
          "ssm:GetParametersByPath",
          "ssm:StartSession",
          "s3:GetObject",
          "rds:DeleteDBInstance",
          "rds:DeleteDBSnapshot",
          "rds:RestoreDBInstanceFromDBSnapshot",
          "rds:ModifyDBSnapshotAttribute",
          "ecr:BatchDeleteImage",
          "iam:*",
          "sts:AssumeRole",
        ],
        resources: ["*"],
      }),
    );

    void new CfnOutput(this, "ReleaseRoleArn", {
      value: this.role.roleArn,
      description:
        "GitHub Environment production variable SELFHOST_RELEASE_ROLE_ARN (RUNBOOK-PROD.md §4b)",
    });
    void new CfnOutput(this, "HostInstanceId", {
      value: props.instance.instanceId,
      description:
        "GitHub Environment production variable SELFHOST_INSTANCE_ID (RUNBOOK-PROD.md §4b)",
    });
  }
}
