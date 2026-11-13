import {
  Aws,
  CfnOutput,
  Duration,
  RemovalPolicy,
  Size,
  Stack,
  Tags,
  type StackProps,
} from "aws-cdk-lib";
import * as batch from "aws-cdk-lib/aws-batch";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecr from "aws-cdk-lib/aws-ecr";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as iam from "aws-cdk-lib/aws-iam";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import type { Construct } from "constructs";

import { names, type WorkerStackConfig } from "./config.ts";

/*
 * The video analysis worker's AWS side, one stack per environment (ADR 0045):
 *
 * - Network: one VPC with public subnets only, no NAT gateway (about US$35 a month idle each), an
 *   S3 gateway endpoint (free; the weights stay on AWS's network) and a security group with no
 *   inbound rule and HTTPS-only outbound. Instances get a public address for outbound calls (ECR,
 *   ECS, CloudWatch, the presigned UAE bucket URLs, the Encore callback) and accept nothing in.
 * - AWS Batch on EC2 GPUs: a spot compute environment (SPOT_CAPACITY_OPTIMIZED) first, an
 *   on-demand one second, both from 0 vCPU (nothing runs, nothing is billed, while no video waits)
 *   to a bounded maximum. One job definition: 1 GPU, a default 6-hour attempt (the service sets
 *   ~3x the video's length per job), retried only when a spot host is reclaimed. The ECS agent
 *   removes a stopped container (and its writable layer: the temporary video, should the worker
 *   be killed before its own cleanup) after 1 minute instead of 3 hours.
 * - The image in ECR in this region (scan on push, immutable tags, a lifecycle rule).
 * - Model weights in a private S3 bucket in this region (not personal data; SSE-S3, all public
 *   access blocked, TLS only, versioned); the job role may read only `models/*`, only through the
 *   gateway endpoint. The worker checks their sha256 (`WEIGHTS_SHA256`) before it reads any video.
 * - Logs: CloudWatch, 30 days. The worker logs steps and codes, never a URL or video content.
 * - The submit role the Encore service assumes: SubmitJob on this queue and definition,
 *   DescribeJobs, TerminateJob on jobs tagged component=video-worker only — trusted only by the
 *   video-analysis service's own role.
 * - The AWS Budget (alerts at 50 / 80 / 100%) lives in `VideoBudgetStack` (us-east-1), because
 *   AWS::Budgets::Budget isn't available in every region's CloudFormation.
 *
 * No academy data is stored here: the worker gets presigned URLs to the UAE bucket from the
 * Encore service and deletes its temporary files when the job ends.
 */

export interface WorkerStackProps extends StackProps {
  config: WorkerStackConfig;
}

export class VideoWorkerStack extends Stack {
  readonly jobQueue: batch.JobQueue;
  readonly jobDefinition: batch.EcsJobDefinition;
  readonly submitRole: iam.Role;
  readonly repository: ecr.Repository;
  readonly weights: s3.Bucket;

  constructor(scope: Construct, id: string, props: WorkerStackProps) {
    super(scope, id, props);
    const c = props.config;
    const n = names(c.stage);

    Tags.of(this).add("app", "academorix");
    Tags.of(this).add("component", "video-worker");
    Tags.of(this).add("env", c.stage);
    Tags.of(this).add("managed-by", "cdk");

    // --- network: public subnets, no NAT, S3 gateway endpoint ---------------------------------
    const vpc = new ec2.Vpc(this, "Vpc", {
      ipAddresses: ec2.IpAddresses.cidr("10.42.0.0/16"),
      maxAzs: 3,
      natGateways: 0,
      subnetConfiguration: [
        {
          name: "public",
          subnetType: ec2.SubnetType.PUBLIC,
          cidrMask: 20,
          mapPublicIpOnLaunch: true,
        },
      ],
      gatewayEndpoints: { S3: { service: ec2.GatewayVpcEndpointAwsService.S3 } },
      restrictDefaultSecurityGroup: true,
    });
    const s3Endpoint = vpc.node.findChild("S3") as ec2.GatewayVpcEndpoint;

    const sg = new ec2.SecurityGroup(this, "WorkerSg", {
      vpc,
      allowAllOutbound: false,
      description: "Academorix video worker: no inbound, HTTPS out only",
    });
    sg.addEgressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), "HTTPS (ECR, ECS, logs, S3, callback)");

    // Encrypted root volume for the temporary video and frames; containers can't reach IMDS
    // (hop limit 1), so a job can only use its own job role, never the instance's. Batch needs
    // MIME multi-part user data; ours shortens how long the ECS agent keeps a stopped container
    // (default 3 h): the worker deletes its files on SIGTERM, this covers a SIGKILL.
    const userData = new ec2.MultipartUserData();
    const ecsConfig = ec2.UserData.forLinux();
    ecsConfig.addCommands("echo ECS_ENGINE_TASK_CLEANUP_WAIT_DURATION=1m >> /etc/ecs/ecs.config");
    userData.addUserDataPart(ecsConfig, ec2.MultipartBody.SHELL_SCRIPT, true);
    const launchTemplate = new ec2.LaunchTemplate(this, "WorkerLaunchTemplate", {
      userData,
      requireImdsv2: true,
      httpPutResponseHopLimit: 1,
      blockDevices: [
        {
          deviceName: "/dev/xvda",
          volume: ec2.BlockDeviceVolume.ebs(100, {
            encrypted: true,
            volumeType: ec2.EbsDeviceVolumeType.GP3,
            deleteOnTermination: true,
          }),
        },
      ],
    });

    // --- image, weights, logs ---------------------------------------------------------------
    this.repository = new ecr.Repository(this, "Repository", {
      repositoryName: n.repository,
      imageScanOnPush: true,
      imageTagMutability: ecr.TagMutability.IMMUTABLE,
      encryption: ecr.RepositoryEncryption.AES_256,
      removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [
        {
          rulePriority: 1,
          description: "Untagged layers go after 7 days",
          tagStatus: ecr.TagStatus.UNTAGGED,
          maxImageAge: Duration.days(7),
        },
        {
          rulePriority: 2,
          description: "Keep the 20 most recent images",
          tagStatus: ecr.TagStatus.ANY,
          maxImageCount: 20,
        },
      ],
    });

    this.weights = new s3.Bucket(this, "Weights", {
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      versioned: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [{ noncurrentVersionExpiration: Duration.days(90) }],
    });

    const logGroup = new logs.LogGroup(this, "Logs", {
      logGroupName: n.logGroup,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    // --- the job's own role: read the weights, nothing else -----------------------------------
    const jobRole = new iam.Role(this, "JobRole", {
      assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
      description: "Academorix video worker job: read the model weights only",
    });
    jobRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["s3:GetObject"],
        resources: [this.weights.arnForObjects("models/*")],
        conditions: { StringEquals: { "aws:SourceVpce": s3Endpoint.vpcEndpointId } },
      }),
    );

    // --- compute: spot first, on-demand second, both scale to zero ----------------------------
    const instanceTypes = c.instanceTypes.map((t) => new ec2.InstanceType(t));
    const common = {
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      securityGroups: [sg],
      launchTemplate,
      instanceTypes,
      useOptimalInstanceClasses: false,
      minvCpus: 0,
      maxvCpus: c.maxVcpus,
      images: [{ imageType: batch.EcsMachineImageType.ECS_AL2023_NVIDIA }],
      updateToLatestImageVersion: true,
    } satisfies Partial<batch.ManagedEc2EcsComputeEnvironmentProps>;
    const spot = new batch.ManagedEc2EcsComputeEnvironment(this, "Spot", {
      ...common,
      computeEnvironmentName: `academorix-video-spot-${c.stage}`,
      spot: true,
      allocationStrategy: batch.AllocationStrategy.SPOT_CAPACITY_OPTIMIZED,
    });
    const onDemand = new batch.ManagedEc2EcsComputeEnvironment(this, "OnDemand", {
      ...common,
      computeEnvironmentName: `academorix-video-ondemand-${c.stage}`,
      spot: false,
      allocationStrategy: batch.AllocationStrategy.BEST_FIT_PROGRESSIVE,
    });

    this.jobQueue = new batch.JobQueue(this, "Queue", {
      jobQueueName: n.jobQueue,
      priority: 1,
      computeEnvironments: [
        { computeEnvironment: spot, order: 1 },
        { computeEnvironment: onDemand, order: 2 },
      ],
    });

    this.jobDefinition = new batch.EcsJobDefinition(this, "JobDefinition", {
      jobDefinitionName: n.jobDefinition,
      // The default attempt limit; SubmitJob sets ~3x the video's length per job.
      timeout: Duration.hours(6),
      // 2 retries, only when a spot host is reclaimed; any other failure ends the job.
      retryAttempts: 3,
      retryStrategies: [
        batch.RetryStrategy.of(batch.Action.RETRY, batch.Reason.SPOT_INSTANCE_RECLAIMED),
        batch.RetryStrategy.of(batch.Action.EXIT, batch.Reason.custom({ onReason: "*" })),
      ],
      propagateTags: true,
      container: new batch.EcsEc2ContainerDefinition(this, "Container", {
        image: ecs.ContainerImage.fromEcrRepository(this.repository, c.imageTag),
        cpu: 3,
        memory: Size.mebibytes(14_336),
        gpu: 1,
        user: "10001",
        jobRole,
        logging: ecs.LogDriver.awsLogs({ logGroup, streamPrefix: "job" }),
        environment: {
          WEIGHTS_BUCKET: this.weights.bucketName,
          WEIGHTS_KEY: c.weightsKey,
          WEIGHTS_SHA256: c.weightsSha256,
          WORKER_DETECTOR: "rf-detr",
        },
      }),
    });

    // --- the role the Encore service assumes to submit, watch and stop jobs -------------------
    this.submitRole = new iam.Role(this, "SubmitRole", {
      roleName: n.submitRole,
      assumedBy: new iam.ArnPrincipal(c.encoreServiceRoleArn),
      maxSessionDuration: Duration.hours(1),
      description: "Academorix video-analysis (Encore): submit, describe and stop video jobs",
    });
    const jobDefArn = (suffix: string) =>
      Stack.of(this).formatArn({
        service: "batch",
        resource: "job-definition",
        resourceName: `${n.jobDefinition}${suffix}`,
      });
    this.submitRole.addToPolicy(
      new iam.PolicyStatement({
        sid: "SubmitToTheVideoQueue",
        actions: ["batch:SubmitJob"],
        resources: [this.jobQueue.jobQueueArn, jobDefArn(""), jobDefArn(":*")],
      }),
    );
    this.submitRole.addToPolicy(
      new iam.PolicyStatement({
        sid: "WatchJobs",
        // DescribeJobs has no resource-level permissions.
        actions: ["batch:DescribeJobs"],
        resources: ["*"],
      }),
    );
    this.submitRole.addToPolicy(
      new iam.PolicyStatement({
        sid: "StopJobs",
        actions: ["batch:TerminateJob"],
        resources: [
          Stack.of(this).formatArn({ service: "batch", resource: "job", resourceName: "*" }),
        ],
        // Only video jobs (BatchRunner submits them with this tag), never another Batch workload
        // sharing the account and region.
        conditions: { StringEquals: { "aws:ResourceTag/component": "video-worker" } },
      }),
    );

    // The cost guard (AWS Budgets) is its own stack in us-east-1: AWS::Budgets::Budget is not a
    // CloudFormation resource in me-central-1 (budget-stack.ts).

    new CfnOutput(this, "JobQueueName", { value: n.jobQueue });
    new CfnOutput(this, "JobDefinitionName", { value: n.jobDefinition });
    new CfnOutput(this, "SubmitRoleArn", { value: this.submitRole.roleArn });
    new CfnOutput(this, "RepositoryUri", { value: this.repository.repositoryUri });
    new CfnOutput(this, "WeightsBucketName", { value: this.weights.bucketName });
    new CfnOutput(this, "WeightsUploadCommand", {
      value: `aws s3 cp weights.pt s3://${this.weights.bucketName}/${c.weightsKey} --region ${Aws.REGION}`,
    });
  }
}
