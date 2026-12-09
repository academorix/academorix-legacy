# Runbook: production-selfhost (Plan B, ACA-3137 part B)

**Nothing here has been applied.** This branch adds a CDK app that only synthesises. Agents never
run `cdk deploy`, `cdk bootstrap`, `cdk diff` against the account, or any AWS call that writes. The
CTO applies staging. **Production needs the owner's own word** (section 10).

Part A, staging-selfhost, is docker compose on one KS machine (`RUNBOOK.md`; `README.md` is the index
of both). It owns:

- the image build script (`encore build docker`);
- the infra-config generator;
- the migration runner;
- the compose file and `RUNBOOK.md`.

Part B reuses all of them. It adds only the AWS side.

## 1. What runs where

All of it runs in **one region** in the KS account: a GCC region, or for now an interim EU region
(§1a). The account is context `-c account=<id>`, never hard-coded; the region is context
`-c region=<region>`:

- **INTERIM, 3 Dec: production goes to eu-south-1 (Milan), with eu-west-3 (Paris) as the
  fallback, §1a.** AWS me-south-1 is unreachable (every endpoint times out from the Mac and build
  box 1) and me-central-1 is impaired. The owner ruled, through the CTO on FIG-88 (3 Dec), that
  production goes to an EU region "until we figure this out", and prefers Milan, the EU region
  closest to the Gulf. Both EU regions are **outside the GCC**: each needs `-c interimEu=true`,
  every synth with it warns, naming the region. The owner signed the interim EU package (FIG-88,
  3 Dec): personal data is served from the EU under it. The me-south-1 commands below stay valid
  for the move back (§1b).

- **Residency rule: GCC only.** `-c region=` accepts `me-central-1` (UAE) or `me-south-1` (Bahrain)
  and refuses anything else at synth (`src/config.ts` `GCC_REGIONS`). The bootstrap policies,
  `bootstrap.sh`, `sync-to-selfhost-ssm.sh`, `build-image.sh`, `up.sh` and the edge reader refuse a
  non-GCC region the same way. The one exception is the two interim EU regions, eu-south-1 and
  eu-west-3, each accepted only with its explicit flag (§1a); `up.sh` (staging) accepts neither.
  Staging alone (test data only) may read its SSM in eu-north-1 with `INTERIM_EU=1`; production never
  (RUNBOOK.md Provision 4).
- **Production runs in me-south-1 (Bahrain)** while me-central-1 is impaired. AWS notice, 3 Dec:
  me-central-1 "is currently unable to reliably support customer applications; customers must
  operate from alternate Regions". The owner chose Bahrain (via the CTO, FIG-88, 3 Dec). Every
  production command below passes `-c region=me-south-1` (CDK) or `REGION=me-south-1` (shell).
- **There is no default region**: every cdk and bootstrap command passes it; without one the
  synth/bootstrap refuses. Move production
  back only on the owner's word, as a new deploy into me-central-1 (§8 point 1: nothing is copied
  between regions).
- **AZs** follow the region (`-c azs=` overrides, a comma list of suffixes or full names, at least
  two): me-central-1 `a,c` (EC2 refused subnets in me-central-1b on 3 Dec), me-south-1 `a,b,c`.
  The app host sits in the first AZ.
- **Sizes and engine** are context too, with unchanged defaults: `-c instanceType=` (m7i.xlarge),
  `-c rdsInstanceType=` (t4g.large, without `db.`), `-c cacheNodeType=` (cache.t4g.small) and
  `-c pgMajor=` (18; the parameter group family follows it, and `log_connections` takes the
  boolean form below 18). The CTO checks what me-south-1 offers and passes overrides only if a
  default is not offered there; nobody changes a default without the CTO's word.

The production deploy command, with every override spelled out (drop the ones not needed):

```bash
pnpm --filter @academorix/infra-selfhost exec cdk deploy <stack> \
  -c account=<KS account id> -c region=me-south-1 -c azs=a,b,c \
  -c instanceType=m7i.xlarge -c rdsInstanceType=t4g.large -c cacheNodeType=cache.t4g.small \
  -c pgMajor=18
```

| Piece                   | Stack                                     | Notes                                                                                                                                                                                                       |
| ----------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VPC `10.60.0.0/16`      | `AcademorixSelfhostData-production`       | Public subnets hold only the NAT gateway. The host sits in private-with-egress subnets. RDS and the caches sit in isolated subnets. Flow logs on.                                                            |
| RDS PostgreSQL 18       | Data                                      | `academorix-shp-db`, encrypted with a CMK, single-AZ, 7-day automated backups (PITR), deletion protection, snapshot on delete, TLS forced. Statement logs never carry bound values.                          |
| One database per Encore database | created by the migration container | 49 today (`encore-resources.json`). The role `academorix_app` owns them; its password is in Secrets Manager `academorix/selfhost/production/db-app`, generated by CloudFormation.                     |
| ElastiCache (Valkey 7.2, Redis protocol) | Data                     | One group per Encore cache cluster, so each keeps its eviction policy: `academorix` uses allkeys-lru and `academorix-strict` uses noeviction. TLS required, AUTH token generated, encrypted at rest.       |
| SNS topics, SQS queues  | `AcademorixSelfhostPubsub-production-1…5` | 138 topics and 337 subscriptions (development 0264bff697). Each subscription gets a queue plus a DLQ, encrypted with the messaging CMK. Split into 5 stacks under CloudFormation's 500-resource limit.                                |
| S3 buckets              | Data                                      | `account-exports`, `brand-assets`, `care-files`. All private: public access blocked, CMK encryption, TLS only, versioned, access-logged. Reached through signed URLs only.                                  |
| ECR `academorix/backend-selfhost` | `AcademorixSelfhostApp-production` | Immutable tags, scan on push, CMK.                                                                                                                                                                         |
| EC2 m7i.xlarge          | App                                       | Amazon Linux 2023, IMDSv2 only, encrypted gp3 volume, **no inbound rule, no public IP, no SSH key** (SSM Session Manager only). It runs the app, cloudflared and the cron scheduler on a private Docker network with no published port. |
| Cron scheduler          | App (a container on the host)             | supercronic with the generated `scheduler/crontab` (168 crons). Each line calls `POST /internal/cron/<name>` on the cron gateway (`services/platform/cron-gateway`) over the private Docker network, with the `X-Academorix-Cron-Key` header; the app container runs with `ACADEMORIX_SELFHOST=1`, the gateway's self-host marker. CRONS-PROD.md §4. |
| Alarms                  | `AcademorixSelfhostMonitor-production`    | SNS topic `academorix-shp-alarms` (own CMK). CloudWatch alarms on RDS, each cache and the host; RDS event notifications. Better Stack forwarding by name (§7). |
| brand-assets edge reader | Cloudflare Worker `academorix-shp-brand-assets` (`edge-reader/`) | Serves the private brand-assets bucket read-only, cached, signed with the read-only IAM user `academorix-shp-brand-assets-reader` (Data stack). Not deployed by this branch (§8 point 5). |

**Physical names** are deterministic (`src/config.ts`), so the production infra-config needs no
AWS lookup:

- topics: `academorix-shp-<topic>`
- queues: `academorix-shp-<topic>--<subscription>`, hash-cut to 80 characters, plus `-dlq` for the
  dead-letter queue
- buckets: `academorix-shp-<bucket>-<account>`

**Hosts** are not known before the stacks exist. The data stack writes them as plain String
parameters under `/academorix/selfhost/production/endpoints/`: `db-host`, `cache-academorix`,
`cache-academorix-strict`.

**The contract with part A's infra-config generator** (target `production`):

| Infra-config field             | Value                                                                       |
| ------------------------------ | --------------------------------------------------------------------------- |
| SQL host                       | the `db-host` parameter                                                     |
| TLS CA                         | `rds-ca-rsa2048-g1`                                                         |
| SQL user                       | `academorix_app`                                                            |
| SQL password                   | `{"$env": "ACADEMORIX_DB_PASSWORD"}`                                        |
| Redis auth                     | `auth_string` `{"$env": "ACADEMORIX_CACHE_AUTH_ACADEMORIX"}` and `…_ACADEMORIX_STRICT`, with TLS |
| Pub/Sub                        | `aws_sns_sqs`, ARNs and URLs from the names above                           |
| Object storage                 | `s3`, the stack's region (`me-south-1` for production), the bucket names above |
| Secrets                        | `{"$env": "SECRET_JSON"}`                                                   |
| metadata.cloud / env_type      | `aws` / `production`                                                        |

## 1a. Interim EU regions: eu-south-1 (Milan), eu-west-3 (Paris) as fallback

**The ruling.** On 3 Dec AWS me-south-1 (Bahrain) did not answer: every endpoint timed out from the
Mac and from build box 1. me-central-1 (UAE) is impaired (§1). The owner ruled, through the CTO on
FIG-88 (3 Dec), that production goes to an EU region "until we figure this out". The owner prefers
**eu-south-1 (Milan)**, the EU region closest to the Gulf. **eu-west-3 (Paris)** stays allowed as
the fallback. Production runs in one of them, never both.

**The interim package.** Both EU regions are outside the GCC, the residency rule's home (§8 point 1;
ADR 0044 §1). The owner signed the interim EU package (sub-processor list, privacy notice, DPIA) on
3 Dec (FIG-88): personal data is served from the EU under it, real academy data included (the Oryx
import too), and the move back to a GCC region (§1b) stays the plan. The tools keep their interim
flag and their warning (below); only the words are neutral now: "Interim EU hosting (<region>):
personal data is served from the EU under the owner-signed interim package (FIG-88, 3 Dec)".

**How the code holds the line.** Every tool refuses an EU region unless its interim flag is given.
`--interim-eu` (or `INTERIM_EU=1`) given with a GCC region is refused too. `<eu>` below is
`eu-south-1` (Milan, the owner's choice) or `eu-west-3` (Paris, the fallback).

| Tool | Interim flag | Without the flag |
| --- | --- | --- |
| CDK app (`src/config.ts`) | `-c region=<eu> -c interimEu=true` | refused at synth, naming the residency rule |
| `bootstrap/bootstrap.sh` | `<eu> --interim-eu` (or `INTERIM_EU=1`) | refused before any AWS call |
| `sync-to-selfhost-ssm.sh` | `--region <eu> --interim-eu` | refused before any Infisical or AWS call |
| `build-image.sh` | `SELFHOST_REGION=<eu> INTERIM_EU=1` | refused |
| edge reader (`edge-reader/wrangler.jsonc`) | `"REGION": "<eu>"` with `"INTERIM_EU": "true"` | answers 502 and makes no S3 request |
| `pnpm synth` | `SELFHOST_REGION=<eu> SELFHOST_INTERIM_EU=true` | refused |

With the flag, the CDK synth prints the warning to stderr inside a frame of `!` characters. The
warning names the region. Every stack also carries the CDK warning
`@academorix/selfhost:interim-eu-residency-gap`: it is printed at each synth and deploy, and
`--strict` would turn it into an error, so the interim deploy runs without `--strict`. The Data
stack's description says `Interim EU hosting (<region>) under the owner-signed interim package`. The
bootstrap and the SSM sync print their own warning.

**Two bootstrap policy pairs (CTO, 3 Dec).** The two bootstrap IAM policies are global: one document
each, for every region. So the bootstrap keeps two document pairs and the interim flag picks one:

| Pair | Files | `aws:RequestedRegion` | Applied by |
| --- | --- | --- | --- |
| default (GCC only) | `bootstrap/selfhost-boundary.json`, `bootstrap/cdk-execution-policy.json` | me-central-1, me-south-1 | `bootstrap.sh` without `--interim-eu` |
| EU-interim | `bootstrap/selfhost-boundary-eu-interim.json`, `bootstrap/cdk-execution-policy-eu-interim.json` | me-central-1, me-south-1, eu-south-1, eu-west-3 | `bootstrap.sh <eu> --interim-eu` only |

The two pairs differ only in those region lists (`iam.test.ts` checks it). The last bootstrap run
sets the documents for every region: a GCC run re-applies the default pair and takes the EU regions
out of IAM again. So while the interim stack runs in an EU region, a GCC bootstrap would cut it off:
`bootstrap.sh` refuses a GCC run while the EU bootstrap is in place (the EU guard, §1b), and the GCC
re-apply is the last step of the move back (`bootstrap.sh <gcc> --move-back`). The EU regions are allowed in
IAM only while the EU-interim pair is applied; the interim gate is in the tools above and in that
choice of pair.

**Defaults.** AZs `a,b,c` in both EU regions (`-c azs=` overrides). Sizes and engine as in §1.

**eu-south-1 is an opt-in region**, like me-south-1. It is **enabled** for the KS account (CTO
checked, 3 Dec). A region is enabled by a person with admin rights: `account:EnableRegion` is denied
by the selfhost boundary, so no stack can. eu-west-3 is not an opt-in region.

**Milan offers the defaults: no override needed for eu-south-1** (CTO checked, 3 Dec). eu-south-1
offers m7i.xlarge (EC2), RDS PostgreSQL 18.7 on db.t4g.large and ElastiCache cache.t4g.small, so the
defaults (`-c instanceType=m7i.xlarge`, `-c rdsInstanceType=t4g.large`,
`-c cacheNodeType=cache.t4g.small`, `-c pgMajor=18`) deploy there as they are. Should a later check
show a gap, the CTO sends the replacement and it goes in as one of those `-c` values (§1).
`cdk synth` runs CloudFormation's template validation; when it warns that a type is not valid in
the region, that warning stays visible in the synth log and is not suppressed: it is the signal to
ask the CTO.

**vCPU headroom: 4.** The KS account's EC2 on-demand standard vCPU quota in eu-west-3 is probably
4; the CTO checks eu-south-1's after the region is enabled. The defaults fit 4: the host
(m7i.xlarge, 4 vCPU) is the **only EC2 instance** the stacks create.
The NAT is a managed NAT gateway, not an instance, and RDS and ElastiCache run under their own
quotas. `region.test.ts` checks that there is exactly one `AWS::EC2::Instance` and no Auto Scaling
group or fleet. A bigger `-c instanceType=` needs a quota increase first, which the CTO
decides.

The interim production deploy in Milan, every override spelled out (§10 gives the order and the
gate):

```bash
# eu-south-1 (Milan, opt-in: enabled first). 4 vCPU fits: m7i.xlarge (4 vCPU) is the only EC2
# instance of the stacks. Sizes and engine are the defaults; replace one only with the CTO's value.
pnpm --filter @academorix/infra-selfhost exec cdk deploy <stack> \
  -c account=<KS account id> -c region=eu-south-1 -c interimEu=true -c azs=a,b,c \
  -c instanceType=m7i.xlarge -c rdsInstanceType=t4g.large -c cacheNodeType=cache.t4g.small \
  -c pgMajor=18
```

The fallback, Paris, is the same command with `-c region=eu-west-3`:

```bash
# eu-west-3: 4 vCPU headroom; m7i.xlarge (4 vCPU) is the only EC2 instance of the stacks.
pnpm --filter @academorix/infra-selfhost exec cdk deploy <stack> \
  -c account=<KS account id> -c region=eu-west-3 -c interimEu=true -c azs=a,b,c \
  -c instanceType=m7i.xlarge -c rdsInstanceType=t4g.large -c cacheNodeType=cache.t4g.small \
  -c pgMajor=18
```

The other commands use the same region and flag. Every `REGION=me-south-1` in §2 to §5 becomes
`REGION=eu-south-1` (or `REGION=eu-west-3` for Paris).

```bash
OWNER_YES_FIG88=<entry> ACCOUNT=<KS account id> bash infra/selfhost/bootstrap/bootstrap.sh eu-south-1 --interim-eu
bash packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh --stage production --region eu-south-1 --interim-eu --check
SELFHOST_REGION=eu-south-1 INTERIM_EU=1 infra/selfhost/build-image.sh --ecr-tags <sha>
# Paris: the same three with eu-west-3 in place of eu-south-1.
```

## 1b. Move back to GCC: checklist

Start the move back when me-south-1 answers again, or me-central-1 recovers, and the owner gives his
word. `<gcc>` below is that region, `<eu>` the interim EU region the stacks run in. The order keeps
the EU stacks reachable until they are gone (CTO rulings, 3 Dec): the CDK work runs through the
bootstrap roles while the EU-interim pair is applied, because that pair allows the GCC regions
**and** the EU regions. The default (GCC-only) pair goes back on **last**. The bootstrap runs (steps
1, 5 and 6) need the bootstrap's admin credentials, as every bootstrap run does (§2); the CTO runs
them.

1. **Restore the data into the Gulf stacks while the EU-interim pair is still applied** (it covers
   both).
   - Bootstrap the Gulf region with `--prepare-move-back`. It keeps the EU-interim pair applied (it
     never applies the default pair, so the EU stacks are not cut off), runs no EU guard (it is
     allowed while EU stacks exist) and creates or updates the CDK toolkit stack in `<gcc>`. It is
     refused with an EU region, with `--interim-eu` and with `--move-back`:

     ```bash
     OWNER_YES_FIG88=<entry> ACCOUNT=<KS account id> bash infra/selfhost/bootstrap/bootstrap.sh <gcc> --prepare-move-back
     ```

     Check, read-only, that the toolkit is there:
     `aws cloudformation describe-stacks --region <gcc> --stack-name CDKToolkit-AcademorixSelfhost`.
   - Sync the production secrets to the GCC region (`sync-to-selfhost-ssm.sh --stage production
     --region <gcc>`, then `--check`). Build the image and push it to that region's ECR
     (`SELFHOST_REGION=<gcc> infra/selfhost/build-image.sh --ecr-tags <sha>`, no `INTERIM_EU`).
   - Deploy the stacks there with `-c region=<gcc>` and no `interimEu` (§1, §10).
   - Restore the data into the Gulf database. Moving data between regions needs the owner's word
     (§8 point 1), and snapshots and backups are never copied or shared to another region. The EU
     stack holds real academy data under the owner-signed interim package (FIG-88, 3 Dec): moving it
     to the Gulf is that word's decision, otherwise the Gulf stacks start empty.
2. **Cut traffic over and verify.** Move the tunnel to the Gulf host, then run the smoke of §4 step 7
   against it and check the monitoring hooks of §7. The Gulf restore is verified **before** step 3:
   the teardown keeps no final snapshot and no backup in the EU (the signed text promises their
   deletion).
3. **Tear the EU stacks down through the bootstrap roles** with the teardown switch
   `-c euTeardown=true -c moveBack=true`. The CDK app accepts it **only** with an interim EU region
   and `-c interimEu=true`; it refuses it in every GCC region, without `moveBack` (the live interim
   deploy) and refuses `moveBack` alone (`src/config.ts` `parseEuTeardown`, `eu-teardown.test.ts`).
   First **deploy** the switch, so CloudFormation records the new policies, then **empty every EU
   bucket by name**, then **destroy**:

   ```bash
   # a) deploy the teardown policies onto the EU stacks (termination protection off, Delete everywhere)
   pnpm --filter @academorix/infra-selfhost exec cdk deploy --all \
     -c account=<KS account id> -c region=<eu> -c interimEu=true -c azs=a,b,c \
     -c instanceType=m7i.xlarge -c rdsInstanceType=t4g.large -c cacheNodeType=cache.t4g.small \
     -c pgMajor=18 -c euTeardown=true -c moveBack=true
   # b) empty every bucket of the EU stacks: every object version and delete marker, bucket by bucket.
   #    The names come from the stacks themselves (Data: the access-log bucket last, after the Encore
   #    buckets and the assistant's mail bucket that log into it; Monitor: FailedLogBatches, only with
   #    betterStackLogs).
   EU=<eu>
   for S in AcademorixSelfhostData-production AcademorixSelfhostMonitor-production; do
     aws cloudformation describe-stack-resources --region "$EU" --stack-name "$S" --output text \
       --query "StackResources[?ResourceType=='AWS::S3::Bucket'].[LogicalResourceId,PhysicalResourceId]"
   done | sort -k1,1 | awk '$1 ~ /^AccessLogs/ {last = last $2 "\n"; next} {print $2} END {printf "%s", last}' \
     > eu-buckets.txt
   cat eu-buckets.txt   # check every name: academorix-shp-…, all in <eu>; stop if one is not ours
   # with the mail ingress (§11): its bucket must be in the list, by name; stop if it is missing
   grep -x "academorix-shp-assistant-mail-<KS account id>" eu-buckets.txt
   while read -r B; do
     [ -n "$B" ] || continue
     while [ "$(aws s3api list-object-versions --region "$EU" --bucket "${B:?}" --max-items 1000 \
       --query 'sum([length(Versions || `[]`), length(DeleteMarkers || `[]`)])' --output text)" != "0" ]; do
       aws s3api delete-objects --region "$EU" --bucket "${B:?}" --delete "$(aws s3api list-object-versions \
         --region "$EU" --bucket "${B:?}" --max-items 1000 --output json \
         --query '{Objects: [Versions || `[]`, DeleteMarkers || `[]`][].{Key: Key, VersionId: VersionId}, Quiet: `true`}')"
     done
     echo "emptied $B"
   done < eu-buckets.txt
   # c) delete the stacks, with the same context as a)
   pnpm --filter @academorix/infra-selfhost exec cdk destroy --all \
     -c account=<KS account id> -c region=<eu> -c interimEu=true -c azs=a,b,c \
     -c instanceType=m7i.xlarge -c rdsInstanceType=t4g.large -c cacheNodeType=cache.t4g.small \
     -c pgMajor=18 -c euTeardown=true -c moveBack=true
   ```

   Use the `-c` values of the EU deploy (§1a; add `-c betterStackLogs=true` and the other switches
   if the deploy had them). If the EU deploy had the assistant's mail ingress (§11), a) and c) carry
   the same `-c mailInboundAddress=<address>`: without it a) would remove the mail ingress under its
   old `Retain` policy and leave `academorix-shp-assistant-mail-<KS account id>` behind in `<eu>`. The synth prints `EU TEARDOWN in <eu>` on stderr and every stack carries
   the CDK warning `@academorix/selfhost:eu-teardown`. What the switch changes (`src/teardown.ts`):

   | Resource (stack) | Outside the teardown | With `euTeardown` |
   | --- | --- | --- |
   | every stack | Data and Pubsub-* termination protection on | termination protection off |
   | RDS `Db` (Data) | deletion protection on, `Snapshot` (final snapshot) | protection off, `Delete`, no final snapshot, automated backups deleted with it |
   | KMS `DataKey`, `MessagingKey` (Data), `AlarmKey` (Monitor) | `Retain`, 30-day window | `Delete`: scheduled for deletion in 7 days (the minimum) |
   | S3 access-log bucket and every Encore bucket (Data) | `Retain` | `Delete`; emptied by name in b) first |
   | S3 `FailedLogBatches` (Monitor, with `betterStackLogs`) | `Delete` | `Delete`; emptied by name in b) first |
   | S3 `academorix-shp-assistant-mail-<account>` (Data, with `mailInboundAddress`, §11) | `Retain` | `Delete`; emptied by name in b) first |
   | Secrets Manager `DbMaster`, `DbApp`, `CacheAuth*` (Data) | `Retain` | `Delete` |
   | log groups `DbLogs` (Data), `AppLogs` (App) | `Retain` | `Delete` |
   | ECR `Repository` (App) | `Retain` | `Delete` with `EmptyOnDelete` |
   | ElastiCache groups (Data) | CloudFormation's default | explicit `Delete`, no final snapshot |
   | every other resource | CloudFormation's default | explicit `Delete` |

   The teardown creates **no custom resource and no Lambda** (the KS account blocks Lambda; CTO,
   3 Dec: zero custom resources, even here), so it does not use CDK's `autoDeleteObjects`: the
   buckets are emptied by name in b), and CloudFormation then deletes them empty. ECR's
   `EmptyOnDelete`, the KMS window and the `Delete` policies are plain CloudFormation.
   `no-lambda.test.ts` checks the teardown synths too. Secrets Manager has no recovery-window
   setting in CloudFormation or CDK; step 4 force-deletes a secret that is still pending. If a
   bucket delete fails with `BucketNotEmpty` (a late access-log delivery, or mail Mail Manager
   stored after b) while the ingress point still stood), run b) for that bucket again, then the
   destroy again.

   Not held by CloudFormation, so not deleted by the destroy (step 4 finds and removes them): the
   SSM parameters under `/academorix/selfhost/production` in `<eu>` (the sync script wrote them),
   and the `RDSOSMetrics` log group the service makes itself (OS-metric logs). The stacks create no
   Lambda, so no `/aws/lambda/…` log group of ours is expected; step 4 deletes any it finds.
4. **Confirm the deletion**, in the EU region, and record the result in FIG-88. Read-only first:
   - `aws cloudformation describe-stacks --region <eu>` lists no `AcademorixSelfhost*` stack;
   - `aws rds describe-db-snapshots` and `aws rds describe-db-instance-automated-backups` list no
     snapshot or backup of our database (`academorix-shp-db`);
   - every name in `eu-buckets.txt` is gone: `aws s3api head-bucket --bucket <name>` answers
     `404 Not Found` for each (a `200` means it is still there; a `403` means the name exists and
     is not ours to read: stop and ask the CTO);
   - `aws s3api list-buckets`, `aws secretsmanager list-secrets --include-planned-deletion`,
     `aws logs describe-log-groups`, `aws ecr describe-repositories` and
     `aws ssm get-parameters-by-path --path /academorix/selfhost/production --recursive` find nothing
     of ours in the region, and `aws kms list-aliases` shows our keys pending deletion or gone.

   Whatever is left is deleted by the CTO, by name, in `<eu>` only:
   `aws ssm delete-parameters --names …` for the SSM names found,
   `aws secretsmanager delete-secret --force-delete-without-recovery --secret-id …` for a secret
   still pending, `aws logs delete-log-group --log-group-name …` for the log groups above, and a
   bucket still listed is emptied as in step 3 b) and deleted with `aws s3api delete-bucket`. Then
   repeat the read-only checks.
5. **Delete the EU toolkit stack and its staging bucket.** The toolkit stack
   `CDKToolkit-AcademorixSelfhost` in `<eu>` has termination protection and keeps its staging bucket
   on delete. The CTO, with the bootstrap's credentials:

   ```bash
   EU=<eu>
   # the staging bucket's name, read before the stack goes
   B="$(aws cloudformation describe-stacks --region "$EU" --stack-name CDKToolkit-AcademorixSelfhost \
     --query "Stacks[0].Outputs[?OutputKey=='BucketName'].OutputValue" --output text)"
   echo "$B"   # cdk-acashp-assets-<KS account id>-<eu>; stop here if it is empty or None
   aws cloudformation update-termination-protection --region "$EU" \
     --stack-name CDKToolkit-AcademorixSelfhost --no-enable-termination-protection
   aws cloudformation delete-stack --region "$EU" --stack-name CDKToolkit-AcademorixSelfhost
   aws cloudformation wait stack-delete-complete --region "$EU" --stack-name CDKToolkit-AcademorixSelfhost
   # empty the retained, versioned staging bucket (every version and delete marker), then delete it
   while [ "$(aws s3api list-object-versions --region "$EU" --bucket "${B:?}" --max-items 1000 \
     --query 'sum([length(Versions || `[]`), length(DeleteMarkers || `[]`)])' --output text)" != "0" ]; do
     aws s3api delete-objects --region "$EU" --bucket "${B:?}" --delete "$(aws s3api list-object-versions \
       --region "$EU" --bucket "${B:?}" --max-items 1000 --output json \
       --query '{Objects: [Versions || `[]`, DeleteMarkers || `[]`][].{Key: Key, VersionId: VersionId}, Quiet: `true`}')"
   done
   aws s3api delete-bucket --region "$EU" --bucket "${B:?}"
   ```

   Check, read-only: `aws cloudformation describe-stacks --region <eu>` lists no
   `CDKToolkit-AcademorixSelfhost` and no stack with the qualifier `acashp`, `aws s3api list-buckets`
   no `cdk-acashp-assets-*-<eu>`, and `aws ecr describe-repositories --region <eu>` no
   `cdk-acashp-container-assets-*` (delete it with `aws ecr delete-repository --force` if it is left).
   With the toolkit gone, the EU guard finds nothing in the EU, so later plain GCC runs pass.
6. **LAST: re-apply the default (GCC-only) bootstrap pair** with `--move-back`:

   ```bash
   OWNER_YES_FIG88=<entry> ACCOUNT=<KS account id> bash infra/selfhost/bootstrap/bootstrap.sh <gcc> --move-back
   ```

   It applies `bootstrap/selfhost-boundary.json` (`academorix-selfhost-boundary`) and
   `bootstrap/cdk-execution-policy.json` (`academorix-selfhost-cdk-execution`). Their
   `aws:RequestedRegion` lists only me-central-1 and me-south-1. Those two IAM policies are
   **global**, so this takes the EU regions out of every role under the boundary. Check it: the
   bootstrap prints `== IAM policies … (bootstrap/selfhost-boundary.json) + …
   (bootstrap/cdk-execution-policy.json): …`, and the default version of each policy
   (`aws iam get-policy` then `aws iam get-policy-version`, read-only) names no `eu-` region.

All of steps 3 to 6 must be done within the **90 days** the signed interim text promises: the EU
copies are deleted, backups included.

**The EU guard in `bootstrap.sh`.** Without `--interim-eu` or `--prepare-move-back`, the bootstrap
first checks eu-south-1 and eu-west-3, read-only (`cloudformation describe-stacks`). It refuses to
run while either region still holds the selfhost CDK toolkit stack (qualifier `acashp`) or any
`AcademorixSelfhost*` stack. It fails closed: when the check cannot run (no credentials, a region
error, a timeout) the run is refused too. Only `--move-back` (a GCC region, never with
`--interim-eu`) skips the toolkit part of the check, and `--move-back` itself is refused while any
`AcademorixSelfhost*` app stack is left in either EU region. `--interim-eu` and
`--prepare-move-back` run no guard: both apply the EU-interim pair, which cuts nothing off.
(`iam.test.ts`, "EU guard" and "--prepare-move-back".)

**If eu-south-1 is ever disabled** (it is an opt-in region), its `describe-stacks` fails, so every
Gulf bootstrap run that checks the EU (plain and `--move-back`) is refused: the guard fails closed.
The CTO accepted this (3 Dec). What to do: re-enable eu-south-1 for the KS account (a person with
admin rights; `account:EnableRegion` is denied by the selfhost boundary), wait until it shows
`ENABLED`, and run the bootstrap again; or, if the region is to stay disabled, the CTO decides how
to proceed. The guard is never bypassed or edited out for one run.

After the move back:

- Staging, if it moved its SSM to eu-north-1 (RUNBOOK.md Provision 4): set `SSM_REGION` back to a GCC
  region, remove `INTERIM_EU` from the staging `.env`, and delete the eu-north-1 staging parameters.
- Record the move, the teardown and the deletion check in FIG-88.


> **No Lambda (3 Dec 2026).** The KS account blocks Lambda account-wide (ListFunctions is denied
> even for an admin principal, in every region; the Milan Data stack rolled back on the VPC's
> restrict-default-SG custom resource). The selfhost stacks therefore create no Lambda and no
> custom resource: `restrictDefaultSecurityGroup` is off, and the default SG is unused (every
> resource attaches one of our own groups). `src/__tests__/no-lambda.test.ts` keeps it that way, so
> logRetention, autoDeleteObjects or BucketDeployment cannot bring a Lambda back; it covers the
> move-back teardown synths (§1b step 3) too, whose buckets are emptied by name instead.

## 2. Before the first apply (CTO)

1. **Synth and review.** The account id here is a placeholder; synth only.

   ```bash
   pnpm --filter @academorix/infra-selfhost exec cdk synth -c account=<KS account id> -c region=me-south-1
   # the region is required, there is no default (ACA-3987): every cdk command names it
   pnpm --filter @academorix/infra-selfhost exec cdk synth -c account=<KS account id> -c region=me-central-1
   ```

   Add `-c azs=`, `-c instanceType=`, `-c rdsInstanceType=`, `-c cacheNodeType=` or `-c pgMajor=`
   only when the CTO says a default is not offered in the region (§1). `SELFHOST_REGION=me-south-1
   pnpm --filter @academorix/infra-selfhost synth` does the same with the dummy account.

   **me-south-1 is an opt-in region**, and so is the interim eu-south-1 (Milan, §1a). Before the
   bootstrap, a person with admin rights enables the region for the KS account
   (`account:EnableRegion` is denied by the selfhost boundary, so no stack can).

2. **Bootstrap: PREPARED, AWAITING THE OWNER'S YES.** Selfhost has its own CDK bootstrap in the
   KS account, per region (`bootstrap.sh me-south-1` for production; the region is required, no default), so
   CloudFormation runs these stacks with a narrower policy than
   `infra/platform`'s. `infra/platform`'s bootstrap files are not changed.
   - `bootstrap/selfhost-boundary.json` (IAM policy `academorix-selfhost-boundary`, IAM rulings
     CTO 2 Dec): the permissions boundary of the CloudFormation execution role **and of every
     role the stacks create**. It allows the services below only with `aws:RequestedRegion` in
     `me-central-1` or `me-south-1` (the GCC regions). Its EU-interim twin
     `bootstrap/selfhost-boundary-eu-interim.json`, applied only by `bootstrap.sh <eu> --interim-eu`,
     adds `eu-south-1` / `eu-west-3` (the interim EU regions, §1a) and nothing else
     and denies every other region for everything
     except `iam:*` and `sts:*`
     (global); it denies `organizations:*`, `account:*`, `billing:*`, `aws-portal:*`, `ce:*`, the
     budget write actions, `iam:CreateUser`, `iam:CreateAccessKey`, `iam:CreateLoginProfile` (and
     the other long-lived credentials), any change to itself (`iam:CreatePolicyVersion`,
     `DeletePolicy`, `DeletePolicyVersion`, `SetDefaultPolicyVersion` on its own ARN) and
     `iam:DeleteRolePermissionsBoundary`; `iam:CreateRole` and `iam:PutRolePermissionsBoundary`
     are denied unless the role gets this same boundary. `src/app.ts` applies it to every stack
     (`PermissionsBoundary`), so every role CloudFormation creates carries it. It is separate from
     `infra/platform`'s `academorix-cdk-boundary`, which selfhost neither uses nor changes.
   - `bootstrap/cdk-execution-policy.json` (IAM policy `academorix-selfhost-cdk-execution`):
     allows, in me-central-1 and me-south-1 only (its EU-interim twin
     `bootstrap/cdk-execution-policy-eu-interim.json` adds eu-south-1 and eu-west-3, §1a), EC2, SNS, SQS, ECR, SSM parameters, RDS, ElastiCache, S3,
     CloudWatch, Logs, KMS, Secrets Manager, Firehose and Lambda (no stack creates a Lambda: the
     account blocks Lambda, see the note below); IAM only for `Academorix*` roles and instance profiles and the inline
     policies of the `academorix-shp-*` reader users. Its denies: no users, access keys or other
     long-lived credentials, every new role carries `academorix-selfhost-boundary`, pass only our
     roles, no managed-policy changes, no CDK bootstrap role changes, no account or Organizations
     changes, secret values only of `academorix/*` in those regions.
   - `bootstrap/bootstrap.sh`: creates or updates the boundary and the execution policy, creates
     the edge reader user `academorix-shp-brand-assets-reader` with the boundary and no policy or
     key (the boundary denies `iam:CreateUser` to CloudFormation; the Data stack only attaches its
     read policy by name), and runs `cdk bootstrap` in the region it is given (first argument or
     `SELFHOST_REGION`, required: without one it is refused, no default; anything outside the GCC is refused before any AWS
     call, except `eu-south-1 --interim-eu` / `eu-west-3 --interim-eu` for the interim EU regions, §1a) with qualifier `acashp`, toolkit stack
     `CDKToolkit-AcademorixSelfhost` and `--custom-permissions-boundary academorix-selfhost-boundary`.
     `cdk.json` already sets
     `@aws-cdk/core:bootstrapQualifier` to `acashp`, so a deploy before this bootstrap fails
     instead of running under the platform's broader policy. It refuses to run without
     `OWNER_YES_FIG88` (the FIG-88 entry with the owner's yes) and an explicit `ACCOUNT`. The two IAM
     policies are global, so bootstrapping a second region re-applies them, and the pair it
     applies (default, or EU-interim with `--interim-eu`) holds for every region (§1a); the qualifier and
     toolkit stack name are the same in every region:

     ```bash
     OWNER_YES_FIG88=<entry> ACCOUNT=<KS account id> bash infra/selfhost/bootstrap/bootstrap.sh me-south-1
     ```
   - Every stack id starts with `Academorix`, so every role the stacks create passes the PassRole
     rule.
   - **Checked at synth:** `pnpm --filter @academorix/infra-selfhost test`
     (`src/__tests__/iam.test.ts`) fails when a role or policy has a wildcard Allow outside the
     must-stay list below, a created role lacks the boundary, the boundary loses a deny or its
     region lock, a grant falls outside the boundary, or the host reads SSM outside
     `/academorix/selfhost/<stage>/`, decrypts SecureStrings other than `kms:Decrypt` via SSM, or
     any KMS grant lacks a `kms:ViaService` condition naming a service in the stack's region (no exception
     is documented: the list `KMS_WITHOUT_VIA_SERVICE` in the test is empty). It also pins the
     host's exact one-by-one read list (`image-tag`, `secrets/CloudflareTunnelToken`,
     `secrets/CronGatewayKey`, `betterstack-heartbeat-url`, `sentry-dsn`, `endpoints/db-host`) and
     proves `academorix-up` is valid bash that never stops on an unset `sentry-dsn`.
   - **Nobody runs it before the owner's yes.** Then the CTO runs it once.
   - **Runtime IAM (CTO rule, 2 Dec): no wildcard Allow** on a role, instance profile or user the
     stacks create. Every statement names its ARNs (SSM parameters by name, the secrets path, the
     three buckets, the one log group, the repository, the keys). `*` stays only where AWS has no
     resource-level permission (`ecr:GetAuthorizationToken`; the SSM Agent's `ssmmessages:*` and
     `ec2messages:*` actions, listed one by one) and in key policies, where `Resource: "*"` means
     the key itself. The host reads SSM only under `/academorix/selfhost/<stage>/` (the named
     parameters and the `secrets` path) and decrypts the SecureStrings with `kms:Decrypt` on the
     data key only via `ssm.<region>.amazonaws.com`; Secrets Manager and ECR only decrypt, and
     S3 encrypts and decrypts only for the three buckets. The messaging key is used only via
     `sns.<region>.amazonaws.com` (publish: `kms:GenerateDataKey` + `kms:Decrypt`) and
     `sqs.<region>.amazonaws.com` (receive: `kms:Decrypt`). `iam.test.ts` runs every one of these
     checks for both regions, and `region.test.ts` proves a me-south-1 synth names me-central-1
     nowhere (and a default synth never names me-south-1). The host's Pub/Sub grants are the name
     patterns `academorix-shp-*` (topics)
     and `academorix-shp-*--*` (queues): the exact ARNs of 138 topics and 337 queues would not fit
     IAM's policy size quotas; synth checks every generated name against them, and the alarm
     topic and every `-dlq` queue are denied explicitly. The host has no AWS managed policy
     (AmazonSSMManagedInstanceCore would allow every SSM parameter of the account).
   - **No IAM user keys at runtime (ACA-3137 x7, CTO 3 Dec).** The boundary forbids users and access
     keys, so the two key-pair secrets of the old IAM users stay **absent** in SSM (= `""` = off):
     - **Video bucket** (`VideoBucketAwsAccessKeyId` / `VideoBucketAwsSecretAccessKey`): on a
       self-host the files service never uses a key pair. It takes this host role's credentials from
       the instance metadata (IMDSv2; the instance pins `HttpPutResponseHopLimit` 2 so the app
       container on the Docker bridge reaches it) and signs with the session token, in the configured
       self-host region (`academorix-up` writes it into the app's env as `AWS_REGION`). The role's
       `VideoObjects` (GetObject, PutObject, DeleteObject, AbortMultipartUpload,
       ListMultipartUploadParts on `arn:aws:s3:::academorix-shp-video-<account>/*`) and `VideoList`
       (ListBucket, ListBucketMultipartUploads on the bucket) carry `s3:ResourceAccount` = this
       account; `ObjectsKey` names the bucket ARN as the data key's encryption context. These stacks
       do **not** create the bucket (production's video store stays `fake`, ADR 0088 R1); whoever
       creates it makes it private, SSE-KMS with `alias/academorix-shp-data` and a bucket key, in the
       configured self-host region, and maps it in `VIDEO_BUCKET_BY_ENV_NAME["production-selfhost"]`.
     - **Document scanning** (`OcrAwsAccessKeyId` / `OcrAwsSecretAccessKey`): **off on a self-host**
       with a clear status in every region, unless the configured self-host region offers Amazon
       Textract AND the flag `documents.ocr.textract` is on. Of the self-host regions only eu-west-3
       offers Textract (its endpoint list, checked 3 Dec 2026: not me-central-1, me-south-1 or
       eu-south-1); there the engine would call Textract in that region, never another. Today it stays
       off there too: the boundary forbids the key pair the engine signs with, and the host role has
       no `textract:` action (a keyless engine and that grant are a separate CTO decision). While off,
       `submitJob` answers `ocr_not_available` and a queued job ends `failed` / `not_configured` with
       the log line "document scanning is off on this self-host: …" naming the reason.
     The assistant's mail bucket (§11): read + delete on its `inbound/` prefix only, never put.
3. **Quotas and offerings.** The EC2 on-demand standard quota in me-central-1 is 5 vCPU, and
   m7i.xlarge uses 4. In me-south-1 check the same quota, and that the region offers m7i.xlarge,
   db.t4g.large, cache.t4g.small, RDS PostgreSQL 18 and Valkey 7.2; when one is missing, the CTO
   names the replacement and it goes in as `-c instanceType=` / `-c rdsInstanceType=` /
   `-c cacheNodeType=` / `-c pgMajor=` (§1). Also check: 1 NAT gateway with its Elastic IP, RDS,
   ElastiCache, and, before `-c mailInboundAddress=` (§11), that the region offers SES Mail Manager.
   In the interim EU region eu-west-3 the headroom is probably 4 vCPU; in eu-south-1
   (opt-in, Milan) the CTO checks it, and the offerings above, once the region is enabled. The
   host is the only EC2 instance, so m7i.xlarge (4 vCPU) fits 4 (§1a).
4. **Pin the AMI.** After the first deploy, pin it with `-c amiId=<ami-…>`. Without a pin,
   CloudFormation resolves the newest AL2023 on each deploy, and a new AMI replaces the host. The
   host is stateless, but the replacement is still an outage.
5. **First-apply checks (CTO, at the first staging apply of these stacks, before any traffic).**
   Two host grants are narrower than AWS examples and are proven only against the real account.
   Run both on the host through Session Manager (`aws ssm start-session --target <instance id>`),
   so the calls use the host's own role, after the first image is pushed (§4 steps 1–2). First
   `aws sts get-caller-identity --query Arn --output text` must name the `HostRole` of
   `AcademorixSelfhostApp-production`, not your own principal. Record both results in FIG-88.

   **a. ECR pull with decrypt-only key access.** The repository is encrypted with the data key; the
   host may only `kms:Decrypt` it, only via `ecr.<region>.amazonaws.com` (`DecryptImageLayers`;
   no `kms:GenerateDataKey`: the host never pushes).

   ```bash
   REGION=me-south-1   # the stack's region (production)
   REPO=<KS account id>.dkr.ecr.$REGION.amazonaws.com/academorix/backend-selfhost
   aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin "${REPO%%/*}"
   docker pull "$REPO:<sha>" && docker pull "$REPO:scheduler-<sha>" && docker pull "$REPO:migrate-<sha>"
   ```

   - **Expected:** `Login Succeeded`, then all three pulls end with `Status: Downloaded newer image` (or
     `Image is up to date`). In CloudTrail (`aws cloudtrail lookup-events --region $REGION
     --lookup-attributes AttributeKey=EventSource,AttributeValue=kms.amazonaws.com --max-results 50
     --output json | jq -r '.Events[].CloudTrailEvent | fromjson | select(.userIdentity.arn | test("HostRole"))
     | [.eventName, (.errorCode // "ok")] | @tsv'`) no line of the host says `AccessDenied`. A pull
     that makes no host KMS call at all is also a pass (ECR used its own grant); note it in FIG-88,
     since `DecryptImageLayers` may then be dropped later (never widened).
   - **If the pull is denied** (`docker pull` or `academorix-up` stops with an error naming KMS or
     `AccessDenied`): nothing to undo on the host. `academorix-up` pulls before it removes any
     container (`set -e`), so whatever runs keeps running, and on the first apply nothing runs yet.
     Do not edit the role in the console. Take the denied `eventName` from CloudTrail to the lane;
     the fix is that one action added to `DecryptImageLayers` with the same `kms:ViaService`
     condition (`iam.test.ts` stays green), then the App stack is applied again. Rollback of an
     IAM change is applying the App stack of the previous commit.

   **b. S3 with the bucket-ARN encryption context.** The host's `ObjectsKey` grant allows the data
   key only via `s3.<region>.amazonaws.com` and only when `kms:EncryptionContext:aws:s3:arn` is
   one of the three bucket ARNs. That holds only because the buckets use S3 Bucket Keys
   (`bucketKeyEnabled`), which make the context the bucket ARN instead of each object's ARN.

   ```bash
   ACC=<KS account id>; REGION=me-south-1; printf 'first-apply check\n' > /tmp/s3-check.txt
   for b in account-exports brand-assets care-files; do
     B=academorix-shp-$b-$ACC; K=selfhost-first-apply-check/$(date -u +%Y%m%dT%H%M%SZ).txt
     aws s3api put-object --region $REGION --bucket "$B" --key "$K" --body /tmp/s3-check.txt \
       --query '[ServerSideEncryption,BucketKeyEnabled]' --output text
     aws s3api get-object --region $REGION --bucket "$B" --key "$K" /dev/null \
       --query '[ServerSideEncryption,BucketKeyEnabled]' --output text
     aws s3api delete-object --region $REGION --bucket "$B" --key "$K" >/dev/null
   done
   rm -f /tmp/s3-check.txt
   ```

   - **Expected:** for each bucket, the put and the get both print `aws:kms	True`, and the delete
     succeeds. The buckets are versioned: the check object stays as a non-current version until
     the 30-day lifecycle rule removes it (no personal data in it). The CloudTrail query of (a)
     with `select(.requestParameters.encryptionContext["aws:s3:arn"] != null)` shows the host's
     `GenerateDataKey` / `Decrypt` with `aws:s3:arn` = `arn:aws:s3:::academorix-shp-<bucket>-<account>`
     (the bucket, no `/key`) and no `errorCode`.
   - **If the put or get is denied:** nothing to undo (no app data depends on it yet). With your
     own principal, `aws s3api get-bucket-encryption --bucket "$B"` must show `BucketKeyEnabled:
     true`. If CloudTrail shows an object ARN in the context, the lane changes the condition to
     `StringLike` on `arn:aws:s3:::<bucket>/*`; the condition is never dropped.

## 3. Secrets and parameters: set by NAME, values never in a file

- **No value ever goes in the repository, a template, an output or a log.**
- CloudFormation **generates** the RDS master password, the `academorix_app` password and each
  cache AUTH token, in Secrets Manager.
- **The owner sets** (or the CTO sets with the owner's values) each **SSM SecureString**. Every
  SecureString uses the data key:

  ```
  aws ssm put-parameter --region me-south-1 --type SecureString --key-id alias/academorix-shp-data --name <NAME> --value <typed by the owner>
  ```

  Always in the stack's region (me-south-1 for production). The bulk copy from Infisical takes the
  same region: `packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh --stage
  production --region me-south-1` (default me-central-1; any non-GCC region is refused, except
  `--region eu-south-1 --interim-eu` or `--region eu-west-3 --interim-eu` for the interim EU
  regions, §1a; the manifest's per-row `region`
  is the default and is not rewritten).

  - `/academorix/selfhost/production/secrets/<Name>` for each Encore `secret("Name")`.
    `encore-resources.json` → `secrets` lists all 119 names. **Absent = off:** SSM cannot hold
    an empty value, so a secret whose feature is off is simply not placed. `academorix-up` gives
    every declared name it does not find the value `""` in `SECRET_JSON` (exactly an empty Encore
    secret), so the app boots and that feature's `readAppSecret()` sees it unset: its provider is
    off and refuses with "not configured". Never place the text `unset` or a dummy value instead.
  - `/academorix/selfhost/production/secrets/CloudflareTunnelToken`: the token of the
    production-selfhost tunnel (**token mode**, a remotely managed tunnel; the owner places it). It
    is not an Encore secret: `academorix-up` leaves it out of `SECRET_JSON`, writes it into the tmpfs
    file `/run/academorix/tunnel/token` (mode 0400, owned by uid 65532) and runs
    `cloudflared tunnel … run --token-file /run/tunnel/token`. The token is never on a command line,
    in an environment (the tunnel container gets no env file at all) or in a file on disk. There is
    no `credentials.json` and no local tunnel config. Unset, `academorix-up` stops before touching a
    container.
  - **Tunnel ingress (CTO, through the Cloudflare API, before the first start).** In token mode the
    ingress lives on Cloudflare. The CTO sends `cloudflare/tunnel-ingress.production.json` (hostname
    placeholder replaced) as the `config` body of
    `PUT /accounts/{account_id}/cfd_tunnel/{tunnel_id}/configurations`, with the CTO's own API
    token in a header file (`curl -H @<file>`), never on a command line. **Rule order: the
    `/internal/cron/*` 404 rule FIRST** (`(?i)^/+internal/+cron(/|$)` → `http_status:404`), then the
    app rule, then the catch-all 404. Check with `GET …/configurations` that the first rule is the
    404 one, and that `https://<host>/internal/cron/x` answers 404 from outside.
  - `/academorix/selfhost/production/secrets/CronGatewayKey`: the cron gateway key (CRONS-PROD.md
    §4, option (a)). The same SecureString reaches the app inside `SECRET_JSON` and the scheduler
    as a curl config file. Use 32 or more letters and digits only (it is written into a curl
    config line). While it is unset the scheduler does not start and no cron runs.
  - Optional, **the owner places it**: `/academorix/selfhost/production/sentry-dsn`, the backend's
    Sentry DSN. The host role reads this one name (`ReadOwnParameters`); `academorix-up` writes
    `SENTRY_DSN` plus the value-free tags `SENTRY_ENVIRONMENT=production-selfhost` and
    `SENTRY_RELEASE=<image sha>` into the env file only while it is set. Unset (or unreadable) means
    Sentry off: nothing is written or printed and the start goes on. The backend has no Sentry SDK
    today (`services/runway.yaml` `optOut.sentry`), so the DSN takes effect only once one is added.
  - Optional: `/academorix/selfhost/production/betterstack-heartbeat-url` (the scheduler pings it
    every 5 minutes).
- **Better Stack, by NAME** (§7):
  - `academorix/alerts/betterstack-cloudwatch-url` (Secrets Manager): already exists in the KS
    account for `infra/platform`'s alerts topic. Selfhost reuses it; no new value.
  - Only if log forwarding is switched on: `/academorix/selfhost/production/betterstack/logs-endpoint`
    (SSM String, the ingest URL, no token) and the Secrets Manager entry
    `academorix/selfhost/production/betterstack-logs-token` (the source token, filled by the owner).
- **brand-assets edge reader** (§8 point 5): a person makes one access key for the IAM user
  `academorix-shp-brand-assets-reader` (bootstrap.sh creates the user; neither the user nor a key may be made by CloudFormation) and types it into the
  Worker's two secrets `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` with wrangler. The key opens
  `s3:GetObject` on that one bucket and nothing else. Rotate it yearly.
- **The deploy step writes** `/academorix/selfhost/production/image-tag`, a plain String: the image
  tag the host runs.

At boot and at each deploy, `academorix-up` on the host reads all of them into
`/run/academorix/app.env`. That file is **tmpfs** (memory only), mode 0600, rewritten on every
start and never copied anywhere.

## 4. Deploy a new release

Run in this order. Every step on the host goes through **SSM Run Command**, never SSH.

1. **Build** with part A's image script for target `production`
   (`encore build docker --config infra-config.production.json academorix-backend:<sha>`). It makes
   two local images, `academorix-backend:<sha>` and the migration runner `academorix-migrate:<sha>`,
   and ends with three `ECR-TAG` lines (`build-image.sh --ecr-tags <sha>` prints them alone).
   Always with **`--stack production --env-name production-selfhost`**
   (`infra/selfhost/build-image.sh <sha> --stack production --env-name production-selfhost …`; ACA-3982):
   both images bake that exact name (the backend as its infra config's `env_name`, which the boot check
   reads; no variable sets it; the runner as `/migrations/env-name`). The stack has no default, and
   `build-image.sh` refuses a `--stack production` build unless the generator targets exactly
   `production-selfhost` (and a `--stack staging` build unless exactly `staging-selfhost`), before the
   archive and again on the name the generator wrote, so an image for the wrong stack is never built.
   The host checks it again: `academorix-up` runs the app with
   `-e ACADEMORIX_SELFHOST_ENV_NAME=production-selfhost`, and the boot check refuses an image whose
   baked name differs (§12 "Boot check"); any other name is refused at build.
2. **Push ALL THREE images of the sha** to the ONE repository `academorix/backend-selfhost`, tags
   `<sha>`, `scheduler-<sha>` and `migrate-<sha>`. Tags are immutable: one sha, one tag each,
   forever. The scheduler is built from the same commit (its crontab is generated from it, so the
   scheduler and the gateway's table always agree):

   ```bash
   REGION=me-south-1   # the stack's region: production runs in Bahrain while me-central-1 is impaired
   REPO=<account>.dkr.ecr.$REGION.amazonaws.com/academorix/backend-selfhost
   aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin "${REPO%%/*}"
   docker tag academorix-backend:<sha> "$REPO:<sha>"
   docker build -t "$REPO:scheduler-<sha>" infra/selfhost/scheduler
   docker tag academorix-migrate:<sha> "$REPO:migrate-<sha>"
   docker push "$REPO:<sha>" && docker push "$REPO:scheduler-<sha>" && docker push "$REPO:migrate-<sha>"
   ```

   The repository keeps the last 50 images, about 16 releases of three.
3. **Snapshot RDS first. Every deploy, no exceptions.**

   ```
   aws rds create-db-snapshot --db-instance-identifier academorix-shp-db --db-snapshot-identifier pre-<sha>
   aws rds wait db-snapshot-available --db-snapshot-identifier pre-<sha>
   ```

4. **Migrate** with part A's runner as a **one-shot container** on the host (`docker run --rm`
   with the migration image of the release). It does the following:
   - creates any missing database and the `academorix_app` role;
   - applies each service's migrations in Encore's order;
   - is idempotent and follows the migration-order rule.

   It logs in as the RDS **master user**, whose name is NOT `postgres`: it is the `username` of the
   generated secret `academorix/selfhost/production/rds-master` (`academorix_admin` today). The runner
   never assumes a name; it refuses to start without `DB_ADMIN_USER`. On the host (SSM Run Command), the
   user and both passwords go from Secrets Manager into shell variables and reach the container only as
   `-e NAME` (no value on a command line, nothing printed):

   ```bash
   REGION=me-south-1   # the stack's region (production)
   REPO=<account>.dkr.ecr.$REGION.amazonaws.com/academorix/backend-selfhost
   aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin "${REPO%%/*}" >/dev/null
   DBH=$(aws ssm get-parameter --region $REGION --name /academorix/selfhost/production/endpoints/db-host --query Parameter.Value --output text)
   MS=$(aws secretsmanager get-secret-value --region $REGION --secret-id academorix/selfhost/production/rds-master --query SecretString --output text)
   DB_ADMIN_USER=$(printf '%s' "$MS" | jq -r .username)
   DB_ADMIN_PASSWORD=$(printf '%s' "$MS" | jq -r .password)
   DB_APP_PASSWORD=$(aws secretsmanager get-secret-value --region $REGION --secret-id academorix/selfhost/production/db-app --query SecretString --output text)
   unset MS
   export DB_ADMIN_USER DB_ADMIN_PASSWORD DB_APP_PASSWORD
   docker run --rm -e PGHOST="${DBH%:*}" -e PGPORT="${DBH##*:}" -e PGSSLMODE=require \
     -e ACADEMORIX_SELFHOST=1 -e ACADEMORIX_SELFHOST_ENV_NAME=production-selfhost \
     -e DB_ADMIN_USER -e DB_ADMIN_PASSWORD -e DB_APP_PASSWORD "$REPO:migrate-<sha>"
   unset DB_ADMIN_USER DB_ADMIN_PASSWORD DB_APP_PASSWORD
   ```

   The runner sets the self-host marker and the exact environment name itself, from the name baked
   into its image (step 1), and refuses before any connection when the image is not a
   `production-selfhost` build or the two `-e` values above disagree with it (ACA-3982).

   It must end with `migrate: done, <n> applied, <m> databases`. The admin is `rds_superuser`, not a
   real superuser: the runner creates `academorix_app` as `NOSUPERUSER NOBYPASSRLS`, grants itself
   membership in it (so it may hand the databases to it), and refuses to go on if the app role could
   skip RLS.

   A migration failure stops the release. The old image keeps running, and the snapshot from
   step 3 is the way back.

   **First deploy only (4a): switch the care-files flag ON before the first `academorix-up`.**
   `academorix-up` refuses to start the app unless `files.careFiles.requireScanner` reads exactly
   `true` in the `config` database (§8.6). Once step 4 has created the database, write the global
   override on the host (SSM Run Command). The password goes to psql only through `PGPASSWORD` in
   the environment, never on a command line, and nothing prints it:

   ```bash
   REGION=me-south-1   # the stack's region (production)
   DBH=$(aws ssm get-parameter --region $REGION --name /academorix/selfhost/production/endpoints/db-host --query Parameter.Value --output text)
   DBP=$(aws secretsmanager get-secret-value --region $REGION --secret-id academorix/selfhost/production/db-app --query SecretString --output text)
   PGPASSWORD="$DBP" docker run --rm -i -e PGPASSWORD postgres:18.1-alpine \
     psql -X -v ON_ERROR_STOP=1 "host=${DBH%:*} port=${DBH##*:} dbname=config user=academorix_app sslmode=require" <<'SQL'
   WITH prior AS (
     SELECT value FROM flag_overrides_global WHERE key = 'files.careFiles.requireScanner'
   ),
   upserted AS (
     INSERT INTO flag_overrides_global (key, value, updated_by, updated_at)
     VALUES ('files.careFiles.requireScanner', 'true'::jsonb,
             '00000000-0000-0000-0000-000000000000'::uuid, now())
     ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()
       WHERE flag_overrides_global.value IS DISTINCT FROM EXCLUDED.value
     RETURNING key, value
   )
   INSERT INTO override_history (id, layer, subject, key, before, after, reason, actor,
     idempotency_key, at)
   SELECT gen_random_uuid(), 'global', NULL, u.key, (SELECT value FROM prior), u.value,
          'production-selfhost first boot: care files need a scanner (ACA-3142, RUNBOOK-PROD 8.6), system actor',
          '00000000-0000-0000-0000-000000000000'::uuid, NULL, now()
     FROM upserted u;
   SQL
   unset DBP
   ```

   - `updated_by` and the history `actor` are the nil user, the codebase's system actor for a
     write no person made (config migration 3 and website migration 8 use it the same way).
   - The statement is idempotent: a second run writes nothing, and only a real change gets a
     history row.
   - It must print `INSERT 0 1` the first time. From then on the row holds across every restart and
     deploy; nothing else in this runbook writes it.

   **First deploy in Milan only (4a-eu, the CTO does it): store `residency.interimEu` ON in Milan.**
   The host rule already holds the flag on there (§12: env_name `production-selfhost` AND
   `ACADEMORIX_SELFHOST_REGION=eu-south-1`); the stored row keeps it on and visible in Ops even if
   the host stops saying its region. Right after 4a, the same statement with the flag's key and
   reason, in `REGION=eu-south-1` (Paris: eu-west-3):

   ```bash
   REGION=eu-south-1   # the stack's region (interim production, Milan)
   DBH=$(aws ssm get-parameter --region $REGION --name /academorix/selfhost/production/endpoints/db-host --query Parameter.Value --output text)
   DBP=$(aws secretsmanager get-secret-value --region $REGION --secret-id academorix/selfhost/production/db-app --query SecretString --output text)
   PGPASSWORD="$DBP" docker run --rm -i -e PGPASSWORD postgres:18.1-alpine \
     psql -X -v ON_ERROR_STOP=1 "host=${DBH%:*} port=${DBH##*:} dbname=config user=academorix_app sslmode=require" <<'SQL'
   WITH prior AS (
     SELECT value FROM flag_overrides_global WHERE key = 'residency.interimEu'
   ),
   upserted AS (
     INSERT INTO flag_overrides_global (key, value, updated_by, updated_at)
     VALUES ('residency.interimEu', 'true'::jsonb,
             '00000000-0000-0000-0000-000000000000'::uuid, now())
     ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()
       WHERE flag_overrides_global.value IS DISTINCT FROM EXCLUDED.value
     RETURNING key, value
   )
   INSERT INTO override_history (id, layer, subject, key, before, after, reason, actor,
     idempotency_key, at)
   SELECT gen_random_uuid(), 'global', NULL, u.key, (SELECT value FROM prior), u.value,
          'production-selfhost first boot in the interim EU region: residency.interimEu stored on (ACA-3137, RUNBOOK-PROD 12), system actor',
          '00000000-0000-0000-0000-000000000000'::uuid, NULL, now()
     FROM upserted u;
   SQL
   unset DBP
   ```

   It must print `INSERT 0 1` the first time, and nothing on a second run. Not for a GCC region: there
   the flag stays off.
5. **Point the host at the new tag:**
   `aws ssm put-parameter --region me-south-1 --name /academorix/selfhost/production/image-tag --type String --overwrite --value <sha>`
   (the stack's region).
6. **Restart:** `systemctl restart academorix`, which re-runs `academorix-up`. If it stops with
   `academorix-up: refused: files.careFiles.requireScanner is … on production-selfhost`, the
   care-files flag is OFF, missing or unreadable (§8.6): nothing was pulled, removed or started.
   Fix the flag (step 4a), then restart again.
7. **Smoke:** STARTUP-SMOKE against the production-selfhost hostname. Check that the Better Stack
   monitor is green and, once the backend has a Sentry SDK and `sentry-dsn` is set (§3), that no new
   Sentry issues appear.

## 5. Roll back

- **Image only (the usual case).** Set `image-tag` to the previous sha and restart (§4 steps 5–6).
  This is safe while migrations follow expand / contract, so the old code still runs on the new
  schema.
- **Data.** Use this when a migration damaged data or can't run backwards.
  1. Stop the app: `systemctl stop academorix`.
  2. Rename the live instance to `academorix-shp-db-old-<date>`.
  3. Restore snapshot `pre-<sha>`, or a PITR time inside the 7-day window, to the **same
     identifier** `academorix-shp-db`. The endpoint, and with it the infra-config host, stays the
     same.
  4. Set the old `image-tag` and start.

  This is an emergency procedure. CloudFormation then manages an instance it did not create, so
  the CTO reconciles the stack afterwards (import, or a planned replacement). Keep the renamed
  instance until the CTO says it can go.

## 6. Backup and restore test (monthly, and before go-live)

1. Restore the latest PITR point to `academorix-shp-db-restoretest-<yyyymmdd>`, in the same
   isolated subnets and security group, with deletion protection off.
2. From the host, over SSM, run the repository's restore drill checks against it: every Encore
   database present, migrations at head, and row counts on the key tables within the window.
3. Delete the test instance. Record the result, with date, duration and pass or fail, as a FIG-88
   entry.

A failed restore test blocks the next release.

## 7. Monitoring hooks

- **Better Stack:** these hooks are config only and depend on the account being active.
  - an uptime monitor on the production-selfhost hostname's health path;
  - a heartbeat from the scheduler container every 5 minutes (see CRONS-PROD.md);
  - CloudWatch log group `/academorix/selfhost/production/app` (KMS, 90 days) forwarded like
    `infra/platform`'s `LogForwardingStack` (ACA-2954).
- **CloudWatch alarms** (`AcademorixSelfhostMonitor-production`, all to the SNS topic
  `academorix-shp-alarms`, encrypted with its own key `academorix-shp-alarms`; alarm and OK
  actions both):

  | Alarm                                      | Fires when                                                                    |
  | ------------------------------------------ | ----------------------------------------------------------------------------- |
  | `academorix-shp-db-cpu`                    | RDS CPU > 80 % for 15 min                                                     |
  | `academorix-shp-db-free-storage`           | free storage < 15 % of the allocated size (missing data fires)                |
  | `academorix-shp-db-free-memory`            | freeable memory < 512 MiB for 15 min                                          |
  | `academorix-shp-db-connections`            | connections > 700 for 10 min (`-c rdsConnectionsAlarm=`)                      |
  | `academorix-shp-db-disk-queue`             | disk queue depth > 20 for 15 min                                              |
  | `academorix-shp-cache-<cache>-cpu`         | engine CPU > 80 % for 15 min, per cache                                       |
  | `academorix-shp-cache-<cache>-memory`      | memory > 95 % (allkeys-lru) or > 80 % (noeviction refuses writes when full)   |
  | `academorix-shp-cache-<cache>-connections` | connections > 5000                                                            |
  | `academorix-shp-host-status`               | an EC2 status check failed for 2 min (missing data fires)                     |

  **RDS events** (`academorix-shp-db-events`): availability, backup (a failed or missed automated
  backup), failover, failure, low storage, maintenance, notification, recovery, restoration.
  There is no read replica (single-AZ, owner's choice), so there is no ReplicaLag alarm; add one
  with any replica.
- **Better Stack forwarding, by NAME, never a token in the template:**
  - Alarms: `-c betterStackAlarms=true` subscribes the topic to the Better Stack Amazon
    CloudWatch integration. The URL is the owner-filled Secrets Manager entry
    `academorix/alerts/betterstack-cloudwatch-url` (already used by `infra/platform`'s alerts
    topic), referenced as `{{resolve:secretsmanager:…}}`. **Production is applied with it on.**
  - Logs: **the host's container logs reach Better Stack through the existing CloudWatch path, no
    agent on the host** (reused, CTO 2 Dec: "without it we're blind in production"). All three
    containers (`academorix-app`, `academorix-tunnel`, `academorix-scheduler`) log to the one
    group `/academorix/selfhost/production/app` (awslogs streams `app`, `tunnel`, `scheduler`), all
    as JSON lines with a `level` field: the app (Encore), cloudflared (`--output json`) and
    supercronic (`-json`). `-c betterStackLogs=true` (OFF by default) adds the subscription filter
    (levels `error`, `warn`, `warning`, `fatal`; `FORWARDED_LEVELS`) → Firehose → the Better Stack
    source, like `infra/platform`'s `LogForwardingStack`. The ingest URL is the SSM String
    `/academorix/selfhost/production/betterstack/logs-endpoint`; the token is the Secrets Manager
    entry named by `-c betterStackLogsTokenSecret=` (default
    `academorix/selfhost/production/betterstack-logs-token`), resolved by CloudFormation for
    Firehose: the host never reads it, so `HostRole` gets no new grant. Lines go as the containers
    wrote them: no request body (the app logs none) and no personal data beyond what the app already
    logs. Better Stack is outside the UAE: switch it on only after the sub-processor list and the DPA
    name it for backend logs (owner / CTO). Staging ships with a Vector container instead
    (RUNBOOK.md "Logs to Better Stack").
- **Sentry, by NAME, optional:** the DSN is the SecureString `/academorix/selfhost/production/sentry-dsn`
  (§3; the owner places it; unset = off, no crash, no warning). `academorix-up` hands it to the app as
  `SENTRY_DSN` with `SENTRY_ENVIRONMENT=production-selfhost` and `SENTRY_RELEASE=<image sha>`. The rules
  from AGENTS.md and ADR 0008 apply: no user, no IP, no request body, no screenshots, view hierarchy or
  replay; breadcrumbs and tags value-free. Today the backend has no Sentry SDK
  (`services/runway.yaml` `optOut.sentry`): its errors reach the app log group and Better Stack (§7
  above), and a set DSN waits for an SDK.

## 8. PII rules (special-category data lives here)

1. **Region.** Everything stays in the stack's region, a GCC region only (me-south-1 for
   production while me-central-1 is impaired; §1). The interim EU regions (§1a), eu-south-1
   (Milan) and eu-west-3 (Paris, fallback), are the one exception, by the owner's ruling, under the
   interim EU package the owner signed (FIG-88, 3 Dec). Snapshots and backups are never copied or shared to another region or account.
   A move between regions is a new deploy, never a copy, and needs the owner's word.
2. **Encryption.** RDS, snapshots, caches, buckets, logs, generated secrets, SecureStrings, SNS
   and SQS are all encrypted with the stack CMKs (`academorix-shp-data`,
   `academorix-shp-messaging`), with rotation on.
3. **Medical, safeguarding and messaging data** stay only in their services' databases, with RLS
   ENABLE + FORCE as on Encore Cloud. Each service's `AGENTS.md` PII table applies unchanged.
4. **No PII in logs.**
   - The app logs only what Encore's structured logger already emits; no request bodies.
   - RDS logs statements without bound values (`log_parameter_max_length=0`).
   - cloudflared logs carry no bodies.
   - Never paste the env file, `docker inspect` output or `env` output into a ticket, chat or log.
5. **Buckets.** All are private, reached by signed URLs. `brand-assets` is declared `public: true`
   in Encore; here it stays **private** (CTO ruling, 2 Dec) and its public logos are served by the
   **edge reader**, `edge-reader/` (Cloudflare Worker `academorix-shp-brand-assets`):
   - GET and HEAD only, one bucket, object keys only (no listing, no `..`, no write);
   - each S3 GET is SigV4-signed with the IAM user `academorix-shp-brand-assets-reader`, whose
     policy allows `s3:GetObject` on that bucket and `kms:Decrypt` only through S3 for that bucket;
   - found objects are cached at the edge (`CACHE_SECONDS`, default one day); S3's 403 and 404
     both answer a bare 404, any other S3 error a 502, and no `x-amz-*` header leaves the Worker;
   - **not deployed by this branch.** The CTO deploys it after the data stack exists (steps in
     `edge-reader/wrangler.jsonc`), attaches the route (placeholder `brand-selfhost.academorix.com`)
     and sets that host as brand-assets' `public_base_url` in the production infra-config;
   - only brand assets (logos, academy brand images) belong in this bucket: never a child's photo
     or any personal file.
6. **Upload scanning.** `care-files` uploads are malware-scanned on Encore Cloud through
   `infra/platform`'s `UploadScanStack` (GuardDuty Malware Protection). Production-selfhost needs
   the same on `academorix-shp-care-files-<account>` **before real uploads.** This is a
   follow-up. Until then two guards fail closed (ACA-3142):
   - **Bring-up guard.** `academorix-up` reads the global override
     `files.careFiles.requireScanner` by name from the `config` database. It uses a one-off
     `postgres:18.1-alpine` psql, with the password passed only through `PGPASSWORD` in the
     environment. It starts the app only when the value is exactly `true`. OFF, a missing row, a
     missing `endpoints/db-host` parameter or an unreadable database each print one stderr line
     naming the flag and exit 1, before any container is pulled, removed or started. The flag row is
     written once, at first deploy (§4 step 4a).
   - **App guard.** On a self-host (`ACADEMORIX_SELFHOST=1`, which `academorix-up` sets, or an
     environment named `*selfhost*`), the files service refuses every care-file write whatever the
     flag says. It logs an error naming the flag, and at boot it logs an ERROR when the flag is OFF or
     unreadable.
   - **No production override.** `ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER` is staging-only
     (RUNBOOK.md, "Care files"). `academorix-up` never passes it, and the app ignores it on
     production with a warning.

   Turning the flag OFF does not stop a running app. The next restart refuses, and the app guard
   holds in the meantime.
7. **Access.** Only SSM Session Manager; sessions are logged. No SSH, no bastion, no public
   database.

## 9. Open points (decide before production)

1. **Crons.** The CTO said yes to the cron gateway (2 Dec); lane k2-crongw builds it. This branch
   adds the scheduler container and the tunnel's 404 rule (CRONS-PROD.md §4). Production needs the
   gateway landed and `CronGatewayKey` set.
2. **SNS envelope.** Raw message delivery is off (the SNS envelope is kept). Confirm on a staging
   AWS run that Encore's `aws_sns_sqs` consumer reads it before production traffic.
3. **brand-assets edge reader** deployed (§8 point 5) and **upload scanning** (§8 point 6).
4. **One host means no HA.** A host or AZ failure is an outage until the instance is replaced.
   RDS and the caches are single-AZ too: the owner chose Multi-AZ off.
5. **Bootstrap** (§2): prepared under `bootstrap/`, awaiting the owner's yes. For production run it
   with `me-south-1`, after the region is enabled for the account.
6. **Inbound email in me-south-1.** SES Mail Manager is offered in me-south-1 (since December 2025),
   but its optional TLS / mTLS ingress and the Lambda / Bounce rule actions are not (AWS, April
   2026). The assistant's inbound email channel is off on this stack: it uses classic SES receiving
   and is switched by `EMAIL_ASSISTANT_INBOUND` in `services/platform/service-kit/env-config.ts`
   (every entry empty = off). It stays off here until a separate decision.

## 10. The apply gate

- **Agents:** synth only. Changes under `infra/selfhost/` follow the gate-path approval the owner
  gave for this plan.
- **CTO:** reviews the synth and the cron design, then applies staging (part A).
- **Production** is applied only after:
  1. the owner's own word, recorded as a FIG-88 entry;
  2. a green restore test (§6);
  3. the cron gateway landed (§9 point 1), and the care-files flag row set ON before the first
     `academorix-up` (§4 step 4a; ACA-3142's app guard in the deployed sha);
  4. the selfhost bootstrap, run after the owner's yes (§2);
  5. both first-apply checks green at the staging apply, recorded in FIG-88 (§2 point 5: ECR pull
     with decrypt-only key access, S3 with the bucket-ARN encryption context).

  The person who applies it runs `cdk deploy` in this order, every time with the same context
  (`-c account=<KS account id> -c region=me-south-1`, plus any override from §1):
  1. `AcademorixSelfhostData-production`
  2. `AcademorixSelfhostPubsub-production-1` to `-5`
  3. `AcademorixSelfhostApp-production`
  4. `AcademorixSelfhostMonitor-production`, with `-c betterStackAlarms=true`

  ```bash
  CTX="-c account=<KS account id> -c region=me-south-1"   # plus -c azs= / -c instanceType= / -c rdsInstanceType= / -c cacheNodeType= / -c pgMajor= if §1 needs them
  pnpm --filter @academorix/infra-selfhost exec cdk deploy AcademorixSelfhostData-production $CTX
  pnpm --filter @academorix/infra-selfhost exec cdk deploy 'AcademorixSelfhostPubsub-production-*' $CTX
  pnpm --filter @academorix/infra-selfhost exec cdk deploy AcademorixSelfhostApp-production $CTX
  pnpm --filter @academorix/infra-selfhost exec cdk deploy AcademorixSelfhostMonitor-production $CTX -c betterStackAlarms=true
  ```

  A deploy without `-c region=me-south-1` targets me-central-1: never mix the two for one stack set.
  **Interim EU (§1a):** `CTX="-c account=<KS account id> -c region=eu-south-1 -c interimEu=true"`
  (Milan; Paris: `-c region=eu-west-3`).
  Each stack then prints the interim EU hosting warning, which is expected. Deploy without `--strict`.
  Personal data is served from the EU under the owner-signed interim package (FIG-88, 3 Dec).

  The tunnel ingress (`cloudflare/tunnel-ingress.production.json`, with the 404 rule for
  `/internal/cron/*` before the app rule) is set by the CTO through the Cloudflare API (§3) with the
  tunnel, before the first start; the tunnel token is in `secrets/CloudflareTunnelToken`.

## 11. Assistant inbound mail (ACA-3137, in the configured self-host region)

CTO ruling 2 Dec (FIG-88): the Academorix Assistant's inbound email stays **in the configured
self-host region** (the stack's `-c region`): SES Mail Manager in that region receives it, and the
bucket, the writer role's `kms:ViaService` and the rule-set ARN all name it; nothing is fixed to one
region. The ACA-2738 SES receipt-rule / SNS path is dropped and its code removed. Before the first
apply in a region the CTO checks that it offers SES Mail Manager (the interim EU package, owner-signed
3 Dec, covers eu-south-1). Code: `src/mail-ingress.ts` (CDK), the app side in
`services/academorix/assistant/src/modules/ai_consent/functions/channels/` (`email.ts`,
`email-rule.ts`, `mail-store.ts`, `dmarc.ts`).

**What synth builds** (Data stack, only with `-c mailInboundAddress=<address>`; without it nothing):

| Piece | Setting |
| --- | --- |
| Ingress point `academorix-shp-assistant-mail` | OPEN (public MX), TLS REQUIRED, no archive |
| Traffic policy | DEFAULT DENY; one ALLOW: recipient EQUALS the address; messages over 10 MB refused |
| Rule set | one rule: recipient EQUALS the address AND SPF PASS AND DKIM PASS → its **only** action, WriteToS3 (prefix `inbound`, SSE-KMS with the data key, failure DROP). Mail matching no rule is not stored |
| Bucket `academorix-shp-assistant-mail-<account>` | block all public access, owner-enforced, TLS only, SSE-KMS (data key + bucket key), **unversioned**, lifecycle: expire after **1 day** (S3's shortest), abort uploads after 1 day; bucket policy: only the writer role may `s3:PutObject`; RETAIN (no object-emptying custom resource), except in the move-back EU teardown (§1b step 3: `Delete`, emptied by name first) |
| Writer role (SES) | trust: `ses.amazonaws.com`, `aws:SourceAccount` = the account, `aws:SourceArn` like `arn:aws:ses:<region>:<account>:mailmanager-rule-set/*`; `s3:PutObject` on `inbound/*`, `kms:Encrypt` + `kms:GenerateDataKey` on the data key via `s3.<region>` for this bucket only; selfhost boundary |
| Host role | `s3:ListBucket` with `s3:prefix` = `inbound/`, `s3:GetObject` + `s3:DeleteObject` on `inbound/*`, `kms:Decrypt` via `s3.<region>` for this bucket only. Never `s3:PutObject` |
| Host metadata | IMDSv2 required, hop limit 2 (the app container signs its S3 calls with the instance role, in the region `academorix-up` hands it as `AWS_REGION`) |

No Lambda or custom resource (the KS account blocks Lambda; `no-lambda.test.ts` synthesises every
region with the mail context too), no SNS, no new KMS key, nothing outside the stack's region. The
boundary and the CloudFormation execution policy (both pairs) add `ses:*`, region-locked to the same
regions as every other service there.

**Retention.** The app polls `inbound/` every minute (cron `assistant-email-inbound`, through the
cron gateway on the self-host) and deletes each object right after its parse, whatever the outcome.
The 1-day lifecycle is the backstop for an object the app could not read. Nothing logs an address,
subject, body or object key.

**Verdicts.** The assistant answers only mail that passes SPF, DKIM **and DMARC** with no failed
spam / virus scan. Mail Manager gives SPF and DKIM verdicts only (the rule stores only mail that
passes both); it has **no DMARC pass result** and **no spam / virus verdict** without a paid Email
Add-on. CTO ruling 3 Dec (ACA-3137): **DMARC is computed in the app**
(`services/academorix/assistant/.../channels/dmarc.ts`): the Return-Path domain (SPF) or every DKIM
`d=` (DKIM) aligned with the From domain per the `_dmarc` TXT record (organisational-domain
fallback, relaxed / strict per `aspf` / `adkim`); no record, a DNS error or a timeout means never
answered. **Attachments are not processed** (counted only, never decoded, stored or sent), which
meets the scan requirement: no add-on is bought.

**Owner / CTO steps (names only; nothing here is applied by an agent):**

1. Choose the address on a domain or subdomain used for nothing else (for example
   `ai@<inbound subdomain>`), and synth/deploy the Data stack with
   `-c mailInboundAddress=<address>` (with the apply gate, §10), in the stack's region.
2. DNS (Cloudflare, the inbound subdomain): **MX**, priority 10, target = the stack output
   `AssistantMailIngressARecord` (the ingress point's A record). No other record points mail
   elsewhere. Keep the existing SPF / DKIM / DMARC records of the sending domain unchanged.
3. Set the entry of `EMAIL_ASSISTANT_INBOUND` that production-selfhost resolves to (`emailEnvKey`) in
   `services/platform/service-kit/env-config.ts` to `{ address, bucket: <output AssistantMailBucket>, prefix: <output AssistantMailPrefix> }` (names,
   not secrets) and deploy. Any empty value keeps the channel off (the default: inbound mail is OFF).
4. First-apply checks (CTO): send a test mail from a mailbox that passes SPF + DKIM; confirm one
   object appears under `inbound/` and is gone within two minutes (the poll deleted it); confirm
   a mail to any other recipient is refused at SMTP (traffic policy); confirm the writer role was
   assumed (CloudTrail `AssumeRole` by `ses.amazonaws.com`). Download that object once before the
   poll deletes it (or with the poll paused) and confirm its **first header line is the
   `Return-Path:`** Mail Manager prepends: the in-app DMARC trusts the Return-Path only there (a
   different layout makes SPF alignment count for nothing, fail closed; DKIM alignment still works).
5. `ai.channels.email` stays OFF in production until the residency register has the
   `assistantInboundMail` row (ACA-3152) and the first-apply checks above pass.

## 12. Interim EU hosting (eu-south-1 Milan, eu-west-3 Paris; ACA-3137)

The owner chose AWS EU as an INTERIM production place (owner via the CTO, FIG-88, 3 Dec 2026): Milan
(eu-south-1) first, Paris (eu-west-3) kept as the fallback (§1a). The owner signed the interim EU
package the same day: real academy data may be imported (the Oryx import included), and medical stays
on. The code only says where it runs; it refuses nothing:

| What | Where | Behaviour |
| --- | --- | --- |
| Environment name (pinned) | `env_name` **`production-selfhost`** in the production image's infra config: build it with `infra/selfhost/build-image.sh <sha> --stack production --env-name production-selfhost` (`gen-infra-config.mjs`; its default is `staging-selfhost`, which a `--stack production` build refuses) | The forced-on rule needs BOTH a self-hosted environment name AND an EU `ACADEMORIX_SELFHOST_REGION`; either alone leaves `residency.interimEu` as stored (off by default). Tested: `services/platform/service-kit/__tests__/residency-interim-rule.test.ts`. |
| Boot check | every service's `encore.service.ts` calls `assertSelfhostBoot` (`services/platform/service-kit/selfhost-boot.ts`, `selfhostBootRefusal` in the region model; ACA-3982) | The app refuses to start (one `[selfhost-boot]` error, nothing served) when `ACADEMORIX_SELFHOST=1` runs under any name but exactly `production-selfhost` / `staging-selfhost`, when one of those names runs without exactly `ACADEMORIX_SELFHOST=1`, when the variable holds any other value, or when `ACADEMORIX_SELFHOST_ENV_NAME` is set (even empty) and is not exactly the image's baked name (`host_env_name_mismatch`). `academorix-up` sets it to `production-selfhost` and the staging compose to `staging-selfhost`, so an image built under the other name never boots on either host. |
| Host region | `academorix-up` passes `-e ACADEMORIX_SELFHOST_REGION="$REGION"` (the stack's region from `-c region`, `src/app-stack.ts`) | The backend reads it (`services/platform/service-kit/selfhost-region.ts`). Unset or a GCC region: nothing changes. |
| Region entries | `INTERIM_REGION_REGISTRY` keys `eu-milan` (eu-south-1) and `eu-paris` (eu-west-3) (`packages/academorix/domain/src/core/platform/data-regions.ts`) | A self-hosted env in eu-south-1 or eu-west-3 reports the `uae` region id (academies keep their region) with that cloud region, hosting "Helsinki, Finland" or "Paris, France" and the `uae` processor policy copied use for use (nothing extra allowed; `in_region` rows inside the cell). The active entry is always the running one. |
| Flag | `residency.interimEu` (`packages/academorix/api/src/core/flags.ts`), off by default everywhere | config holds it ON while the host rule applies (a stored OFF does not turn it off there); an operator can switch it ON anywhere. Ops lists it and shows a banner on every page naming the running region. |
| Startup line | backend log, once per process | `Interim EU hosting (Milan, eu-south-1)` (or `(Paris, eu-west-3)`; fields: code, region, flag; no personal data). |
| Imports | every importer | Run as anywhere else (owner signed, 3 Dec). |
| Region display | `residencyDisplay` (`packages/academorix/domain/src/core/platform/residency-display.ts`), words in the `residency` locale namespace (`packages/academorix/domain/assets/lang/<locale>/residency.json`, en + ar) | The running EU region "Active (temporary)", then the UAE, Bahrain and Saudi Arabia "Paused due to current circumstances". |
| Public status | `GET /platform/residency` (config service, `services/platform/config/src/modules/residency`), no auth, no tenant, `Cache-Control: public, max-age=300` | Exactly `{ active: { key, labelKey, providerRegion, temporary }, paused: [ { key, labelKey } ] }`: Milan (or Paris) active and temporary, the UAE, Bahrain and Saudi Arabia paused; off interim hosting the cell's own region, not temporary, nothing paused. No personal data, tenant data or hostname. |
| /trust | read at request time from `GET /platform/residency` on the landing's `ACADEMORIX_API_URL` (ISR, five minutes; no build variable) | API up: the map shows the running EU place (its flag and pin, not the UAE's or Doha's) and the region display under it; the hub's flag follows. API down: "Academy data is hosted in one location at a time." with a link to the current status, and no Gulf region shown as where data is. The page's prose is content and changes with the signed texts (eutexts lane). |
| Console / Ops | `GET /signup/data-regions` `cellInterim`, `GET /support/operator/flags` `interimRegion` | The console's and Ops' "data hosted in" chips and the Ops banner follow the running region. |
| residency.json | `pnpm academorix gen residency-list --interim eu-milan --out <file>` | The same list plus `hostedIn` (Milan, eu-south-1) and `regions` (the display, en + ar words). The committed file stays the default list. |

Email has no region setting of its own: SES sends from the cell's active region (`email.ses.region` =
`EnvConfig.activeRegion`, `activeCloudRegion` in the region model, ACA-3982). With no known host region a
self-host sends no email (`region_unknown`). Inbound email is off.
