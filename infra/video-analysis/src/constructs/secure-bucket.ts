import { Duration, RemovalPolicy } from "aws-cdk-lib";
import type * as kms from "aws-cdk-lib/aws-kms";
import * as s3 from "aws-cdk-lib/aws-s3";
import { Construct } from "constructs";

/*
 * Mirrored from infra/platform/src/constructs/secure-bucket.ts (ADR 0044 §6; copied, not imported:
 * see common.ts). Keep it in step with the platform's.
 *
 * The only way this app makes an S3 bucket (ADR 0044 §6). Every bucket: all public access blocked,
 * object ownership enforced (no ACLs), TLS 1.2+ only (a bucket policy denies plain HTTP), encrypted
 * (KMS with our key, or SSE-S3 where a service can't use KMS), versioned, a lifecycle (old versions
 * and failed multipart uploads expire), and server access logs into the stack's log bucket.
 * The log bucket is the one exception to access logging (it is the sink) and uses SSE-S3, the only
 * encryption S3 server access logging delivers into.
 */

export interface SecureBucketProps {
  /** A customer managed key, or undefined for SSE-S3. */
  encryptionKey?: kms.IKey;
  /** Where server access logs go (`LogBucket`). */
  logBucket: s3.IBucket;
  /** Extra lifecycle rules (the defaults below always apply). */
  lifecycleRules?: s3.LifecycleRule[];
  /** Days a replaced or deleted version is kept. */
  noncurrentDays?: number;
  /** Keep the bucket when the stack is deleted (production data). */
  retain: boolean;
  bucketName?: string;
  /** Needed by GuardDuty Malware Protection (it asks S3 to send object events to EventBridge). */
  eventBridgeEnabled?: boolean;
}

export class SecureBucket extends Construct {
  readonly bucket: s3.Bucket;

  constructor(scope: Construct, id: string, props: SecureBucketProps) {
    super(scope, id);
    this.bucket = new s3.Bucket(this, "Bucket", {
      bucketName: props.bucketName,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      minimumTLSVersion: 1.2,
      versioned: true,
      ...(props.encryptionKey
        ? {
            encryption: s3.BucketEncryption.KMS,
            encryptionKey: props.encryptionKey,
            bucketKeyEnabled: true,
          }
        : { encryption: s3.BucketEncryption.S3_MANAGED }),
      serverAccessLogsBucket: props.logBucket,
      serverAccessLogsPrefix: `${id.toLowerCase()}/`,
      eventBridgeEnabled: props.eventBridgeEnabled,
      lifecycleRules: [
        {
          id: "tidy",
          abortIncompleteMultipartUploadAfter: Duration.days(7),
          noncurrentVersionExpiration: Duration.days(props.noncurrentDays ?? 90),
          expiredObjectDeleteMarker: true,
        },
        ...(props.lifecycleRules ?? []),
      ],
      removalPolicy: props.retain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      autoDeleteObjects: false,
    });
  }
}

export interface LogBucketProps {
  /** Days access logs are kept. */
  retentionDays: number;
  retain: boolean;
}

/** The access-log sink: private, SSE-S3, TLS only, versioned, expiring. */
export class LogBucket extends Construct {
  readonly bucket: s3.Bucket;

  constructor(scope: Construct, id: string, props: LogBucketProps) {
    super(scope, id);
    this.bucket = new s3.Bucket(this, "Bucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      minimumTLSVersion: 1.2,
      versioned: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      lifecycleRules: [
        {
          id: "expire-logs",
          expiration: Duration.days(props.retentionDays),
          noncurrentVersionExpiration: Duration.days(7),
          abortIncompleteMultipartUploadAfter: Duration.days(1),
        },
      ],
      removalPolicy: props.retain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });
  }
}
