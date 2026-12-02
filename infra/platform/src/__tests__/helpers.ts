import { readFileSync } from "node:fs";

import { App, type Stack } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";

import { buildApp, type PlatformStacks } from "../app.ts";

export const BASE_CTX: Record<string, string> = {
  alertEmail: "alerts@example.test",
  "uploadBuckets.staging": "encore-staging-aws-care-files-1a2b",
  "uploadBuckets.production": "encore-production-aws-care-files-9z8y",
};

/** The feature flags from cdk.json, so tests synthesise exactly what `cdk synth` does. */
const FLAGS = JSON.parse(readFileSync(new URL("../../cdk.json", import.meta.url), "utf8"))
  .context as Record<string, unknown>;

export function synth(over: Record<string, string> = {}): PlatformStacks & {
  t: (s: Stack) => Template;
} {
  const ctx = { ...BASE_CTX, ...over };
  const app = new App({ context: FLAGS });
  const stacks = buildApp(app, (k) => ctx[k]);
  const cache = new Map<Stack, Template>();
  const t = (s: Stack) => {
    if (!cache.has(s)) cache.set(s, Template.fromStack(s));
    return cache.get(s)!;
  };
  return { ...stacks, t };
}

export type Res = { Type: string; Properties: Record<string, any>; DeletionPolicy?: string };

export const resources = (tpl: Template, type: string) =>
  Object.entries(tpl.findResources(type)) as [string, Res][];

export const allResources = (tpl: Template) =>
  Object.entries(tpl.toJSON().Resources as Record<string, Res>);
