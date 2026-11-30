import { Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as iam from "aws-cdk-lib/aws-iam";
import type * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as servicediscovery from "aws-cdk-lib/aws-servicediscovery";
import type { Construct } from "constructs";

import { opsHostnames, UAE_REGION, type OpsStageConfig } from "./config.ts";
import { addCloudflared, logGroup, stackKey, tagAll } from "./constructs/common.ts";
import { allowPullThrough, image } from "./constructs/images.ts";
import { CACHE_DB, type OpsApp, type OpsDataStack } from "./ops-data-stack.ts";

/*
 * The compute half of the ops apps (ADR 0044 §3): ECS Fargate (ARM64), private subnets, no public
 * address, no load balancer, no inbound port from outside the VPC.
 *
 *   Cloudflare edge ──(outbound tunnel)── cloudflared tasks ──► <app>.ops-<stage>.internal (Cloud Map)
 *
 * - Twenty (crm.academorix.com): server (the image's entrypoint migrates) + worker.
 * - GlitchTip (errors.academorix.com): one all-in-one task (lean, the default) or web + worker.
 * - cloudflared: the tunnel connector (one task, or `ops.<stage>.tunnelReplicas`); public hostnames
 *   → origins are set on the tunnel in Cloudflare (runbook §5). Its only security group is the
 *   tunnel's: it reaches the apps' ports and the internet, never the database or cache.
 *
 * Images come through the ECR pull-through cache (AcademorixRegistry) once the owner has verified
 * it (`registry.ready`), with the same pinned digests.
 *
 * Each app's web task starts with `db-init` (psql, idempotent, under an advisory lock): it creates the
 * app's role and database on the shared instance with the generated password and the extensions
 * the app needs, then exits; the app container starts only once it succeeded.
 *
 * Secrets reach containers only through ECS `secrets` (Secrets Manager ARNs in the template, values
 * resolved by the agent at start). Where an app wants a URL with a password in it, the container's
 * shell builds it from those variables at start; nothing secret is in the task definition.
 *
 * `run=false` keeps every service at zero tasks. The workflow flips it only once the owner has
 * filled the tunnel token and SMTP key AND set `/academorix/infra/<stage>/access-ready` (Cloudflare
 * Access protects the admin hosts): Twenty hands its first admin to whoever arrives first.
 *
 * Support is not here: the self-hosted desk was withdrawn (owner, 29 Nov 2026; ACA-2838) and support
 * runs on Zoho Desk (ADR 0044 addendum).
 */

export interface OpsAppsStackProps extends StackProps {
  config: OpsStageConfig;
  data: OpsDataStack;
}

const PORT: Record<OpsApp, number> = { twenty: 3000, glitchtip: 8000 };

/** psql: create the app's role and database once (idempotent, serialised by an advisory lock). */
export const DB_INIT_SCRIPT = [
  "set -eu",
  "export PGPORT=5432 PGDATABASE=ops PGSSLMODE=require PGCONNECT_TIMEOUT=10",
  'psql -v ON_ERROR_STOP=1 -v app="$APP" -v pw="$APP_DB_PASSWORD" <<\'SQL\'',
  // Keep the password out of the server log for this session, even if a statement fails (best
  // effort: a setting this role may not change is skipped, never fatal).
  "\\set ON_ERROR_STOP 0",
  "SET log_statement = 'none';",
  "SET log_min_duration_statement = -1;",
  "SET log_min_error_statement = 'panic';",
  "\\set ON_ERROR_STOP 1",
  "SELECT pg_advisory_lock(727001);",
  "SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'app', :'pw') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app') \\gexec",
  "SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', :'app', :'pw') \\gexec",
  "SELECT format('GRANT %I TO %I WITH INHERIT FALSE, SET TRUE', :'app', current_user) \\gexec",
  "SELECT format('CREATE DATABASE %I OWNER %I', :'app', :'app') WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'app') \\gexec",
  "SELECT pg_advisory_unlock(727001);",
  "SQL",
  'psql -v ON_ERROR_STOP=1 -d "$APP" -v app="$APP" -v exts="$APP_EXTENSIONS" <<\'SQL\'',
  "SELECT format('CREATE EXTENSION IF NOT EXISTS %I', e) FROM unnest(string_to_array(:'exts', ',')) AS e WHERE e <> '' \\gexec",
  "SELECT format('ALTER SCHEMA public OWNER TO %I', :'app') \\gexec",
  "SQL",
  'echo "db-init: $APP ready"',
].join("\n");

const EXTENSIONS: Record<OpsApp, string> = {
  twenty: "uuid-ossp,unaccent,pg_trgm",
  glitchtip: "",
};

export class OpsAppsStack extends Stack {
  readonly services: Record<string, ecs.FargateService> = {};

  constructor(scope: Construct, id: string, props: OpsAppsStackProps) {
    super(scope, id, props);
    const { config: c, data: d } = props;
    tagAll(this, "ops-apps", c.stage);
    const hosts = opsHostnames(c.stage);
    const running = (n: number) => (c.run ? n : 0);

    // Data-stack resources are used by ARN only, with explicit statements on this stack's roles:
    // a grant on the data stack's key, secrets or buckets would edit their policies and tie the two
    // stacks into a cycle.
    const imported = new Map<string, secretsmanager.ISecret>();
    const secret = (src: secretsmanager.ISecret, field?: string) => {
      const importedId = `Imported${src.node.id}`;
      let s = imported.get(importedId);
      if (!s) {
        s = secretsmanager.Secret.fromSecretCompleteArn(this, importedId, src.secretArn);
        imported.set(importedId, s);
      }
      return ecs.Secret.fromSecretsManager(s, field);
    };
    const s = d.appSecrets;
    const keyUse = (role: iam.IRole, actions: string[]) =>
      role.addToPrincipalPolicy(new iam.PolicyStatement({ actions, resources: [d.key.keyArn] }));
    // Exec sessions and this stack's logs use a key of its own.
    const key = stackKey(this, "Key", `academorix-ops-apps-${c.stage}`, false);

    const execLogs = logGroup(
      this,
      "ExecLogs",
      `/academorix/ops/${c.stage}/exec`,
      c.logRetentionDays,
      key,
      false,
    );
    const cluster = new ecs.Cluster(this, "Cluster", {
      clusterName: `academorix-ops-${c.stage}`,
      vpc: d.vpc,
      containerInsightsV2: c.containerInsights
        ? ecs.ContainerInsights.ENABLED
        : ecs.ContainerInsights.DISABLED,
      executeCommandConfiguration: {
        kmsKey: key,
        logging: ecs.ExecuteCommandLogging.OVERRIDE,
        logConfiguration: { cloudWatchLogGroup: execLogs, cloudWatchEncryptionEnabled: true },
      },
    });
    const namespace = new servicediscovery.PrivateDnsNamespace(this, "Namespace", {
      name: `ops-${c.stage}.internal`,
      vpc: d.vpc,
      description: "Academorix ops apps (cloudflared origins)",
    });

    const tunnelSg = new ec2.SecurityGroup(this, "TunnelSg", {
      vpc: d.vpc,
      description: "Academorix ops cloudflared: no inbound; outbound to Cloudflare and the apps",
      allowAllOutbound: true,
    });

    const logsFor = (app: string) =>
      logGroup(
        this,
        `${app}Logs`,
        `/academorix/ops/${c.stage}/${app}`,
        c.logRetentionDays,
        key,
        false,
      );

    const taskDef = (name: string, cpu: number, memoryLimitMiB: number) => {
      const t = new ecs.FargateTaskDefinition(this, `${name}Task`, {
        family: `academorix-ops-${c.stage}-${name}`,
        cpu,
        memoryLimitMiB,
        runtimePlatform: {
          cpuArchitecture: ecs.CpuArchitecture.ARM64,
          operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
        },
      });
      // The execution role resolves secrets encrypted with the data stack's key.
      keyUse(t.obtainExecutionRole(), ["kms:Decrypt"]);
      allowPullThrough(t.obtainExecutionRole(), c.useRegistry);
      return t;
    };

    const service = (
      name: string,
      task: ecs.FargateTaskDefinition,
      desired: number,
      opts: { sg?: ec2.SecurityGroup; dns?: string; dataClient?: boolean } = {},
    ) => {
      const svc = new ecs.FargateService(this, `${name}Service`, {
        serviceName: name,
        cluster,
        taskDefinition: task,
        desiredCount: running(desired),
        assignPublicIp: false,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        // Database / cache access (clientSg) only for the apps themselves.
        securityGroups: [
          ...(opts.dataClient === false ? [] : [d.clientSg]),
          ...(opts.sg ? [opts.sg] : []),
        ],
        circuitBreaker: { enable: true, rollback: true },
        minHealthyPercent: 100,
        maxHealthyPercent: 200,
        enableExecuteCommand: true,
        propagateTags: ecs.PropagatedTagSource.SERVICE,
        platformVersion: ecs.FargatePlatformVersion.LATEST,
        ...(opts.dns
          ? {
              cloudMapOptions: {
                name: opts.dns,
                cloudMapNamespace: namespace,
                dnsRecordType: servicediscovery.DnsRecordType.A,
                dnsTtl: Duration.seconds(10),
              },
            }
          : {}),
      });
      this.services[name] = svc;
      return svc;
    };

    const appSg = (app: OpsApp) => {
      const sg = new ec2.SecurityGroup(this, `${app}Sg`, {
        vpc: d.vpc,
        description: `Academorix ops ${app}: its port from cloudflared only`,
        allowAllOutbound: true,
      });
      sg.addIngressRule(tunnelSg, ec2.Port.tcp(PORT[app]), "cloudflared");
      return sg;
    };

    const dbInit = (task: ecs.FargateTaskDefinition, app: OpsApp, log: logs.ILogGroup) =>
      task.addContainer("db-init", {
        image: image(this, "postgres", c.useRegistry),
        essential: false,
        entryPoint: ["sh", "-c"],
        command: [DB_INIT_SCRIPT],
        environment: { APP: app, APP_EXTENSIONS: EXTENSIONS[app] },
        secrets: {
          PGHOST: secret(d.dbMasterSecret, "host"),
          PGUSER: secret(d.dbMasterSecret, "username"),
          PGPASSWORD: secret(d.dbMasterSecret, "password"),
          APP_DB_PASSWORD: secret(s.dbPassword[app]),
        },
        logging: ecs.LogDrivers.awsLogs({ logGroup: log, streamPrefix: "db-init" }),
      });

    /** Read/write the app's own bucket, nothing else. */
    const bucketAccess = (task: ecs.FargateTaskDefinition, app: OpsApp) => {
      s3.Bucket.fromBucketArn(
        this,
        `${task.node.id}${app}Bucket`,
        d.buckets[app].bucketArn,
      ).grantReadWrite(task.taskRole);
      keyUse(task.taskRole, [
        "kms:Decrypt",
        "kms:Encrypt",
        "kms:GenerateDataKey*",
        "kms:ReEncrypt*",
      ]);
    };

    const dbHost = secret(d.dbMasterSecret, "host");
    const workerMiB = c.workerSize === "small" ? 1024 : 2048;
    const smtp = { host: "smtp.resend.com", port: "587", user: "resend" };

    // --- Twenty --------------------------------------------------------------------------------
    {
      const log = logsFor("twenty");
      const env = {
        NODE_PORT: String(PORT.twenty),
        SERVER_URL: `https://${hosts.twenty}`,
        REDIS_ADDR: d.cacheHost,
        PG_SSL_ALLOW_SELF_SIGNED: "true", // TLS on, chain not pinned (RDS CA not in the image)
        STORAGE_TYPE: "s3",
        STORAGE_S3_REGION: UAE_REGION,
        STORAGE_S3_NAME: d.buckets.twenty.bucketName,
        EMAIL_DRIVER: "smtp",
        EMAIL_SMTP_HOST: smtp.host,
        EMAIL_SMTP_PORT: smtp.port,
        EMAIL_SMTP_USER: smtp.user,
        EMAIL_FROM_ADDRESS: "crm@academorix.com",
        EMAIL_FROM_NAME: "Academorix CRM",
        TELEMETRY_ENABLED: "false",
        IS_MULTIWORKSPACE_ENABLED: "false",
      };
      const secrets = {
        PG_HOST: dbHost,
        TWENTY_DB_PASSWORD: secret(s.dbPassword.twenty),
        REDIS_PASSWORD: secret(d.cacheAuth),
        ENCRYPTION_KEY: secret(s.twentyEncryptionKey),
        APP_SECRET: secret(s.twentyAppSecret),
        EMAIL_SMTP_PASSWORD: secret(s.smtpPassword),
      };
      // Twenty reads one URL per store; the shell builds them from the injected secrets.
      const urls = [
        'export PG_DATABASE_URL="postgres://twenty:$TWENTY_DB_PASSWORD@$PG_HOST:5432/twenty"',
        `export REDIS_URL="rediss://:$REDIS_PASSWORD@$REDIS_ADDR:6379/${CACHE_DB.twenty}"`,
      ].join(" && ");

      const server = taskDef("twenty-server", 1024, 2048);
      const init = dbInit(server, "twenty", log);
      const main = server.addContainer("twenty", {
        image: image(this, "twenty", c.useRegistry),
        entryPoint: ["sh", "-c"],
        command: [`${urls} && exec /app/entrypoint.sh node dist/main`],
        environment: env,
        secrets,
        portMappings: [{ containerPort: PORT.twenty }],
        healthCheck: {
          command: ["CMD-SHELL", "curl --fail --silent http://127.0.0.1:3000/healthz || exit 1"],
          startPeriod: Duration.seconds(300),
          interval: Duration.seconds(30),
          retries: 5,
          timeout: Duration.seconds(10),
        },
        logging: ecs.LogDrivers.awsLogs({ logGroup: log, streamPrefix: "server" }),
      });
      main.addContainerDependencies({
        container: init,
        condition: ecs.ContainerDependencyCondition.SUCCESS,
      });
      bucketAccess(server, "twenty");
      const serverSvc = service("twenty-server", server, 1, { sg: appSg("twenty"), dns: "twenty" });

      const worker = taskDef("twenty-worker", 512, workerMiB);
      worker.addContainer("worker", {
        image: image(this, "twenty", c.useRegistry),
        entryPoint: ["sh", "-c"],
        command: [`${urls} && exec /app/entrypoint.sh yarn worker:prod`],
        environment: {
          ...env,
          DISABLE_DB_MIGRATIONS: "true",
          DISABLE_CRON_JOBS_REGISTRATION: "true",
        },
        secrets,
        logging: ecs.LogDrivers.awsLogs({ logGroup: log, streamPrefix: "worker" }),
      });
      bucketAccess(worker, "twenty");
      service("twenty-worker", worker, 1).node.addDependency(serverSvc);
    }

    // --- GlitchTip -----------------------------------------------------------------------------
    {
      const log = logsFor("glitchtip");
      const env = {
        PORT: String(PORT.glitchtip),
        GLITCHTIP_DOMAIN: `https://${hosts.glitchtip}`,
        DEFAULT_FROM_EMAIL: "Academorix Errors <errors@academorix.com>",
        ENABLE_USER_REGISTRATION: "false",
        ENABLE_ORGANIZATION_CREATION: "false",
        VALKEY_ADDR: d.cacheHost,
        AWS_STORAGE_BUCKET_NAME: d.buckets.glitchtip.bucketName,
        AWS_S3_REGION_NAME: UAE_REGION,
        AWS_S3_ENDPOINT_URL: `https://s3.${UAE_REGION}.amazonaws.com`,
        GLITCHTIP_MAX_EVENT_LIFE_DAYS: "90",
      };
      const secrets = {
        SECRET_KEY: secret(s.glitchtipSecretKey),
        DB_HOST: dbHost,
        GLITCHTIP_DB_PASSWORD: secret(s.dbPassword.glitchtip),
        VALKEY_PASSWORD_RAW: secret(d.cacheAuth),
        SMTP_PASSWORD: secret(s.smtpPassword),
      };
      const urls = [
        'export DATABASE_URL="postgres://glitchtip:$GLITCHTIP_DB_PASSWORD@$DB_HOST:5432/glitchtip?sslmode=require"',
        `export VALKEY_URL="rediss://:$VALKEY_PASSWORD_RAW@$VALKEY_ADDR:6379/${CACHE_DB.glitchtip}"`,
        `export EMAIL_URL="smtp+tls://${smtp.user}:$SMTP_PASSWORD@${smtp.host}:${smtp.port}"`,
      ].join(" && ");

      const web = taskDef("glitchtip-web", 512, 1024);
      const init = dbInit(web, "glitchtip", log);
      const main = web.addContainer("glitchtip", {
        image: image(this, "glitchtip", c.useRegistry),
        entryPoint: ["sh", "-c"],
        // all_in_one migrates and runs the worker inside the web process (run-all-in-one.sh).
        command: [
          c.glitchtipAllInOne
            ? `${urls} && SERVER_ROLE=all_in_one exec ./bin/start.sh`
            : `${urls} && ./bin/run-migrate.sh && SERVER_ROLE=web exec ./bin/start.sh`,
        ],
        environment: env,
        secrets,
        portMappings: [{ containerPort: PORT.glitchtip }],
        healthCheck: {
          command: [
            "CMD-SHELL",
            "python -c \"import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/_health/', timeout=5)\" || exit 1",
          ],
          startPeriod: Duration.seconds(300),
          interval: Duration.seconds(30),
          retries: 5,
          timeout: Duration.seconds(10),
        },
        logging: ecs.LogDrivers.awsLogs({ logGroup: log, streamPrefix: "web" }),
      });
      main.addContainerDependencies({
        container: init,
        condition: ecs.ContainerDependencyCondition.SUCCESS,
      });
      bucketAccess(web, "glitchtip");
      const webSvc = service("glitchtip-web", web, 1, { sg: appSg("glitchtip"), dns: "glitchtip" });

      if (!c.glitchtipAllInOne) {
        const worker = taskDef("glitchtip-worker", 512, 1024);
        worker.addContainer("worker", {
          image: image(this, "glitchtip", c.useRegistry),
          entryPoint: ["sh", "-c"],
          command: [`${urls} && SERVER_ROLE=worker exec ./bin/start.sh`],
          environment: env,
          secrets,
          logging: ecs.LogDrivers.awsLogs({ logGroup: log, streamPrefix: "worker" }),
        });
        bucketAccess(worker, "glitchtip");
        service("glitchtip-worker", worker, 1).node.addDependency(webSvc);
      }
    }

    // --- cloudflared ---------------------------------------------------------------------------
    {
      const log = logsFor("cloudflared");
      const task = taskDef("cloudflared", 256, 512);
      addCloudflared(task, secret(s.tunnelToken), log, { useRegistry: c.useRegistry });
      const svc = service("cloudflared", task, c.tunnelReplicas, {
        sg: tunnelSg,
        dataClient: false,
      });
      for (const name of ["twenty-server", "glitchtip-web"])
        svc.node.addDependency(this.services[name]!);
    }
  }
}
