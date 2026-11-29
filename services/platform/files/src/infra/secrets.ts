// Secrets of this service, declared in one place. Read one only through readAppSecret (services/lib/secrets.ts).
import { secret } from "encore.dev/config";

export const scanAwsAccessKeyId = secret("ScanAwsAccessKeyId");

export const scanAwsSecretAccessKey = secret("ScanAwsSecretAccessKey");

export const videoBucketAwsAccessKeyId = secret("VideoBucketAwsAccessKeyId");

export const videoBucketAwsSecretAccessKey = secret("VideoBucketAwsSecretAccessKey");
