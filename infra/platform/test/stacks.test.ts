import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { Match } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";

import {
  BEDROCK_MODEL_ID,
  BEDROCK_REGION,
  bucketNames,
  COMPONENTS,
  configFromContext,
  DEFAULT_ACCOUNT,
  ENCORE_ENV,
  ENCORE_NON_UPLOAD_BUCKETS,
  ENCORE_UPLOAD_BUCKETS,
  ownerFilledSecrets,
  scanUserName,
  secretNames,
} from "../src/config.ts";
import { IMAGES } from "../src/constructs/images.ts";
import { DB_INIT_SCRIPT } from "../src/ops-apps-stack.ts";
import { gatusConfig } from "../src/status-stack.ts";
import { allResources, BASE_CTX, resources, synth } from "./helpers.ts";

/*
 * Template assertions for the platform stacks (ADR 0044): region pins, no public ingress,
 * encryption everywhere, deletion protection in production, no secret value in any template,
 * GuardDuty on every discovered upload bucket, pinned images, least-privilege IAM.
 */

const app = synth({ "ops.production.run": "true", "status.run": "true", "ciCache.run": "true" });
const { t } = app;
const templates = app.all.map((s) => ({ name: s.stackName, stack: s, tpl: t(s) }));
const json = (s: (typeof templates)[number]) => JSON.stringify(s.tpl.toJSON());
const repoRoot = join(import.meta.dirname, "..", "..", "..");

describe("region pins", () => {
  it("pins every stack to the KS account and the decided region", () => {
    const expected: Record<string, string> = {
      AcademorixInfraCi: "me-central-1",
      AcademorixSecurity: "me-central-1",
      AcademorixBudgets: "us-east-1",
      AcademorixBedrockAccess: "me-central-1",
      AcademorixStatus: "eu-west-1",
      AcademorixCiCache: "me-central-1",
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
      expect(services.length).toBe(7);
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

  it("the CI cache server listens on localhost only (cloudflared is its only client)", () => {
    const [, td] = resources(t(app.ciCache), "AWS::ECS::TaskDefinition")[0]!;
    const server = td.Properties.ContainerDefinitions.find((c: any) => c.Name === "turbo-cache");
    expect(server.PortMappings).toBeUndefined();
    expect(server.Environment).toContainEqual({ Name: "HOST", Value: "127.0.0.1" });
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
    for (const s of templates)
      for (const [id, b] of resources(s.tpl, "AWS::S3::Bucket")) {
        if (id.startsWith("AccessLogs")) {
          expect(
            b.Properties.BucketEncryption.ServerSideEncryptionConfiguration[0]
              .ServerSideEncryptionByDefault.SSEAlgorithm,
          ).toBe("AES256");
          continue;
        }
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
      for (const [id, sec] of resources(s.tpl, "AWS::SecretsManager::Secret"))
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

  it("production: deletion protection, snapshot on delete, Multi-AZ, 14-day backups", () => {
    const [, db] = resources(prod, "AWS::RDS::DBInstance")[0]!;
    expect(db.Properties.DeletionProtection).toBe(true);
    expect(db.DeletionPolicy).toBe("Snapshot");
    expect(db.Properties.MultiAZ).toBe(true);
    expect(db.Properties.BackupRetentionPeriod).toBe(14);
    expect(db.Properties.DBSubnetGroupName).toBeDefined();
    const [, cache] = resources(prod, "AWS::ElastiCache::ReplicationGroup")[0]!;
    expect(cache.Properties.NumCacheClusters).toBe(2);
    expect(cache.Properties.AutomaticFailoverEnabled).toBe(true);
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

  it("Multi-AZ follows the context flag", () => {
    const off = synth({ "ops.production.multiAz": "false" });
    const [, db] = resources(off.t(off.opsData.production!), "AWS::RDS::DBInstance")[0]!;
    expect(db.Properties.MultiAZ).toBe(false);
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
    for (const s of templates)
      for (const [id, out] of Object.entries(
        (s.tpl.toJSON().Outputs ?? {}) as Record<string, any>,
      )) {
        const v = JSON.stringify(out.Value);
        expect(v, `${s.name} output ${id}`).not.toMatch(/resolve:secretsmanager|SecretString/);
        // A secret may cross stacks by ARN (Ref), never by value.
        if (/Secret|Password|Token|Key/.test(id))
          expect(v, id).toMatch(
            /^\{"Ref":"[A-Za-z0-9]+"\}$|^\{"Fn::GetAtt":\["[A-Za-z0-9]+","Arn"\]\}$|^"academorix\/[a-z0-9/-]+"$/,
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
    expect(withUrls.length).toBe(4); // twenty server + worker, glitchtip web + worker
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
    expect(names.has(secretNames.ciCache.turboToken)).toBe(true);
  });
});

describe("upload malware scanning", () => {
  const scanTs = readFileSync(join(repoRoot, "services/platform/files/scan.ts"), "utf8");

  for (const stage of ["staging", "production"] as const) {
    const tpl = t(app.uploadScan[stage]!);
    const discovered = BASE_CTX[`uploadBuckets.${stage}`]!.split(",");

    it(`${stage}: the scan-staging bucket matches the app's SCAN_BUCKET_BY_ENV_NAME`, () => {
      const name = bucketNames.scanStaging(stage);
      expect(scanTs).toContain(
        `"${ENCORE_ENV[stage]}": { bucket: "${name}", region: "me-central-1" }`,
      );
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
      // The app reads this tag (services/platform/files/scan.ts).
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

  it("run=false keeps every service at zero; run=true starts them (two tunnel connectors in production)", () => {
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
      "glitchtip-worker": 1,
      cloudflared: 2,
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
});

describe("bedrock access", () => {
  const tpl = t(app.bedrock);

  it("one IAM user, no key, allowed only GLM-5 in eu-north-1 with a long-term API key", () => {
    tpl.resourceCountIs("AWS::IAM::User", 1);
    tpl.hasResourceProperties("AWS::IAM::User", { UserName: "academorix-bedrock" });
    const [, policy] = resources(tpl, "AWS::IAM::ManagedPolicy")[0]!;
    const st = policy.Properties.PolicyDocument.Statement as any[];
    const allow = st.filter((s) => s.Effect === "Allow");
    expect(allow.flatMap((s) => [].concat(s.Action)).sort()).toEqual([
      "bedrock:CallWithBearerToken",
      "bedrock:InvokeModel",
      "bedrock:InvokeModelWithResponseStream",
      "bedrock:ListFoundationModels",
    ]);
    const invoke = allow.find((s) => [].concat(s.Action).includes("bedrock:InvokeModel" as never));
    expect(invoke.Resource).toBe(
      `arn:aws:bedrock:${BEDROCK_REGION}::foundation-model/${BEDROCK_MODEL_ID}`,
    );
    expect(invoke.Condition).toEqual({ StringEquals: { "aws:RequestedRegion": BEDROCK_REGION } });
    const bearer = allow.find((s) => s.Action === "bedrock:CallWithBearerToken");
    expect(bearer.Condition).toEqual({ StringEquals: { "bedrock:bearerTokenType": "LONG_TERM" } });
    expect(st.filter((s) => s.Effect === "Deny").length).toBe(2);
  });
});

describe("CI roles (bootstrap stack)", () => {
  const tpl = t(app.ci);
  const roles = Object.fromEntries(
    resources(tpl, "AWS::IAM::Role").map(([, r]) => [r.Properties.RoleName, r.Properties]),
  );

  it("trusts GitHub OIDC only: pull requests / main for the plan role, one Environment per deploy role", () => {
    const sub = (name: string) =>
      roles[name].AssumeRolePolicyDocument.Statement[0].Condition.StringLike[
        "token.actions.githubusercontent.com:sub"
      ];
    expect(sub("academorix-infra-plan")).toEqual([
      "repo:figentra/academorix-legacy:pull_request",
      "repo:figentra/academorix-legacy:ref:refs/heads/main",
    ]);
    expect(sub("academorix-infra-deploy-staging")).toEqual([
      "repo:figentra/academorix-legacy:environment:staging",
    ]);
    expect(sub("academorix-infra-deploy-production")).toEqual([
      "repo:figentra/academorix-legacy:environment:production",
    ]);
    tpl.resourceCountIs("AWS::IAM::OIDCProvider", 1);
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
  const raw = readFileSync(join(import.meta.dirname, "..", "config", "gatus.yaml"), "utf8");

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
      tpl.hasOutput("TurboApi", { Value: "https://turbo-cache.academorix.com" });
      tpl.hasOutput("TurboTokenSecretName", {});
    }).not.toThrow();
  });
});
