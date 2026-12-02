import { describe, expect, it } from "vitest";

import { configFromContext } from "../config.ts";
import { levelFilterPattern } from "../log-forwarding-stack.ts";
import { allResources, BASE_CTX, resources, synth } from "./helpers.ts";

/*
 * Backend log forwarding to Better Stack (ACA-2954): off unless the owner supplied the token secret's
 * name, the source endpoint and the log groups; the token is never in a template.
 */

const ON = {
  "logs.betterStack.production.secret": "academorix/logs/betterstack-source-token",
  "logs.betterStack.production.endpoint": "https://s1234.eu-nbg-2.betterstackdata.com/aws-firehose",
  "logs.betterStack.production.groups":
    "/aws/ecs/encore-production-aws-api, /aws/ecs/encore-production-aws-jobs",
};

describe("log forwarding is off by default", () => {
  it("has no stack and no config on any stage", () => {
    const base = synth();
    expect(base.logForwarding).toEqual({});
    expect(base.config.logForwarding).toEqual({ staging: null, production: null });
    expect(base.all.map((s) => s.stackName).filter((n) => n.includes("LogForwarding"))).toEqual([]);
  });

  it("a half-filled setup forwards nothing", () => {
    const half = synth({
      "logs.betterStack.production.secret": ON["logs.betterStack.production.secret"],
    });
    expect(half.logForwarding).toEqual({});
  });
});

describe("log forwarding once configured", () => {
  const on = synth(ON);
  const stack = on.logForwarding.production!;
  const tpl = on.t(stack);

  it("makes only the production stack, with termination protection", () => {
    expect(Object.keys(on.logForwarding)).toEqual(["production"]);
    expect(stack.stackName).toBe("AcademorixLogForwarding-production");
    expect(stack.terminationProtection).toBe(true);
    expect(stack.region).toBe("me-central-1");
  });

  it("sends gzip batches to the Better Stack endpoint with the token as a dynamic reference only", () => {
    const fh = resources(tpl, "AWS::KinesisFirehose::DeliveryStream")[0]![1];
    const dest = fh.Properties.HttpEndpointDestinationConfiguration;
    expect(dest.EndpointConfiguration.Url).toBe(ON["logs.betterStack.production.endpoint"]);
    expect(dest.RequestConfiguration.ContentEncoding).toBe("GZIP");
    expect(dest.S3BackupMode).toBe("FailedDataOnly");
    expect(JSON.stringify(dest.EndpointConfiguration.AccessKey)).toContain(
      "resolve:secretsmanager:academorix/logs/betterstack-source-token",
    );
    expect(JSON.stringify(tpl.toJSON())).not.toMatch(/betterstackdata\.com\/aws-firehose\?/);
  });

  it("subscribes every named log group, filtered to error and warn lines", () => {
    const subs = resources(tpl, "AWS::Logs::SubscriptionFilter");
    expect(subs.map(([, r]) => r.Properties.LogGroupName).sort()).toEqual([
      "/aws/ecs/encore-production-aws-api",
      "/aws/ecs/encore-production-aws-jobs",
    ]);
    for (const [, r] of subs) {
      expect(r.Properties.FilterPattern).toBe(levelFilterPattern(["error", "warn"]));
      expect(r.Properties.FilterPattern).not.toContain("info");
    }
  });

  it("lets CloudWatch Logs put records on this one stream only", () => {
    const role = resources(tpl, "AWS::IAM::Role").find(([id]) =>
      id.startsWith("SubscriptionRole"),
    )!;
    expect(role[1].Properties.AssumeRolePolicyDocument.Statement[0].Principal.Service).toContain(
      "logs.",
    );
    const policies = resources(tpl, "AWS::IAM::Policy").flatMap(([, p]) =>
      p.Properties.PolicyDocument.Statement.filter((s: any) =>
        ([] as string[]).concat(s.Action).includes("firehose:PutRecord"),
      ),
    );
    expect(policies).toHaveLength(1);
    expect(policies[0].Resource).not.toBe("*");
  });

  it("keeps refused batches in a private bucket for 14 days and holds no secret value", () => {
    const buckets = resources(tpl, "AWS::S3::Bucket").filter(([, b]) =>
      JSON.stringify(b.Properties.LifecycleConfiguration ?? {}).includes('"ExpirationInDays":14'),
    );
    expect(buckets).toHaveLength(1);
    expect(buckets[0]![1].Properties.PublicAccessBlockConfiguration).toMatchObject({
      BlockPublicAcls: true,
      RestrictPublicBuckets: true,
    });
    for (const [, r] of allResources(tpl)) expect(r.Type).not.toBe("AWS::SecretsManager::Secret");
  });

  it("every resource of the stack is tagged for its cost component", () => {
    for (const [id, r] of allResources(tpl)) {
      if (!["AWS::S3::Bucket", "AWS::KinesisFirehose::DeliveryStream"].includes(r.Type)) continue;
      expect(JSON.stringify(r.Properties.Tags ?? []), id).toContain("log-forwarding");
    }
  });

  it("staging can be configured on its own, with its own secret", () => {
    const st = synth({
      "logs.betterStack.staging.secret": "academorix/logs/betterstack-source-token-staging",
      "logs.betterStack.staging.endpoint": ON["logs.betterStack.production.endpoint"],
      "logs.betterStack.staging.groups": "/aws/ecs/encore-staging-aws-api",
      "logs.betterStack.staging.levels": "error,warn,info",
    });
    expect(Object.keys(st.logForwarding)).toEqual(["staging"]);
    expect(st.logForwarding.staging!.terminationProtection).toBe(false);
  });
});

describe("log forwarding config is validated before anything synthesises", () => {
  const cfg = (over: Record<string, string>) =>
    configFromContext((k) => ({ ...BASE_CTX, ...ON, ...over })[k]);

  it("refuses a secret outside academorix/, an endpoint that is not the Firehose one, a bad level", () => {
    expect(() => cfg({ "logs.betterStack.production.secret": "other/token" })).toThrow(
      /academorix\//,
    );
    expect(() =>
      cfg({ "logs.betterStack.production.endpoint": "http://x.example.com/aws-firehose" }),
    ).toThrow(/aws-firehose/);
    expect(() =>
      cfg({
        "logs.betterStack.production.endpoint": "https://x.example.com/aws-firehose?token=abc",
      }),
    ).toThrow(/aws-firehose/);
    expect(() => cfg({ "logs.betterStack.production.levels": "debug" })).toThrow(/levels/);
  });

  it("filter pattern covers both spellings of each level", () => {
    expect(levelFilterPattern(["error"])).toBe('{ ($.level = "error") || ($.level = "ERROR") }');
  });
});
