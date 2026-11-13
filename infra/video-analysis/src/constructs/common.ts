import { Tags } from "aws-cdk-lib";
import type { IConstruct } from "constructs";

import { TAGS, type Component } from "../config.ts";

/*
 * Mirrored from infra/platform/src/constructs/common.ts (ADR 0044): the platform package isn't a
 * dependency of this app (it isn't on this branch's base, and each CDK app deploys on its own), so
 * the helpers this app needs are copied, not imported. Keep them in step with the platform's.
 */

/** The tags every resource carries (cost allocation + ownership). */
export function tagAll(scope: IConstruct, component: Component, env: string) {
  Tags.of(scope).add("app", TAGS.app);
  Tags.of(scope).add("component", component);
  Tags.of(scope).add("env", env);
  Tags.of(scope).add("managed-by", TAGS.managedBy);
}
