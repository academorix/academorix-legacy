import { Annotations, Stack } from "aws-cdk-lib";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

/*
 * Official images, pinned by version AND digest (the multi-arch index digest from Docker Hub, read
 * 2026-11-13). An upgrade changes both here in a PR; the template tests refuse an unpinned image.
 * All are multi-arch; the tasks run on ARM64 (Graviton, ~20% cheaper Fargate).
 */
export const IMAGES = {
  chatwoot:
    "chatwoot/chatwoot:v4.19.1@sha256:a0d571a3a2f78f4fa4b1d7c21a53309c0184068d6021b3664ab37788faef04c1",
  twenty:
    "twentycrm/twenty:v2.57.1@sha256:c18a4fb9d3cb6cb12d0ed580203c0eff1bd6500d11127b4df55ec47d4a7e24ba",
  glitchtip:
    "glitchtip/glitchtip:6.2.6@sha256:a3d8eb1b36c1e1603d55ab32711ea3dd8115874742a781a57391a62a16e0dff6",
  gatus:
    "twinproduction/gatus:v5.38.0@sha256:085ed63da963728965d00a3c78aa6167e3bf135218485b893201758e079e8415",
  cloudflared:
    "cloudflare/cloudflared:2026.10.7@sha256:4955524aeaa379e154023d5a027c250f7b35041a2e7e950cf13f144bc9b9c5ba",
  turboCache:
    "ducktors/turborepo-remote-cache:2.14.5@sha256:58f0aeeb78d9e5de6ff0fe989fcfaa7ca3df467769780e378a87af8d24806b48",
  /** psql for the one-time database / role creation (init container). */
  postgres:
    "postgres:17.12-alpine3.23@sha256:a7a82c6bf77e2a6414ea07c8709f8c51911bfb92cb6c49156d63ac2a8b8effbc",
  /** Writes the Gatus config file from the task definition (init container). */
  busybox:
    "busybox:1.37.0-musl@sha256:f6a95d611e0a8780fabdb2aec43e31275b2720dfefa3e41b16835bfc42454478",
} as const;

export type ImageName = keyof typeof IMAGES;

/** The ECR pull-through cache prefix for Docker Hub (AcademorixRegistry). */
export const PULL_THROUGH_PREFIX = "docker-hub";

/** `name:tag@sha256:…` → its Docker Hub repository path (official images live under `library/`). */
export const dockerHubPath = (ref: string) => {
  const repo = ref.split(/[:@]/)[0]!;
  return repo.includes("/") ? ref : `library/${ref}`;
};

/**
 * The image for a container: through the account's ECR pull-through cache (me-central-1) once the
 * owner has verified it (`registry.ready`), else straight from Docker Hub. The tag and digest are the same
 * either way, so the bytes are the same; the cache only removes Docker Hub's rate limits and outages
 * from a deploy.
 */
export function image(scope: Construct, name: ImageName, useRegistry: boolean): ecs.ContainerImage {
  if (!useRegistry) return ecs.ContainerImage.fromRegistry(IMAGES[name]);
  const stack = Stack.of(scope);
  // The pull permissions are added explicitly (allowPullThrough), so CDK's generic hint doesn't apply.
  Annotations.of(stack).acknowledgeWarning(
    "@aws-cdk/aws-ecs:ecrImageRequiresPolicy",
    "allowPullThrough() grants the execution role pull + pull-through import on docker-hub/*",
  );
  return ecs.ContainerImage.fromRegistry(
    `${stack.account}.dkr.ecr.${stack.region}.amazonaws.com/${PULL_THROUGH_PREFIX}/${dockerHubPath(IMAGES[name])}`,
  );
}

/** What a task's execution role needs to pull (and, on first use, import) through the cache. */
export function allowPullThrough(role: iam.IRole, useRegistry: boolean) {
  if (!useRegistry) return;
  const stack = Stack.of(role);
  role.addToPrincipalPolicy(
    new iam.PolicyStatement({
      sid: "EcrLogin",
      actions: ["ecr:GetAuthorizationToken"],
      resources: ["*"],
    }),
  );
  role.addToPrincipalPolicy(
    new iam.PolicyStatement({
      sid: "PullThroughDockerHub",
      actions: [
        "ecr:BatchCheckLayerAvailability",
        "ecr:BatchGetImage",
        "ecr:GetDownloadUrlForLayer",
        "ecr:BatchImportUpstreamImage",
        "ecr:CreateRepository",
      ],
      resources: [
        `arn:aws:ecr:${stack.region}:${stack.account}:repository/${PULL_THROUGH_PREFIX}/*`,
      ],
    }),
  );
}
