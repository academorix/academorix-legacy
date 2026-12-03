import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { Match } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_GITHUB_SUB_PREFIX,
  BEDROCK_MODEL_ID,
  BEDROCK_MODEL_IDS,
  BEDROCK_REGION,
  bucketNames,
  COMPONENTS,
  DEFAULT_COMPONENT_BUDGET_USD,
  configFromContext,
  DEFAULT_ACCOUNT,
  ENCORE_ENV,
  ENCORE_NON_UPLOAD_BUCKETS,
  ENCORE_UPLOAD_BUCKETS,
  ownerFilledSecrets,
  scanUserName,
  secretNames,
} from "../config.ts";
import { dockerHubCredentialArns } from "../ci-stack.ts";
import { IMAGES } from "../constructs/images.ts";
import { DB_INIT_SCRIPT } from "../ops-apps-stack.ts";
import { gatusConfig } from "../status-stack.ts";
import { allResources, BASE_CTX, resources, synth } from "./helpers.ts";

/*
 * Template assertions for the platform stacks (ADR 0044): region pins, no public ingress,
 * encryption everywhere, deletion protection in production, no secret value in any template,
 * GuardDuty on every discovered upload bucket, pinned images, least-privilege IAM.
 */

// The base app: services running, the pull-through rule created (credential filled) but the apps not
// yet switched to it (registry.ready is its own test).
const app = synth({
  "ops.production.run": "true",
  "status.run": "true",
  "ciCache.run": "true",
  "registry.rule": "true",
});
const { t } = app;
const templates = app.all.map((s) => ({ name: s.stackName, stack: s, tpl: t(s) }));
const json = (s: (typeof templates)[number]) => JSON.stringify(s.tpl.toJSON());
const repoRoot = join(import.meta.dirname, "..", "..", "..", "..");

describe("region pins", () => {
  it("pins every stack to the KS account and the decided region", () => {
    const expected: Record<string, string> = {
      AcademorixInfraCi: "me-central-1",
      AcademorixSecurity: "me-central-1",
      AcademorixBudgets: "us-east-1",
      AcademorixBedrockAccess: "me-central-1",
      AcademorixStatus: "eu-west-1",
      AcademorixCiCache: "me-central-1",
      AcademorixRegistry: "me-central-1",
      "AcademorixUploadScan-staging": "me-central-1",
      "AcademorixUploadScan-production": "me-central-1",
      "AcademorixOpsData-staging": "me-central-1",
      "AcademorixOpsData-production": "me-central-1",
      "AcademorixOpsApps-staging": "me-central-1",
      "AcademorixOpsApps-production": "me-central-1",
    };
    expect(Object.fromEntries(app.all.map((s) => [s.stackName, s.region]))).toEqual(expected);
    for (const s of app.all) expect(s.account).toBe(DEFAULT_ACCOUNT);
  });

  it("keeps every stack that can hold personal data in the UAE", () => {
    for (const s of [
      ...Object.values(app.opsData),
      ...Object.values(app.opsApps),
      ...Object.values(app.uploadScan),
    ])
      expect(s.region).toBe("me-central-1");
  });

  it("stacks outside the UAE hold no database, cache or bucket of user data", () => {
    for (const s of [app.status, app.budgets]) {
      const tpl = t(s);
      for (const type of ["AWS::RDS::DBInstance", "AWS::ElastiCache::ReplicationGroup"])
        expect(Object.keys(tpl.findResources(type))).toEqual([]);
    }
    // The status stack's only buckets: none (EFS holds check history only).
    expect(Object.keys(t(app.status).findResources("AWS::S3::Bucket"))).toEqual([]);
  });

  it("refuses a bad context", () => {
    expect(() => configFromContext(() => undefined)).toThrow(/alertEmail/);
    const ctx = (over: Record<string, string>) => (k: string) => ({ ...BASE_CTX, ...over })[k];
    expect(() => configFromContext(ctx({ alertEmail: "nope" }))).toThrow(/email/);
    expect(() => configFromContext(ctx({ "uploadBuckets.staging": "Bad_Bucket" }))).toThrow(
      /bucket/,
    );
    expect(() => configFromContext(ctx({ "ops.production.natGateways": "3" }))).toThrow(
      /natGateways/,
    );
    expect(() => configFromContext(ctx({ "status.run": "yes" }))).toThrow(/true or false/);
  });
});

describe("no public ingress", () => {
  it("has no load balancer, API gateway, function URL or public database", () => {
    for (const s of templates) {
      for (const type of [
        "AWS::ElasticLoadBalancingV2::LoadBalancer",
        "AWS::ElasticLoadBalancing::LoadBalancer",
        "AWS::ApiGateway::RestApi",
        "AWS::ApiGatewayV2::Api",
        "AWS::Lambda::Url",
        "AWS::CloudFront::Distribution",
      ])
        expect(Object.keys(s.tpl.findResources(type)), `${s.name} ${type}`).toEqual([]);
      for (const [, db] of resources(s.tpl, "AWS::RDS::DBInstance"))
        expect(db.Properties.PubliclyAccessible).toBe(false);
    }
  });

  it("never opens a security group to an address range: only group-to-group rules", () => {
    for (const s of templates) {
      for (const [id, sg] of resources(s.tpl, "AWS::EC2::SecurityGroup"))
        for (const rule of (sg.Properties.SecurityGroupIngress ?? []) as Record<
          string,
          unknown
        >[]) {
          expect(rule.CidrIp, `${s.name}/${id}`).toBeUndefined();
          expect(rule.CidrIpv6, `${s.name}/${id}`).toBeUndefined();
        }
      for (const [id, rule] of resources(s.tpl, "AWS::EC2::SecurityGroupIngress")) {
        expect(rule.Properties.CidrIp, `${s.name}/${id}`).toBeUndefined();
        expect(rule.Properties.CidrIpv6, `${s.name}/${id}`).toBeUndefined();
        expect(rule.Properties.SourceSecurityGroupId, `${s.name}/${id}`).toBeDefined();
      }
    }
  });

  it("runs the ops apps in private subnets without a public IP", () => {
    for (const stage of ["staging", "production"]) {
      const services = resources(t(app.opsApps[stage]!), "AWS::ECS::Service");
      expect(services.length).toBe(6); // lean: GlitchTip all-in-one
      for (const [, svc] of services)
        expect(svc.Properties.NetworkConfiguration.AwsvpcConfiguration.AssignPublicIp).toBe(
          "DISABLED",
        );
    }
  });

  it("the public-subnet tasks (status, CI cache) have security groups with no inbound rule", () => {
    for (const stack of [app.status, app.ciCache]) {
      const tpl = t(stack);
      const taskSg = resources(tpl, "AWS::EC2::SecurityGroup").find(([id]) =>
        id.startsWith("TaskSg"),
      )!;
      expect(taskSg[1].Properties.SecurityGroupIngress).toBeUndefined();
      const ingressFromTask = resources(tpl, "AWS::EC2::SecurityGroupIngress").filter(([, r]) =>
        JSON.stringify(r.Properties.GroupId).includes("TaskSg"),
      );
      expect(ingressFromTask).toEqual([]);
    }
  });

  it("the CI cache servers listen on localhost only (cloudflared is their only client)", () => {
    const [, td] = resources(t(app.ciCache), "AWS::ECS::TaskDefinition")[0]!;
    for (const name of ["turbo-cache-ro", "turbo-cache-rw"]) {
      const server = td.Properties.ContainerDefinitions.find((c: any) => c.Name === name);
      expect(server.PortMappings, name).toBeUndefined();
      expect(server.Environment, name).toContainEqual({ Name: "HOST", Value: "127.0.0.1" });
    }
  });

  it("cloudflared never joins the database / cache client group", () => {
    const [, svc] = resources(t(app.opsApps.production!), "AWS::ECS::Service").find(
      ([, r]) => r.Properties.ServiceName === "cloudflared",
    )!;
    const groups = JSON.stringify(
      svc.Properties.NetworkConfiguration.AwsvpcConfiguration.SecurityGroups,
    );
    expect(groups).toContain("TunnelSg");
    expect(groups).not.toContain("ClientSg");
  });
});

describe("encryption and bucket hygiene", () => {
  it("every bucket: public access blocked, encrypted, versioned, lifecycle, TLS-only policy", () => {
    let count = 0;
    for (const s of templates) {
      const policies = resources(s.tpl, "AWS::S3::BucketPolicy");
      for (const [id, b] of resources(s.tpl, "AWS::S3::Bucket")) {
        count++;
        const p = b.Properties;
        expect(p.PublicAccessBlockConfiguration, `${s.name}/${id}`).toEqual({
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true,
        });
        expect(
          p.BucketEncryption?.ServerSideEncryptionConfiguration?.length,
          `${s.name}/${id}`,
        ).toBe(1);
        expect(p.VersioningConfiguration, `${s.name}/${id}`).toEqual({ Status: "Enabled" });
        expect(p.LifecycleConfiguration?.Rules?.length, `${s.name}/${id}`).toBeGreaterThan(0);
        expect(p.OwnershipControls?.Rules?.[0]?.ObjectOwnership).toBe("BucketOwnerEnforced");
        const policy = policies.find(([, bp]) => JSON.stringify(bp.Properties.Bucket).includes(id));
        expect(policy, `${s.name}/${id} has a bucket policy`).toBeDefined();
        const statements = policy![1].Properties.PolicyDocument.Statement as any[];
        expect(
          statements.some(
            (st) => st.Effect === "Deny" && st.Condition?.Bool?.["aws:SecureTransport"] === "false",
          ),
          `${s.name}/${id} denies plain HTTP`,
        ).toBe(true);
        expect(
          statements.some(
            (st) =>
              st.Effect === "Deny" && st.Condition?.NumericLessThan?.["s3:TlsVersion"] === 1.2,
          ),
          `${s.name}/${id} requires TLS 1.2`,
        ).toBe(true);
      }
    }
    expect(count).toBeGreaterThanOrEqual(15);
  });

  it("every bucket except the access-log sinks logs its access", () => {
    for (const s of templates) {
      const buckets = resources(s.tpl, "AWS::S3::Bucket");
      for (const [, b] of buckets.filter(([key]) => key.startsWith("AccessLogs")))
        expect(
          b.Properties.BucketEncryption.ServerSideEncryptionConfiguration[0]
            .ServerSideEncryptionByDefault.SSEAlgorithm,
        ).toBe("AES256");
      for (const [id, b] of buckets.filter(([key]) => !key.startsWith("AccessLogs")))
        expect(
          b.Properties.LoggingConfiguration?.DestinationBucketName,
          `${s.name}/${id}`,
        ).toBeDefined();
    }
  });

  it("data buckets use the stack's KMS key", () => {
    for (const stack of [app.opsData.production!, app.ciCache, app.security]) {
      for (const [id, b] of resources(t(stack), "AWS::S3::Bucket")) {
        if (id.startsWith("AccessLogs") || id.startsWith("Config")) continue;
        const sse = b.Properties.BucketEncryption.ServerSideEncryptionConfiguration[0];
        expect(sse.ServerSideEncryptionByDefault.SSEAlgorithm, id).toBe("aws:kms");
        expect(sse.ServerSideEncryptionByDefault.KMSMasterKeyID, id).toBeDefined();
      }
    }
  });

  it("database, cache, secrets, topics, logs and file systems are encrypted; keys rotate", () => {
    for (const s of templates) {
      for (const [, db] of resources(s.tpl, "AWS::RDS::DBInstance")) {
        expect(db.Properties.StorageEncrypted).toBe(true);
        expect(db.Properties.KmsKeyId).toBeDefined();
      }
      for (const [, c] of resources(s.tpl, "AWS::ElastiCache::ReplicationGroup")) {
        expect(c.Properties.TransitEncryptionEnabled).toBe(true);
        expect(c.Properties.TransitEncryptionMode).toBe("required");
        expect(c.Properties.AtRestEncryptionEnabled).toBe(true);
        expect(c.Properties.KmsKeyId).toBeDefined();
      }
      // The one exception: ECR reads the pull-through credential itself, with the AWS-managed key.
      for (const [id, sec] of resources(s.tpl, "AWS::SecretsManager::Secret").filter(
        ([, candidate]) => candidate.Properties.Name !== secretNames.dockerHub,
      ))
        expect(sec.Properties.KmsKeyId, `${s.name}/${id}`).toBeDefined();
      for (const [, topic] of resources(s.tpl, "AWS::SNS::Topic"))
        expect(topic.Properties.KmsMasterKeyId).toBeDefined();
      for (const [id, lg] of resources(s.tpl, "AWS::Logs::LogGroup"))
        expect(lg.Properties.KmsKeyId, `${s.name}/${id}`).toBeDefined();
      for (const [, fs] of resources(s.tpl, "AWS::EFS::FileSystem"))
        expect(fs.Properties.Encrypted).toBe(true);
      for (const [, key] of resources(s.tpl, "AWS::KMS::Key"))
        expect(key.Properties.EnableKeyRotation).toBe(true);
    }
  });

  it("the database forces TLS", () => {
    const [, pg] = resources(t(app.opsData.production!), "AWS::RDS::DBParameterGroup")[0]!;
    expect(pg.Properties.Parameters["rds.force_ssl"]).toBe("1");
  });
});

describe("production data is protected", () => {
  const prod = t(app.opsData.production!);
  const staging = t(app.opsData.staging!);

  it("production (lean default): deletion protection, snapshot on delete, 14-day PITR, single AZ, PostgreSQL 17", () => {
    const [, db] = resources(prod, "AWS::RDS::DBInstance")[0]!;
    expect(db.Properties.DeletionProtection).toBe(true);
    expect(db.DeletionPolicy).toBe("Snapshot");
    expect(db.Properties.MultiAZ).toBe(false);
    expect(db.Properties.DBInstanceClass).toBe("db.t4g.medium");
    expect(db.Properties.EngineVersion).toBe("17"); // major only; RDS keeps the minor current
    expect(db.Properties.BackupRetentionPeriod).toBe(14);
    expect(db.Properties.DBSubnetGroupName).toBeDefined();
    const [, cache] = resources(prod, "AWS::ElastiCache::ReplicationGroup")[0]!;
    expect(cache.Properties.NumCacheClusters).toBe(1);
    // me-central-1 offers no cache.t4g.*; cache.t3.micro is the size the UAE one-pager priced.
    expect(cache.Properties.CacheNodeType).toBe("cache.t3.micro");
    expect(cache.Properties.AutomaticFailoverEnabled).toBe(false);
    for (const [id, b] of resources(prod, "AWS::S3::Bucket"))
      expect(b.DeletionPolicy, id).toBe("Retain");
    for (const [id, sec] of resources(prod, "AWS::SecretsManager::Secret"))
      expect(sec.DeletionPolicy, id).toBe("Retain");
  });

  it("staging: single-AZ, no deletion protection, still 14-day backups", () => {
    const [, db] = resources(staging, "AWS::RDS::DBInstance")[0]!;
    expect(db.Properties.DeletionProtection).toBe(false);
    expect(db.Properties.MultiAZ).toBe(false);
    expect(db.Properties.BackupRetentionPeriod).toBe(14);
  });

  it("Multi-AZ is one flag away, and the enterprise profile turns all the redundancy back on", () => {
    const one = synth({ "ops.production.multiAz": "true" });
    const [, db1] = resources(one.t(one.opsData.production!), "AWS::RDS::DBInstance")[0]!;
    expect(db1.Properties.MultiAZ).toBe(true);
    const ent = synth({ profile: "enterprise", "ops.production.run": "true" });
    const [, db] = resources(ent.t(ent.opsData.production!), "AWS::RDS::DBInstance")[0]!;
    expect(db.Properties.MultiAZ).toBe(true);
    const [, cache] = resources(
      ent.t(ent.opsData.production!),
      "AWS::ElastiCache::ReplicationGroup",
    )[0]!;
    expect(cache.Properties.NumCacheClusters).toBe(2);
    expect(cache.Properties.AutomaticFailoverEnabled).toBe(true);
    const counts = Object.fromEntries(
      resources(ent.t(ent.opsApps.production!), "AWS::ECS::Service").map(([, svc]) => [
        svc.Properties.ServiceName,
        svc.Properties.DesiredCount,
      ]),
    );
    expect(counts["glitchtip-worker"]).toBe(1);
    expect(counts.cloudflared).toBe(2);
    const [, cluster] = resources(ent.t(ent.opsApps.production!), "AWS::ECS::Cluster")[0]!;
    expect(cluster.Properties.ClusterSettings).toEqual([
      { Name: "containerInsights", Value: "enabled" },
    ]);
  });

  it("lean: Container Insights off, small workers, the CI cache at 0.25 vCPU / 0.5 GB", () => {
    const [, cluster] = resources(t(app.opsApps.production!), "AWS::ECS::Cluster")[0]!;
    expect(cluster.Properties.ClusterSettings).toEqual([
      { Name: "containerInsights", Value: "disabled" },
    ]);
    const workers = resources(t(app.opsApps.production!), "AWS::ECS::TaskDefinition").filter(
      ([id]) => /workerTask/.test(id),
    );
    expect(workers.length).toBe(2);
    for (const [, td] of workers) expect(td.Properties.Memory).toBe("1024");
    const [, cacheTask] = resources(t(app.ciCache), "AWS::ECS::TaskDefinition")[0]!;
    expect([cacheTask.Properties.Cpu, cacheTask.Properties.Memory]).toEqual(["256", "512"]);
  });

  it("AWS Backup takes daily and monthly recovery points of the database into a KMS vault", () => {
    const [, vault] = resources(prod, "AWS::Backup::BackupVault")[0]!;
    expect(vault.Properties.EncryptionKeyArn).toBeDefined();
    const [, plan] = resources(prod, "AWS::Backup::BackupPlan")[0]!;
    const rules = plan.Properties.BackupPlan.BackupPlanRule as any[];
    expect(rules.map((r) => [r.RuleName, r.Lifecycle.DeleteAfterDays])).toEqual([
      ["daily-35d", 35],
      ["monthly-1y", 365],
    ]);
    expect(resources(prod, "AWS::Backup::BackupSelection").length).toBe(1);
  });

  it("the stacks that hold production state have termination protection", () => {
    for (const s of [app.ci, app.security, app.opsData.production!, app.uploadScan.production!])
      expect(s.terminationProtection, s.stackName).toBe(true);
  });

  it("the status page keeps its history on encrypted EFS with automatic backups", () => {
    const [, fs] = resources(t(app.status), "AWS::EFS::FileSystem")[0]!;
    expect(fs.Properties.BackupPolicy).toEqual({ Status: "ENABLED" });
  });
});

describe("no secret values in templates", () => {
  it("every secret is generated by CloudFormation; none carries a value", () => {
    for (const s of templates)
      for (const [id, sec] of resources(s.tpl, "AWS::SecretsManager::Secret")) {
        expect(sec.Properties.SecretString, `${s.name}/${id}`).toBeUndefined();
        expect(sec.Properties.GenerateSecretString, `${s.name}/${id}`).toBeDefined();
      }
  });

  it("no access key, login profile or plain-text credential anywhere", () => {
    for (const s of templates) {
      for (const type of ["AWS::IAM::AccessKey", "AWS::IAM::UserLoginProfile"])
        expect(Object.keys(s.tpl.findResources(type)), `${s.name} ${type}`).toEqual([]);
      for (const [, u] of resources(s.tpl, "AWS::IAM::User"))
        expect(u.Properties.LoginProfile).toBeUndefined();
      const text = json(s);
      expect(text).not.toMatch(/AKIA[0-9A-Z]{16}/);
      expect(text).not.toMatch(/-----BEGIN [A-Z ]*PRIVATE KEY-----/);
      expect(text).not.toMatch(/\bre_[A-Za-z0-9]{8,}/); // a Resend key
      expect(text).not.toMatch(/xox[bap]-|hooks\.slack\.com\/services\//);
      expect(text).not.toMatch(/"SecretString"/);
    }
  });

  it("a secret is resolved by CloudFormation only for the database master login and the cache AUTH token", () => {
    for (const s of templates)
      for (const [id, r] of allResources(s.tpl)) {
        const text = JSON.stringify(r.Properties ?? {});
        if (!text.includes("{{resolve:secretsmanager:")) continue;
        const where = Object.entries(r.Properties)
          .filter(([, v]) => JSON.stringify(v).includes("{{resolve:secretsmanager:"))
          .map(([k]) => `${r.Type}.${k}`);
        expect(where, `${s.name}/${id}`).toSatisfy((w: string[]) =>
          w.every((x) =>
            [
              "AWS::RDS::DBInstance.MasterUsername",
              "AWS::RDS::DBInstance.MasterUserPassword",
              "AWS::ElastiCache::ReplicationGroup.AuthToken",
            ].includes(x),
          ),
        );
      }
  });

  it("no output exposes a secret", () => {
    for (const s of templates) {
      const outputs = Object.entries((s.tpl.toJSON().Outputs ?? {}) as Record<string, any>).map(
        ([id, out]) => [id, JSON.stringify(out.Value)] as const,
      );
      for (const [id, v] of outputs)
        expect(v, `${s.name} output ${id}`).not.toMatch(/resolve:secretsmanager|SecretString/);
      // A secret may cross stacks by ARN (Ref), never by value.
      for (const [id, v] of outputs.filter(([key]) => /Secret|Password|Token|Key/.test(key)))
        expect(v, id).toMatch(
          /^\{"Ref":"[A-Za-z0-9]+"\}$|^\{"Fn::GetAtt":\["[A-Za-z0-9]+","Arn"\]\}$|^"academorix\/[a-z0-9/,-]+"$/,
        );
    }
  });

  it("containers get credentials only as ECS secrets, never as plain environment", () => {
    for (const s of templates)
      for (const [id, td] of resources(s.tpl, "AWS::ECS::TaskDefinition"))
        for (const c of td.Properties.ContainerDefinitions as any[])
          for (const e of (c.Environment ?? []) as { Name: string; Value: unknown }[])
            expect(e.Name, `${s.name}/${id}/${c.Name}`).not.toMatch(
              /PASSWORD|TOKEN|SECRET|KEY_BASE|ENCRYPTION_KEY/,
            );
  });

  it("the shell-built URLs reference variables, never values", () => {
    const withUrls = resources(t(app.opsApps.production!), "AWS::ECS::TaskDefinition")
      .flatMap(([id, td]) =>
        (td.Properties.ContainerDefinitions as any[]).map(
          (c) => [`${id}/${c.Name}`, JSON.stringify(c.Command ?? [])] as const,
        ),
      )
      .filter(([, cmd]) => cmd.includes("://"));
    expect(withUrls.length).toBe(3); // twenty server + worker, glitchtip all-in-one
    for (const [where, cmd] of withUrls) expect(cmd, where).toMatch(/:\$[A-Z_]+@/);
  });

  it("every owner-filled secret named by the workflow gate exists in the templates", () => {
    const names = new Set(
      templates.flatMap((s) =>
        resources(s.tpl, "AWS::SecretsManager::Secret").map(
          ([, sec]) => sec.Properties.Name as string,
        ),
      ),
    );
    for (const stage of ["staging", "production"] as const) {
      const o = ownerFilledSecrets(stage);
      for (const n of o.opsApps) expect(names.has(n), n).toBe(true);
    }
    const p = ownerFilledSecrets("production");
    for (const n of [...p.status, ...p.statusOptional, ...p.ciCache])
      expect(names.has(n), n).toBe(true);
    expect(names.has(secretNames.ciCache.turboTokenRead)).toBe(true);
  });
});

describe("upload malware scanning", () => {
  const scanTs = readFileSync(
    join(repoRoot, "services/platform/files/src/modules/files/actions/scan.action.ts"),
    "utf8",
  );

  for (const stage of ["staging", "production"] as const) {
    const tpl = t(app.uploadScan[stage]!);
    const discovered = BASE_CTX[`uploadBuckets.${stage}`]!.split(",");

    it(`${stage}: the scan-staging bucket matches the app's SCAN_BUCKET_BY_ENV_NAME`, () => {
      const name = bucketNames.scanStaging(stage);
      // ACA-3982: the app names the bucket; its region is the cell's active region (the region model),
      // which for this stage's Encore environment is the stack's own region.
      expect(scanTs).toContain(`"${ENCORE_ENV[stage]}": "${name}"`);
      tpl.hasResourceProperties("AWS::S3::Bucket", {
        BucketName: name,
        LifecycleConfiguration: {
          Rules: Match.arrayWith([Match.objectLike({ ExpirationInDays: 1, Status: "Enabled" })]),
        },
      });
    });

    it(`${stage}: GuardDuty protects the scan-staging bucket and every discovered Encore bucket, tagging on`, () => {
      const plans = resources(tpl, "AWS::GuardDuty::MalwareProtectionPlan");
      expect(plans.length).toBe(1 + discovered.length);
      for (const [, p] of plans)
        expect(p.Properties.Actions).toEqual({ Tagging: { Status: "ENABLED" } });
      const protectedNames = plans.map(([, p]) =>
        JSON.stringify(p.Properties.ProtectedResource.S3Bucket.BucketName),
      );
      for (const b of discovered) expect(protectedNames).toContain(JSON.stringify(b));
      // The app reads this tag (services/platform/files/src/modules/files/actions/scan.action.ts).
      expect(scanTs).toContain('GUARDDUTY_TAG = "GuardDutyMalwareScanStatus"');
    });

    it(`${stage}: each plan's role is trusted only by GuardDuty in this account and scoped to its bucket`, () => {
      const roles = resources(tpl, "AWS::IAM::Role").filter(([, r]) =>
        JSON.stringify(r.Properties.AssumeRolePolicyDocument).includes(
          "malware-protection-plan.guardduty",
        ),
      );
      expect(roles.length).toBe(1 + discovered.length);
      for (const [, r] of roles)
        expect(r.Properties.AssumeRolePolicyDocument.Statement[0].Condition).toEqual({
          StringEquals: { "aws:SourceAccount": DEFAULT_ACCOUNT },
        });
      const policies = resources(tpl, "AWS::IAM::Policy").map(([, p]) =>
        JSON.stringify(p.Properties),
      );
      for (const b of discovered)
        expect(policies.some((p) => p.includes(`arn:aws:s3:::${b}/*`))).toBe(true);
    });

    it(`${stage}: threats and failed scans go to the alerts topic`, () => {
      expect(() => {
        tpl.hasResourceProperties("AWS::Events::Rule", {
          EventPattern: {
            source: ["aws.guardduty"],
            "detail-type": ["GuardDuty Malware Protection Object Scan Result"],
            detail: Match.objectLike({
              scanResultDetails: { scanResultStatus: ["THREATS_FOUND"] },
            }),
          },
          Targets: [
            Match.objectLike({
              Arn: Match.stringLikeRegexp(":sns:me-central-1:\\d+:academorix-infra-alerts"),
            }),
          ],
        });
      }).not.toThrow();
    });

    it(`${stage}: the files service's scan user may only copy, read tags and delete in its bucket; no key`, () => {
      tpl.hasResourceProperties("AWS::IAM::User", { UserName: scanUserName(stage) });
      const [, policy] = resources(tpl, "AWS::IAM::Policy").find(([, p]) =>
        JSON.stringify(p.Properties.Users ?? []).includes("ScanUser"),
      )!;
      const actions = (policy.Properties.PolicyDocument.Statement as any[])
        .flatMap((s) => s.Action)
        .sort();
      expect(actions).toEqual([
        "s3:DeleteObject",
        "s3:GetObjectTagging",
        "s3:ListBucket",
        "s3:PutObject",
      ]);
    });
  }

  it("with no Encore bucket discovered yet, only the scan-staging bucket is protected", () => {
    const none = synth({ "uploadBuckets.staging": "" });
    const plans = resources(
      none.t(none.uploadScan.staging!),
      "AWS::GuardDuty::MalwareProtectionPlan",
    );
    expect(plans.length).toBe(1);
  });

  it("every Encore bucket in services/ is classified as upload or not (new buckets can't slip past)", () => {
    const found = new Set<string>();
    const walk = (dir: string) => {
      for (const e of readdirSync(dir)) {
        if (e === "node_modules" || e.startsWith(".")) continue;
        const p = join(dir, e);
        if (statSync(p).isDirectory()) walk(p);
        else if (e.endsWith(".ts") && !e.endsWith(".test.ts"))
          for (const m of readFileSync(p, "utf8").matchAll(/new Bucket\(\s*"([a-z0-9-]+)"/g))
            found.add(m[1]!);
      }
    };
    walk(join(repoRoot, "services"));
    expect(found.size).toBeGreaterThan(0);
    const known = new Set<string>([...ENCORE_UPLOAD_BUCKETS, ...ENCORE_NON_UPLOAD_BUCKETS]);
    for (const b of found)
      expect(known.has(b), `classify Encore bucket "${b}" in src/config.ts`).toBe(true);
  });
});

describe("ops apps", () => {
  const apps = t(app.opsApps.production!);

  it("pins every container image by version and digest", () => {
    for (const img of Object.values(IMAGES)) expect(img).toMatch(/:[\w.-]+@sha256:[0-9a-f]{64}$/);
    for (const s of templates)
      for (const [, td] of resources(s.tpl, "AWS::ECS::TaskDefinition"))
        for (const c of td.Properties.ContainerDefinitions as any[])
          expect(c.Image, `${s.name}/${c.Name}`).toMatch(/@sha256:[0-9a-f]{64}$/);
  });

  it("runs on Graviton Fargate", () => {
    for (const [, td] of resources(apps, "AWS::ECS::TaskDefinition"))
      expect(td.Properties.RuntimePlatform.CpuArchitecture).toBe("ARM64");
  });

  it("run=false keeps every service at zero; run=true starts them (lean: one tunnel connector)", () => {
    const off = synth();
    for (const [, svc] of resources(off.t(off.opsApps.production!), "AWS::ECS::Service"))
      expect(svc.Properties.DesiredCount).toBe(0);
    const counts = Object.fromEntries(
      resources(apps, "AWS::ECS::Service").map(([, svc]) => [
        svc.Properties.ServiceName,
        svc.Properties.DesiredCount,
      ]),
    );
    expect(counts).toEqual({
      "chatwoot-web": 1,
      "chatwoot-worker": 1,
      "twenty-server": 1,
      "twenty-worker": 1,
      "glitchtip-web": 1,
      cloudflared: 1,
    });
  });

  it("every service rolls back a failed deployment", () => {
    for (const [, svc] of resources(apps, "AWS::ECS::Service"))
      expect(svc.Properties.DeploymentConfiguration.DeploymentCircuitBreaker).toEqual({
        Enable: true,
        Rollback: true,
      });
  });

  it("each web task creates its database first (db-init must succeed)", () => {
    for (const [id, td] of resources(apps, "AWS::ECS::TaskDefinition")) {
      const names = (td.Properties.ContainerDefinitions as any[]).map((c) => c.Name);
      if (!/web|server/.test(id)) continue;
      expect(names, id).toContain("db-init");
      const main = (td.Properties.ContainerDefinitions as any[]).find((c) => c.Name !== "db-init");
      expect(main.DependsOn).toEqual([{ ContainerName: "db-init", Condition: "SUCCESS" }]);
    }
    expect(DB_INIT_SCRIPT).toContain("pg_advisory_lock");
    expect(DB_INIT_SCRIPT).toContain("%I");
    expect(DB_INIT_SCRIPT).not.toMatch(/\$APP_DB_PASSWORD[^"]/); // only as a psql variable
  });

  it("each app's task role reaches only its own bucket", () => {
    const policies = resources(apps, "AWS::IAM::Policy");
    for (const appName of ["chatwoot", "twenty", "glitchtip"]) {
      const own = policies.filter(([id]) => id.startsWith(`${appName}`));
      expect(own.length).toBeGreaterThan(0);
      for (const [id, p] of own) {
        const text = JSON.stringify(p.Properties.PolicyDocument);
        for (const other of ["Chatwoot", "Twenty", "Glitchtip"].filter(
          (o) => o.toLowerCase() !== appName,
        ))
          expect(text, id).not.toContain(`${other}Files`);
      }
    }
  });

  it("logs go to CloudWatch with retention", () => {
    for (const s of templates)
      for (const [id, lg] of resources(s.tpl, "AWS::Logs::LogGroup"))
        expect(lg.Properties.RetentionInDays, `${s.name}/${id}`).toBeGreaterThan(0);
  });
});

describe("security baseline", () => {
  const sec = t(app.security);

  it("CloudTrail: all regions, file validation, KMS, CloudWatch Logs", () => {
    expect(() => {
      sec.hasResourceProperties("AWS::CloudTrail::Trail", {
        IsMultiRegionTrail: true,
        IncludeGlobalServiceEvents: true,
        EnableLogFileValidation: true,
        KMSKeyId: Match.anyValue(),
        CloudWatchLogsLogGroupArn: Match.anyValue(),
      });
    }).not.toThrow();
  });

  it("Access Analyzer, GuardDuty and AWS Config rules are on, alerting the owner", () => {
    expect(() => {
      sec.hasResourceProperties("AWS::AccessAnalyzer::Analyzer", { Type: "ACCOUNT" });
      sec.hasResourceProperties("AWS::GuardDuty::Detector", { Enable: true });
      sec.resourceCountIs("AWS::Config::ConfigRule", 9);
      sec.hasResourceProperties("AWS::Config::ConfigurationRecorder", {
        RecordingMode: { RecordingFrequency: "DAILY" },
      });
      sec.hasResourceProperties("AWS::SNS::Subscription", {
        Protocol: "email",
        Endpoint: "alerts@example.test",
      });
      sec.hasResourceProperties("AWS::SNS::Topic", { TopicName: "academorix-infra-alerts" });
    }).not.toThrow();
  });

  it("alarms go to Better Stack's CloudWatch endpoint once filled, never to an inbox (ACA-8)", () => {
    // Before the owner fills the endpoint: the alert email (asserted above), no HTTPS subscription.
    sec.resourceCountIs("AWS::SNS::Subscription", 1);
    sec.hasResourceProperties("AWS::SecretsManager::Secret", {
      Name: "academorix/alerts/betterstack-cloudwatch-url",
      Description: Match.stringLikeRegexp("^OWNER FILLS"),
    });
    const on = synth({ "alerts.betterStack": "true" });
    const tpl = on.t(on.security);
    const subsOn = resources(tpl, "AWS::SNS::Subscription");
    expect(subsOn.map(([, r]) => r.Properties.Protocol)).toEqual(["https"]);
    // A {{resolve:secretsmanager:…}} reference, never the URL itself.
    expect(JSON.stringify(subsOn[0]![1].Properties.Endpoint)).toContain("resolve:secretsmanager");
  });

  it("AWS Config and the GuardDuty detector can be switched off by flag", () => {
    expect(() => {
      const off = synth({ "security.awsConfig": "false", "security.guardDutyDetector": "false" });
      const tpl = off.t(off.security);
      tpl.resourceCountIs("AWS::Config::ConfigurationRecorder", 0);
      tpl.resourceCountIs("AWS::GuardDuty::Detector", 0);
    }).not.toThrow();
  });
});

describe("budgets", () => {
  const b = t(app.budgets);

  it("budgets the account, every component tag and Bedrock, alerting at 50/80/100% and on forecast", () => {
    const budgets = resources(b, "AWS::Budgets::Budget");
    expect(budgets.length).toBe(1 + COMPONENTS.length + 1);
    for (const [, bud] of budgets) {
      const n = (bud.Properties.NotificationsWithSubscribers as any[]).map((x) => [
        x.Notification.NotificationType,
        x.Notification.Threshold,
      ]);
      expect(n).toEqual([
        ["ACTUAL", 50],
        ["ACTUAL", 80],
        ["ACTUAL", 100],
        ["FORECASTED", 100],
      ]);
    }
    for (const c of COMPONENTS)
      b.hasResourceProperties("AWS::Budgets::Budget", {
        Budget: Match.objectLike({ CostFilters: { TagKeyValue: [`user:component$${c}`] } }),
      });
  });

  it("has no video worker budget: the AWS GPU video stack was retired and never deployed", () => {
    expect(COMPONENTS).toEqual([
      "ops-apps",
      "security",
      "upload-scan",
      "status",
      "ci-cache",
      "log-forwarding",
    ]);
    expect(Object.keys(DEFAULT_COMPONENT_BUDGET_USD).sort()).toEqual([...COMPONENTS].sort());
    const names = resources(b, "AWS::Budgets::Budget").map(
      ([, bud]) => bud.Properties.Budget.BudgetName,
    );
    expect(names.sort()).toEqual([
      "academorix-account",
      "academorix-bedrock",
      "academorix-ci-cache",
      "academorix-log-forwarding",
      "academorix-ops-apps",
      "academorix-security",
      "academorix-status",
      "academorix-upload-scan",
    ]);
  });
});

describe("bedrock access", () => {
  const tpl = t(app.bedrock);

  it("one IAM user, no key, allowed only the tier models in eu-north-1 with a long-term API key", () => {
    tpl.resourceCountIs("AWS::IAM::User", 1);
    tpl.hasResourceProperties("AWS::IAM::User", { UserName: "academorix-bedrock" });
    const [, policy] = resources(tpl, "AWS::IAM::ManagedPolicy")[0]!;
    const st = policy.Properties.PolicyDocument.Statement as any[];
    const allow = st.filter((s) => s.Effect === "Allow");
    expect(allow.flatMap((s) => [].concat(s.Action)).sort()).toEqual([
      "bedrock-mantle:CallWithBearerToken",
      "bedrock-mantle:CreateInference",
      "bedrock:CallWithBearerToken",
      "bedrock:InvokeModel",
      "bedrock:InvokeModelWithResponseStream",
      "bedrock:ListFoundationModels",
    ]);
    expect(BEDROCK_MODEL_IDS).toEqual([
      BEDROCK_MODEL_ID,
      "moonshotai.kimi-k2.5",
      "zai.glm-4.7-flash",
      "minimax.minimax-m2.5",
    ]);
    const invoke = allow.find((s) => [].concat(s.Action).includes("bedrock:InvokeModel" as never));
    expect([...invoke.Resource].sort()).toEqual(
      BEDROCK_MODEL_IDS.map(
        (id) => `arn:aws:bedrock:${BEDROCK_REGION}::foundation-model/${id}`,
      ).sort(),
    );
    expect(invoke.Condition).toEqual({ StringEquals: { "aws:RequestedRegion": BEDROCK_REGION } });
    // The app calls the bedrock-mantle endpoint: inference on this account's projects in this
    // Region only (`project/*` until the smoke check confirms the default project's exact ARN).
    const mantle = allow.find((s) => s.Action === "bedrock-mantle:CreateInference");
    expect(mantle.Resource).toEqual(expect.any(String));
    expect(mantle.Resource).toMatch(
      new RegExp(`^arn:aws:bedrock-mantle:${BEDROCK_REGION}:\\d{12}:project/\\*$`),
    );
    expect(mantle.Condition).toEqual({ StringEquals: { "aws:RequestedRegion": BEDROCK_REGION } });
    const bearer = allow.find((s) => s.Action === "bedrock:CallWithBearerToken");
    expect(bearer.Condition).toEqual({ StringEquals: { "bedrock:bearerTokenType": "LONG_TERM" } });
    const mantleBearer = allow.find((s) => s.Action === "bedrock-mantle:CallWithBearerToken");
    expect(mantleBearer.Condition).toEqual({
      StringEquals: { "bedrock-mantle:BearerTokenType": "LONG_TERM" },
    });
    const deny = st.filter((s) => s.Effect === "Deny");
    expect(deny.length).toBe(2);
    expect(deny.find((s) => s.NotAction)?.NotAction).toContain("bedrock-mantle:CreateInference");
  });
});

describe("CI roles (bootstrap stack)", () => {
  const tpl = t(app.ci);
  const roles = Object.fromEntries(
    resources(tpl, "AWS::IAM::Role").map(([, r]) => [r.Properties.RoleName, r.Properties]),
  );

  it("trusts GitHub OIDC only: infra-platform.yml on pull requests / main for the plan role, one Environment per deploy role", () => {
    const sub = (name: string) =>
      roles[name].AssumeRolePolicyDocument.Statement[0].Condition.StringLike[
        "token.actions.githubusercontent.com:sub"
      ];
    const P = "repo:academorix@298895523/academorix-legacy@1394036842"; // the immutable subject
    expect(DEFAULT_GITHUB_SUB_PREFIX).toBe(P);
    const wf =
      "job_workflow_ref:academorix/academorix-legacy/.github/workflows/infra-platform.yml@";
    // Plan: this workflow file only, never a bare subject another workflow could present (ACA-2148).
    expect(sub("academorix-infra-plan")).toEqual([
      `${P}:pull_request:${wf}refs/pull/*/merge`,
      `${P}:ref:refs/heads/main:${wf}refs/heads/main`,
    ]);
    for (const subject of sub("academorix-infra-plan")) expect(subject).toContain(`:${wf}`);
    // Deploys: only this workflow file, from main, in the environment.
    expect(sub("academorix-infra-deploy-staging")).toEqual([
      `${P}:environment:staging:${wf}refs/heads/main`,
    ]);
    expect(sub("academorix-infra-deploy-production")).toEqual([
      `${P}:environment:production:${wf}refs/heads/main`,
    ]);
    for (const r of Object.values(roles) as { AssumeRolePolicyDocument: unknown }[]) {
      expect(JSON.stringify(r.AssumeRolePolicyDocument)).not.toContain(
        "repo:academorix/academorix-legacy",
      );
      expect(JSON.stringify(r.AssumeRolePolicyDocument)).not.toContain("figentra");
    }
    const other = synth({ githubSubPrefix: "repo:acme@1/other@2" });
    const otherRoles = resources(other.t(other.ci), "AWS::IAM::Role").map(([, r]) =>
      JSON.stringify(r.Properties.AssumeRolePolicyDocument),
    );
    expect(otherRoles.every((d) => d.includes("repo:acme@1/other@2:"))).toBe(true);
    expect(() =>
      configFromContext((k) => ({ ...BASE_CTX, githubSubPrefix: "repo:*" })[k]),
    ).toThrow();
    tpl.resourceCountIs("AWS::IAM::OIDCProvider", 1);
  });

  it("every CI role may read the Docker Hub credential's metadata (ci-context.sh registry gate), never its value", () => {
    const policies = resources(tpl, "AWS::IAM::Policy").map(([, p]) => p.Properties);
    const base = `arn:aws:secretsmanager:me-central-1:${DEFAULT_ACCOUNT}:secret:ecr-pullthroughcache/docker-hub`;
    // The name alone (a secret that doesn't exist yet) and the name plus Secrets Manager's six-character suffix.
    const arns = [base, `${base}-??????`];
    expect(dockerHubCredentialArns(DEFAULT_ACCOUNT)).toEqual(arns);
    // An IAM action pattern (`*` and `?` wildcards) that covers secretsmanager:GetSecretValue.
    const coversGetSecretValue = (pattern: string) =>
      new RegExp(
        `^${pattern
          .replace(/[.+^${}()|[\]\\]/g, "\\$&")
          .replace(/\*/g, ".*")
          .replace(/\?/g, ".")}$`,
        "i",
      ).test("secretsmanager:GetSecretValue");
    for (const role of ["Plan", "Deploystaging", "Deployproduction"]) {
      const statements = policies
        .filter((p) => JSON.stringify(p.Roles).includes(role))
        .flatMap((p) => p.PolicyDocument.Statement as any[]);
      const meta = statements.find((s) => s.Sid === "DockerHubCredentialMetadata");
      expect(meta, role).toBeDefined();
      expect(meta.Effect).toBe("Allow");
      expect([].concat(meta.Action).sort()).toEqual([
        "secretsmanager:DescribeSecret",
        "secretsmanager:ListSecretVersionIds",
      ]);
      expect([].concat(meta.Resource)).toEqual(arns);
      // No Allow statement of the role reads the credential's value: not GetSecretValue, secretsmanager:Get*,
      // secretsmanager:* or *, on the credential, on `secret:*` or on `*`.
      for (const st of statements.filter((s) => s.Effect === "Allow")) {
        const readsValue = [].concat(st.Action).map(String).some(coversGetSecretValue);
        const onCredential = [].concat(st.Resource).some((r) => {
          const res = JSON.stringify(r);
          return res === '"*"' || res.includes("secret:*") || res.includes("ecr-pullthroughcache");
        });
        expect(readsValue && onCredential, `${role} ${st.Sid ?? ""}`).toBe(false);
      }
    }
  });

  it("reuses an existing GitHub OIDC provider when given one", () => {
    expect(() => {
      const reuse = synth({
        githubOidcProviderArn: `arn:aws:iam::${DEFAULT_ACCOUNT}:oidc-provider/token.actions.githubusercontent.com`,
      });
      reuse.t(reuse.ci).resourceCountIs("AWS::IAM::OIDCProvider", 0);
    }).not.toThrow();
  });

  it("the plan role can't deploy or read data; deploy roles only assume the CDK bootstrap roles", () => {
    const policies = resources(tpl, "AWS::IAM::Policy").map(([, p]) => p.Properties);
    const planStatements = policies
      .filter((p) => JSON.stringify(p.Roles).includes("Plan"))
      .flatMap((p) => p.PolicyDocument.Statement as any[]);
    const denied = planStatements
      .filter((s) => s.Effect === "Deny")
      .flatMap((s) => [].concat(s.Action));
    for (const a of [
      "s3:GetObject*",
      "secretsmanager:GetSecretValue",
      "kms:Decrypt",
      "sts:AssumeRole",
    ])
      expect(denied).toContain(a);
    const planPolicy = JSON.stringify(planStatements);
    expect(planPolicy).not.toContain("cdk-hnb659fds");
    const deploy = JSON.stringify(
      policies.filter((p) => JSON.stringify(p.Roles).includes("Deploy")),
    );
    for (const region of ["me-central-1", "eu-west-1", "us-east-1"])
      expect(deploy).toContain(`-${region}`);
    expect(JSON.stringify(tpl.toJSON())).not.toContain("AdministratorAccess");
  });
});

describe("status page", () => {
  const raw = readFileSync(join(import.meta.dirname, "..", "..", "config", "gatus.yaml"), "utf8");

  it("checks the API, apps, website, support tools, certificates and DNS", () => {
    for (const url of [
      "https://api.academorix.com/health",
      "https://staging.api.academorix.com/health",
      "https://app.academorix.com",
      "https://auth.academorix.com",
      "https://console.academorix.com",
      "https://academorix.com",
      "https://support.academorix.com",
      "https://crm.academorix.com",
      "https://errors.academorix.com",
    ])
      expect(raw).toContain(`url: ${url}`);
    expect(raw).toContain("[CERTIFICATE_EXPIRATION] > 336h");
    expect(raw).toContain("[DNS_RCODE] == NOERROR");
    expect(raw).not.toMatch(/\$\{/); // `$NAME` only: CloudFormation would read ${…} as a substitution
  });

  it("adds Slack only when the webhook secret has a value", () => {
    const code = (y: string) =>
      y
        .split("\n")
        .filter((l) => !l.trimStart().startsWith("#"))
        .join("\n");
    const off = gatusConfig(false, raw);
    expect(code(off)).not.toContain("slack");
    expect(off).not.toContain("#SLACK-PROVIDER");
    const on = gatusConfig(true, raw);
    expect(on).toContain('webhook-url: "$SLACK_WEBHOOK_URL"');
    const email = (on.match(/- type: email/g) ?? []).length;
    expect((on.match(/- type: slack/g) ?? []).length).toBe(email);
    const slackOn = synth({ "status.slack": "true" });
    const [, td] = resources(slackOn.t(slackOn.status), "AWS::ECS::TaskDefinition")[0]!;
    const gatus = td.Properties.ContainerDefinitions.find((c: any) => c.Name === "gatus");
    expect(gatus.Secrets.map((s: any) => s.Name).sort()).toEqual([
      "SLACK_WEBHOOK_URL",
      "SMTP_PASSWORD",
    ]);
  });

  it("publishes through a tunnel sidecar with a single SQLite writer", () => {
    const [, td] = resources(t(app.status), "AWS::ECS::TaskDefinition")[0]!;
    expect((td.Properties.ContainerDefinitions as any[]).map((c) => c.Name).sort()).toEqual([
      "cloudflared",
      "config-writer",
      "gatus",
    ]);
    const [, svc] = resources(t(app.status), "AWS::ECS::Service")[0]!;
    expect(svc.Properties.DeploymentConfiguration.MaximumPercent).toBe(100);
  });
});

describe("CI cache", () => {
  const tpl = t(app.ciCache);

  it("expires artifacts after 14 days and exposes the endpoint, not the token", () => {
    expect(() => {
      tpl.hasResourceProperties("AWS::S3::Bucket", {
        LifecycleConfiguration: {
          Rules: Match.arrayWith([Match.objectLike({ ExpirationInDays: 14, Status: "Enabled" })]),
        },
      });
      tpl.hasOutput("TurboApiRead", { Value: "https://turbo-cache.academorix.com" });
      tpl.hasOutput("TurboApiWrite", { Value: "https://turbo-cache-write.academorix.com" });
      tpl.hasOutput("TurboTokenSecretNames", {});
    }).not.toThrow();
  });
});

describe("review fixes (#887)", () => {
  it("B2: the CloudTrail key lets CloudTrail encrypt for our trail only, and describe the key", () => {
    const [, key] = resources(t(app.security), "AWS::KMS::Key")[0]!;
    const st = key.Properties.KeyPolicy.Statement as any[];
    const enc = st.find((s) => s.Sid === "CloudTrailEncryptLogs");
    expect(enc.Principal).toEqual({ Service: "cloudtrail.amazonaws.com" });
    expect(enc.Action).toBe("kms:GenerateDataKey*");
    expect(enc.Condition.StringLike["kms:EncryptionContext:aws:cloudtrail:arn"]).toBe(
      `arn:aws:cloudtrail:*:${DEFAULT_ACCOUNT}:trail/*`,
    );
    expect(enc.Condition.StringEquals["aws:SourceArn"]).toBe(
      `arn:aws:cloudtrail:me-central-1:${DEFAULT_ACCOUNT}:trail/academorix-account-trail`,
    );
    const describeKey = st.find((s) => s.Sid === "CloudTrailDescribeKey");
    expect(describeKey.Action).toBe("kms:DescribeKey");
    expect(describeKey.Condition.StringEquals["aws:SourceArn"]).toContain(
      "trail/academorix-account-trail",
    );
  });

  it("H1: the Config recorder records no IAM (global) type in me-central-1", () => {
    const [, rec] = resources(t(app.security), "AWS::Config::ConfigurationRecorder")[0]!;
    const types = rec.Properties.RecordingGroup.ResourceTypes as string[];
    expect(types.length).toBeGreaterThan(0);
    expect(types.filter((x) => x.startsWith("AWS::IAM::"))).toEqual([]);
  });

  it("bootstrap flags skip account-wide services that already exist", () => {
    const off = synth({ "security.cloudTrail": "false", "security.accessAnalyzer": "false" });
    const tpl = off.t(off.security);
    expect(Object.keys(tpl.findResources("AWS::CloudTrail::Trail"))).toEqual([]);
    expect(Object.keys(tpl.findResources("AWS::AccessAnalyzer::Analyzer"))).toEqual([]);
  });

  it("M1: the plan role has no account-wide ECS read and can't read task definitions or user data", () => {
    const plan = resources(t(app.ci), "AWS::IAM::Policy")
      .filter(([, p]) => JSON.stringify(p.Properties.Roles).includes("Plan"))
      .flatMap(([, p]) => p.Properties.PolicyDocument.Statement as any[]);
    const allowed = plan.filter((s) => s.Effect === "Allow").flatMap((s) => [].concat(s.Action));
    expect(allowed.filter((a: string) => a.startsWith("ecs:")).sort()).toEqual([
      "ecs:DescribeClusters",
      "ecs:DescribeServices",
      "ecs:ListServices",
    ]);
    const ecs = plan.find((s) => [].concat(s.Action).includes("ecs:DescribeServices" as never));
    expect(JSON.stringify(ecs.Resource)).toContain("cluster/academorix-*");
    const denied = plan.filter((s) => s.Effect === "Deny").flatMap((s) => [].concat(s.Action));
    for (const a of [
      "ecs:DescribeTaskDefinition",
      "ec2:DescribeLaunchTemplateVersions",
      "ec2:DescribeInstanceAttribute",
    ])
      expect(denied).toContain(a);
  });

  it("M2: an Encore bucket's protection keeps its logical id when another bucket is added", () => {
    const one = synth({ "uploadBuckets.production": "b-care-files" });
    const two = synth({ "uploadBuckets.production": "a-care-files,b-care-files" });
    const idOf = (x: typeof one, name: string) =>
      resources(x.t(x.uploadScan.production!), "AWS::GuardDuty::MalwareProtectionPlan").find(
        ([, p]) => p.Properties.ProtectedResource.S3Bucket.BucketName === name,
      )![0];
    expect(idOf(one, "b-care-files")).toBe(idOf(two, "b-care-files"));
    expect(idOf(one, "b-care-files")).toMatch(/^EncoreUpload[0-9a-f]{10}Protection/);
  });

  it("M5: the ECR pull-through cache for Docker Hub; images go through it once its credential is filled, same digests", () => {
    const reg = t(app.registry);
    reg.resourceCountIs("AWS::ECR::PullThroughCacheRule", 1);
    const [, rule] = resources(reg, "AWS::ECR::PullThroughCacheRule")[0]!;
    expect(rule.Properties).toMatchObject({
      EcrRepositoryPrefix: "docker-hub",
      UpstreamRegistryUrl: "registry-1.docker.io",
    });
    const [, sec] = resources(reg, "AWS::SecretsManager::Secret")[0]!;
    expect(sec.Properties.Name).toBe(secretNames.dockerHub);
    expect(sec.Properties.SecretString).toBeUndefined();
    // Off: Docker Hub directly.
    const images = (x: typeof app, stack: "opsApps" | "ciCache") => {
      const s = stack === "ciCache" ? x.ciCache : x.opsApps.production!;
      return resources(x.t(s), "AWS::ECS::TaskDefinition").flatMap(([, td]) =>
        (td.Properties.ContainerDefinitions as any[]).map((c) => JSON.stringify(c.Image)),
      );
    };
    // The rule exists (credential filled) but isn't verified yet: still Docker Hub directly.
    for (const img of images(app, "opsApps")) expect(img).not.toContain("dkr.ecr");
    const on = synth({ "registry.ready": "true" });
    for (const stack of ["opsApps", "ciCache"] as const)
      for (const img of images(on, stack)) {
        expect(img).toContain(".dkr.ecr.me-central-1.amazonaws.com/docker-hub/");
        expect(img).toMatch(/@sha256:[0-9a-f]{64}"$/);
      }
    expect(images(on, "opsApps").some((i) => i.includes("docker-hub/library/postgres:17"))).toBe(
      true,
    );
    const execPolicies = JSON.stringify(
      resources(on.t(on.opsApps.production!), "AWS::IAM::Policy"),
    );
    expect(execPolicies).toContain("ecr:BatchImportUpstreamImage");
    expect(execPolicies).toContain("repository/docker-hub/*");
  });

  it("CI cache: a read-only server for pull requests and a read-write one, each with its own token", () => {
    const [, td] = resources(t(app.ciCache), "AWS::ECS::TaskDefinition")[0]!;
    const byName = Object.fromEntries(
      (td.Properties.ContainerDefinitions as any[]).map((c) => [c.Name, c]),
    );
    const env = (n: string) =>
      Object.fromEntries(byName[n].Environment.map((e: any) => [e.Name, e.Value]));
    expect(env("turbo-cache-ro")).toMatchObject({ READ_ONLY: "true", PORT: "3001" });
    expect(env("turbo-cache-rw")).toMatchObject({ READ_ONLY: "false", PORT: "3000" });
    const tokenOf = (n: string) => JSON.stringify(byName[n].Secrets);
    expect(tokenOf("turbo-cache-ro")).toContain("TurboTokenRead");
    expect(tokenOf("turbo-cache-ro")).not.toContain("TurboTokenWrite");
    expect(tokenOf("turbo-cache-rw")).toContain("TurboTokenWrite");
    const names = resources(t(app.ciCache), "AWS::SecretsManager::Secret").map(
      ([, s]) => s.Properties.Name,
    );
    expect(names).toEqual(
      expect.arrayContaining([
        secretNames.ciCache.turboTokenRead,
        secretNames.ciCache.turboTokenWrite,
      ]),
    );
  });

  it("H2: the CloudFormation execution policy denies keys, unnamed users and secret values; its users are ours", () => {
    const policy = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "..", "..", "bootstrap", "cdk-execution-policy.json"),
        "utf8",
      ),
    );
    const deny = (sid: string) => policy.Statement.find((s: any) => s.Sid === sid);
    expect(deny("NoLongLivedCredentials").Action).toContain("iam:CreateAccessKey");
    expect(deny("OnlyOurOwnSecrets").Action).toBe("secretsmanager:GetSecretValue");
    const allowedUsers = (deny("OnlyTheNamedUsers").NotResource as string[])
      .map((a) => a.split("user/")[1])
      .sort();
    const templateUsers = templates
      .flatMap((s) => resources(s.tpl, "AWS::IAM::User").map(([, u]) => u.Properties.UserName))
      .sort();
    expect(allowedUsers).toEqual(templateUsers);
    expect(allowedUsers.length).toBe(3);
    // CloudFormation's handlers read a secret's value to create the pull-through rule, to resolve the
    // database and cache logins, and on ANY later update of a secret (description, tags). So every
    // secret these stacks own must be readable by the execution role, and nothing else is.
    expect(deny("OnlyOurOwnSecrets").NotResource).toEqual([
      "arn:aws:secretsmanager:*:ACCOUNT_ID:secret:academorix/*",
      "arn:aws:secretsmanager:me-central-1:ACCOUNT_ID:secret:ecr-pullthroughcache/docker-hub-*",
    ]);
    const secretNamesInTemplates = templates.flatMap((s) =>
      resources(s.tpl, "AWS::SecretsManager::Secret").map(([, x]) => x.Properties.Name as string),
    );
    expect(secretNamesInTemplates.length).toBeGreaterThan(20);
    for (const n of secretNamesInTemplates)
      expect(n.startsWith("academorix/") || n === "ecr-pullthroughcache/docker-hub", n).toBe(true);
    expect(secretNames.dockerHub).toBe("ecr-pullthroughcache/docker-hub");
    expect(app.registry.region).toBe("me-central-1");
  });

  it("lows: Twenty has its APP_SECRET, Chatwoot rate-limits sign-in, db-init keeps the password out of the log", () => {
    const tds = resources(t(app.opsApps.production!), "AWS::ECS::TaskDefinition");
    const twenty = tds.find(([id]) => id.startsWith("twentyserver"))![1];
    const tw = (twenty.Properties.ContainerDefinitions as any[]).find((c) => c.Name === "twenty");
    expect(tw.Secrets.map((x: any) => x.Name)).toContain("APP_SECRET");
    const chat = tds.find(([id]) => id.startsWith("chatwootweb"))![1];
    const cw = (chat.Properties.ContainerDefinitions as any[]).find((c) => c.Name === "chatwoot");
    expect(cw.Environment).toContainEqual({ Name: "ENABLE_RACK_ATTACK", Value: "true" });
    expect(DB_INIT_SCRIPT).toContain("SET log_statement = 'none';");
    expect(DB_INIT_SCRIPT).toContain("SET log_min_error_statement = 'panic';");
    expect(DB_INIT_SCRIPT.indexOf("log_statement")).toBeLessThan(
      DB_INIT_SCRIPT.indexOf("LOGIN PASSWORD"),
    );
  });
});

describe("permissions boundary and the CloudFormation execution policy (#887 re-review)", () => {
  const BOUNDARY = "academorix-cdk-boundary";
  const load = (f: string) =>
    JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "bootstrap", f), "utf8")) as {
      Statement: any[];
    };
  const exec = load("cdk-execution-policy.json");
  const boundary = load("permissions-boundary.json");
  const sid = (p: { Statement: any[] }, id: string) => p.Statement.find((s) => s.Sid === id);

  it("every role and user every stack creates carries the boundary (custom-resource Lambdas included)", () => {
    let roles = 0;
    for (const s of templates)
      for (const type of ["AWS::IAM::Role", "AWS::IAM::User"])
        for (const [id, r] of resources(s.tpl, type)) {
          if (type === "AWS::IAM::Role") roles++;
          expect(JSON.stringify(r.Properties.PermissionsBoundary), `${s.name}/${id}`).toContain(
            `:policy/${BOUNDARY}`,
          );
        }
    expect(roles).toBeGreaterThan(40);
    // The custom-resource providers specifically (Budgets' AwsCustomResource, the VPC default-SG one).
    const lambdaRoles = templates.flatMap((s) =>
      resources(s.tpl, "AWS::IAM::Role").filter(([, r]) =>
        JSON.stringify(r.Properties.AssumeRolePolicyDocument).includes("lambda.amazonaws.com"),
      ),
    );
    expect(lambdaRoles.length).toBeGreaterThan(2);
    for (const [id, r] of lambdaRoles)
      expect(JSON.stringify(r.Properties.PermissionsBoundary), id).toContain(BOUNDARY);
  });

  it("the boundary carries the same denies: no credentials, named users only, only our secrets, no account changes", () => {
    expect(sid(boundary, "WhatTheRolePolicyGrants")).toMatchObject({
      Effect: "Allow",
      Action: "*",
    });
    expect(sid(boundary, "NoLongLivedCredentials").Action).toEqual(
      expect.arrayContaining([
        "iam:CreateAccessKey",
        "iam:CreateLoginProfile",
        "iam:CreateServiceSpecificCredential",
      ]),
    );
    expect(sid(boundary, "OnlyTheNamedUsers").NotResource).toEqual(
      sid(exec, "OnlyTheNamedUsers").NotResource,
    );
    expect(sid(boundary, "OnlyOurOwnSecrets")).toMatchObject({
      Effect: "Deny",
      Action: "secretsmanager:GetSecretValue",
      NotResource: ["arn:aws:secretsmanager:*:ACCOUNT_ID:secret:academorix/*"],
    });
    // Mutating Organizations / account / billing calls only: the handlers' read calls stay allowed.
    for (const p of [exec, boundary]) {
      const actions = sid(p, "NoAccountOrOrganizationChanges").Action as string[];
      expect(actions).toEqual(
        expect.arrayContaining(["organizations:Create*", "organizations:Leave*", "account:Put*"]),
      );
      for (const a of actions) expect(a, a).not.toMatch(/:(\*|Describe\*|List\*|Get\*)$/);
    }
  });

  it("CloudFormation may create roles / users and attach policies only with the boundary, and can't remove it", () => {
    for (const p of [exec, boundary]) {
      const s = sid(p, "NewRolesAndUsersCarryThisBoundary");
      expect(s.Effect).toBe("Deny");
      expect(s.Action).toEqual(
        expect.arrayContaining([
          "iam:CreateRole",
          "iam:PutRolePolicy",
          "iam:AttachRolePolicy",
          "iam:CreateUser",
        ]),
      );
      expect(s.Condition).toEqual({
        StringNotEquals: {
          "iam:PermissionsBoundary": `arn:aws:iam::ACCOUNT_ID:policy/${BOUNDARY}`,
        },
      });
      expect(sid(p, "NoRemovingABoundary")).toEqual({
        Sid: "NoRemovingABoundary",
        Effect: "Deny",
        Action: ["iam:DeleteRolePermissionsBoundary", "iam:DeleteUserPermissionsBoundary"],
        Resource: "*",
      });
    }
  });

  const OURS = [
    "arn:aws:iam::ACCOUNT_ID:role/Academorix*",
    "arn:aws:iam::ACCOUNT_ID:role/academorix-*",
  ];

  it("B1: only our own roles can be re-trusted (an existing unbounded role can't be made to trust a bounded one)", () => {
    for (const p of [exec, boundary])
      expect(sid(p, "RetrustOnlyOurRoles")).toEqual({
        Sid: "RetrustOnlyOurRoles",
        Effect: "Deny",
        Action: "iam:UpdateAssumeRolePolicy",
        NotResource: OURS,
      });
  });

  it("B1: only our own roles and the CDK deploy / file-publishing roles can be assumed", () => {
    for (const p of [exec, boundary])
      expect(sid(p, "AssumeOnlyOurRolesAndTheCdkDeployRoles")).toEqual({
        Sid: "AssumeOnlyOurRolesAndTheCdkDeployRoles",
        Effect: "Deny",
        Action: "sts:AssumeRole",
        NotResource: [
          "arn:aws:iam::ACCOUNT_ID:role/cdk-hnb659fds-deploy-role-*",
          "arn:aws:iam::ACCOUNT_ID:role/cdk-hnb659fds-file-publishing-role-*",
          ...OURS,
        ],
      });
  });

  it("B1: no managed policy can be re-versioned or deleted except the one the stacks own", () => {
    for (const p of [exec, boundary])
      expect(sid(p, "NoRewritingManagedPolicies")).toEqual({
        Sid: "NoRewritingManagedPolicies",
        Effect: "Deny",
        Action: [
          "iam:CreatePolicyVersion",
          "iam:DeletePolicy",
          "iam:DeletePolicyVersion",
          "iam:SetDefaultPolicyVersion",
        ],
        NotResource: ["arn:aws:iam::ACCOUNT_ID:policy/academorix-bedrock-glm"],
      });
    // The exception is exactly the customer-managed policies the stacks create (a new one must be added
    // to both policy files, or CloudFormation can't update it).
    const managed = templates.flatMap((s) =>
      resources(s.tpl, "AWS::IAM::ManagedPolicy").map(([, m]) => m.Properties.ManagedPolicyName),
    );
    expect(managed).toEqual(["academorix-bedrock-glm"]);
  });

  it("B1: nothing in the stacks relies on a role-to-role assume the boundary would refuse", () => {
    // Service principals assuming task / Lambda / Backup roles aren't affected by an identity deny;
    // a role in our templates that is ALLOWED sts:AssumeRole would be. Only the CI deploy roles are,
    // and only to the CDK deploy and file-publishing roles of the three regions.
    const assumeGrants = templates.flatMap((s) =>
      [
        ...resources(s.tpl, "AWS::IAM::Policy"),
        ...resources(s.tpl, "AWS::IAM::ManagedPolicy"),
      ].flatMap(([id, p]) =>
        (p.Properties.PolicyDocument.Statement as any[])
          .filter(
            (st) => st.Effect === "Allow" && JSON.stringify(st.Action).includes("sts:AssumeRole"),
          )
          .map((st) => ({
            where: `${s.name}/${id}`,
            resources: [].concat(st.Resource) as unknown[],
          })),
      ),
    );
    expect(assumeGrants.map((g) => g.where.split("/")[0])).toEqual([
      "AcademorixInfraCi",
      "AcademorixInfraCi",
    ]);
    for (const g of assumeGrants) {
      expect(g.resources.length).toBe(6); // 3 regions × (deploy, file-publishing)
      for (const r of g.resources)
        expect(JSON.stringify(r)).toMatch(
          /role\/cdk-hnb659fds-(deploy-role|file-publishing-role)-393764321955-(me-central-1|eu-west-1|us-east-1)/,
        );
    }
    // Inline role policies (Policies on the role itself) hold none either.
    for (const s of templates)
      for (const [id, r] of resources(s.tpl, "AWS::IAM::Role"))
        expect(JSON.stringify(r.Properties.Policies ?? []), `${s.name}/${id}`).not.toContain(
          "sts:AssumeRole",
        );
    // Low (c): never the lookup role (ReadOnlyAccess) or a wildcard over the bootstrap roles.
    const ci = JSON.stringify(t(app.ci).toJSON());
    expect(ci).not.toContain("lookup-role");
    expect(ci).not.toContain("cdk-hnb659fds-*");
  });

  it("the CDK bootstrap roles can't be edited, and only our roles can be passed", () => {
    const cdk = sid(exec, "NoTouchingTheCdkBootstrapRoles");
    expect(cdk.Resource).toBe("arn:aws:iam::ACCOUNT_ID:role/cdk-hnb659fds-*");
    expect(cdk.Action).toEqual(
      expect.arrayContaining([
        "iam:AttachRolePolicy",
        "iam:DetachRolePolicy",
        "iam:PutRolePolicy",
        "iam:DeleteRolePolicy",
        "iam:UpdateAssumeRolePolicy",
      ]),
    );
    const pass = sid(exec, "PassOnlyOurRoles");
    expect(pass).toMatchObject({ Effect: "Deny", Action: "iam:PassRole" });
    // Every role the stacks name falls inside the passable set; unnamed roles get "<StackName>-…" names,
    // and every stack name starts with "Academorix".
    for (const s of templates) {
      expect(s.name.startsWith("Academorix")).toBe(true);
      for (const [id, r] of resources(s.tpl, "AWS::IAM::Role").filter(
        ([, res]) => res.Properties.RoleName,
      ))
        expect(r.Properties.RoleName as string, `${s.name}/${id}`).toMatch(/^academorix-/);
    }
    expect(pass.NotResource).toEqual([
      "arn:aws:iam::ACCOUNT_ID:role/Academorix*",
      "arn:aws:iam::ACCOUNT_ID:role/academorix-*",
    ]);
  });

  it("cdk.json sets the boundary for every CDK-made role", () => {
    const cdkJson = JSON.parse(
      readFileSync(join(import.meta.dirname, "..", "..", "cdk.json"), "utf8"),
    );
    expect(cdkJson.context["@aws-cdk/core:permissionsBoundary"]).toEqual({ name: BOUNDARY });
  });
});

describe("ECR repository creation template (#887 re-review blocker)", () => {
  it("a template that tags or encrypts with KMS always names a role ECR can assume, scoped to docker-hub/*", () => {
    const seen = templates.flatMap((s) =>
      resources(s.tpl, "AWS::ECR::RepositoryCreationTemplate").map(([id, found]) => ({
        label: `${s.name}/${id}`,
        found,
      })),
    );
    const needingRole = seen.filter(
      ({ found }) =>
        (found.Properties.ResourceTags?.length ?? 0) > 0 ||
        found.Properties.EncryptionConfiguration?.EncryptionType === "KMS",
    );
    for (const { label, found } of needingRole)
      expect(found.Properties.CustomRoleArn, label).toBeDefined();
    expect(seen.length).toBe(1);
    // Before the owner fills the Docker Hub credential there is no rule, template or role: only the secret.
    const bare = synth();
    const bareReg = bare.t(bare.registry);
    expect(Object.keys(bareReg.findResources("AWS::ECR::PullThroughCacheRule"))).toEqual([]);
    expect(Object.keys(bareReg.findResources("AWS::ECR::RepositoryCreationTemplate"))).toEqual([]);
    expect(Object.keys(bareReg.findResources("AWS::IAM::Role"))).toEqual([]);
    expect(resources(bareReg, "AWS::SecretsManager::Secret").length).toBe(1);
    const reg = t(app.registry);
    const [roleId, role] = resources(reg, "AWS::IAM::Role").find(([, r]) =>
      JSON.stringify(r.Properties.AssumeRolePolicyDocument).includes("ecr.amazonaws.com"),
    )!;
    const [, tpl] = resources(reg, "AWS::ECR::RepositoryCreationTemplate")[0]!;
    expect(JSON.stringify(tpl.Properties.CustomRoleArn)).toContain(roleId);
    // AWS's documented trust for this role: the ECR service principal and nothing else (a condition
    // ECR doesn't satisfy would fail the first pull through the cache).
    expect(role.Properties.AssumeRolePolicyDocument.Statement).toEqual([
      { Action: "sts:AssumeRole", Effect: "Allow", Principal: { Service: "ecr.amazonaws.com" } },
    ]);
    const [, policy] = resources(reg, "AWS::IAM::Policy").find(([, p]) =>
      JSON.stringify(p.Properties.Roles).includes(roleId),
    )!;
    const st = policy.Properties.PolicyDocument.Statement as any[];
    expect(st.flatMap((x) => [].concat(x.Action)).sort()).toEqual([
      "ecr:CreateRepository",
      "ecr:PutLifecyclePolicy",
      "ecr:TagResource",
    ]);
    expect(JSON.stringify(st[0].Resource)).toContain(":repository/docker-hub/*");
  });
});
