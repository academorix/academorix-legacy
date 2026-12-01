import { RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as ecr from "aws-cdk-lib/aws-ecr";
import * as iam from "aws-cdk-lib/aws-iam";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import type { Construct } from "constructs";

import { secretNames, type PlatformConfig } from "./config.ts";
import { tagAll } from "./constructs/common.ts";
import { PULL_THROUGH_PREFIX } from "./constructs/images.ts";

/*
 * ECR pull-through cache for Docker Hub in me-central-1 (ADR 0044 §3). The ops apps and the CI cache
 * pull `<account>.dkr.ecr.me-central-1.amazonaws.com/docker-hub/<repo>:<tag>@sha256:<digest>`: the
 * same pinned digests as on Docker Hub, but a deploy or a task restart no longer depends on Docker
 * Hub's rate limits or availability. Images are cached on first pull into repositories created from
 * the template below (AES256, scan on push is the registry default, old images expire).
 *
 * Docker Hub requires authentication for pull-through caching: the owner fills
 * `ecr-pullthroughcache/docker-hub` with `{"username":"…","accessToken":"…"}` (a read-only Docker Hub
 * access token, runbook §4). ECR reads that secret itself, so it uses the AWS-managed key (a pull-
 * through credential can't sit behind a customer key without extra grants).
 *
 * Three steps, each waiting for the owner (scripts/ci-context.sh):
 *   1. always: the credential secret (random placeholder);
 *   2. `registry.rule` (the secret has the owner's value): the pull-through rule, the repository
 *      creation template and the role ECR assumes to apply it — never created against a placeholder;
 *   3. `registry.ready` (the owner pulled one image through the cache and set
 *      /academorix/infra/registry-verified): the apps switch from Docker Hub to the cache.
 */

export interface RegistryStackProps extends StackProps {
  config: PlatformConfig;
}

export class RegistryStack extends Stack {
  constructor(scope: Construct, id: string, props: RegistryStackProps) {
    super(scope, id, props);
    tagAll(this, "ops-apps", "account");

    const credential = new secretsmanager.Secret(this, "DockerHubCredential", {
      secretName: secretNames.dockerHub,
      description:
        'OWNER FILLS (apps/academorix/docs/src/internal/runbooks/infra-platform.md §4): {"username":"…","accessToken":"…"}, a read-only Docker Hub token for the ECR pull-through cache. Created with a random placeholder.',
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ username: "placeholder" }),
        generateStringKey: "accessToken",
        excludePunctuation: true,
        passwordLength: 32,
      },
      removalPolicy: RemovalPolicy.DESTROY,
    });

    if (!props.config.registry.rule) return;

    void new ecr.CfnPullThroughCacheRule(this, "DockerHub", {
      ecrRepositoryPrefix: PULL_THROUGH_PREFIX,
      upstreamRegistry: "docker-hub",
      upstreamRegistryUrl: "registry-1.docker.io",
      credentialArn: credential.secretArn,
    });

    // ECR applies a template's tags (and lifecycle policy) to the repositories it creates only through a
    // role it can assume; without one, repository creation fails once a template sets resource tags.
    const repoPrefixArn = `arn:aws:ecr:${this.region}:${this.account}:repository/${PULL_THROUGH_PREFIX}/*`;
    const templateRole = new iam.Role(this, "RepositoryCreationRole", {
      description:
        "ECR: create, tag and set the lifecycle of pull-through repositories (docker-hub/*)",
      // AWS's documented trust for a repository creation template role: the ECR service principal,
      // no condition (ECR may not send aws:SourceAccount here, and a trust it can't satisfy would
      // fail the first pull). The role can only create, tag and set the lifecycle of docker-hub/*.
      assumedBy: new iam.ServicePrincipal("ecr.amazonaws.com"),
    });
    templateRole.addToPolicy(
      new iam.PolicyStatement({
        sid: "CreatePullThroughRepositories",
        actions: ["ecr:CreateRepository", "ecr:TagResource", "ecr:PutLifecyclePolicy"],
        resources: [repoPrefixArn],
      }),
    );

    const template = new ecr.CfnRepositoryCreationTemplate(this, "DockerHubRepos", {
      customRoleArn: templateRole.roleArn,
      prefix: PULL_THROUGH_PREFIX,
      appliedFor: ["PULL_THROUGH_CACHE"],
      description: "Repositories ECR creates when it first caches a Docker Hub image",
      imageTagMutability: "MUTABLE", // upstream tags move; tasks pin by digest
      encryptionConfiguration: { encryptionType: "AES256" },
      lifecyclePolicy: JSON.stringify({
        rules: [
          {
            rulePriority: 1,
            description: "Keep the 10 newest images per repository",
            selection: { tagStatus: "any", countType: "imageCountMoreThan", countNumber: 10 },
            action: { type: "expire" },
          },
        ],
      }),
      resourceTags: [
        { key: "app", value: "academorix" },
        { key: "component", value: "ops-apps" },
      ],
    });
    template.node.addDependency(templateRole); // the role's policy exists before ECR validates it
  }
}
