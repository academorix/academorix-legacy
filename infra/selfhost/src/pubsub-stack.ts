// Academorix file contract:
// Purpose: the Encore Pub/Sub of production-selfhost (ACA-3137 part B) as SNS topics and SQS queues (one queue + dead-letter queue per subscription), generated from encore-resources.json and split across stacks under CloudFormation's 500-resource limit.
// Boundary: names are deterministic (config.ts) so the infra-config generator needs no AWS lookup; every topic and queue is encrypted with the data stack's messaging key; nothing here is public.
// Runtime: node (CDK synth)
// Governing contract: infra/selfhost/RUNBOOK-PROD.md
import { Duration, Stack, type StackProps } from "aws-cdk-lib";
import type * as kms from "aws-cdk-lib/aws-kms";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subs from "aws-cdk-lib/aws-sns-subscriptions";
import * as sqs from "aws-cdk-lib/aws-sqs";
import type { Construct } from "constructs";

import { dlqName, queueName, topicName } from "./config.ts";
import { pascal, tagSelfhost } from "./data-stack.ts";
import type { EncoreSubscription, EncoreTopic } from "./resources.ts";

/** One topic and the subscriptions on it (they always live in the same stack). */
export interface TopicGroup {
  topic: EncoreTopic;
  subscriptions: EncoreSubscription[];
}

/** Props of {@link SelfhostPubsubStack}. */
export interface SelfhostPubsubStackProps extends StackProps {
  groups: TopicGroup[];
  messagingKey: kms.IKey;
}

/** CloudFormation resources one subscription costs: queue + DLQ, a TLS-only policy on each, the SNS subscription. */
export const RESOURCES_PER_SUBSCRIPTION = 5;
/** CloudFormation resources one topic costs: the topic and its TLS-only topic policy. */
export const RESOURCES_PER_TOPIC = 2;

/**
 * Packs topic groups into chunks of at most `budget` resources (a topic costs
 * {@link RESOURCES_PER_TOPIC}, each subscription {@link RESOURCES_PER_SUBSCRIPTION}), keeping the
 * generated order so chunks stay stable.
 */
export function packGroups(groups: TopicGroup[], budget: number): TopicGroup[][] {
  const chunks: TopicGroup[][] = [];
  let current: TopicGroup[] = [];
  let used = 0;
  for (const g of groups) {
    const cost = RESOURCES_PER_TOPIC + g.subscriptions.length * RESOURCES_PER_SUBSCRIPTION;
    if (cost > budget)
      throw new Error(`topic ${g.topic.name} alone needs ${cost} resources (> ${budget})`);
    if (used + cost > budget) {
      chunks.push(current);
      current = [];
      used = 0;
    }
    current.push(g);
    used += cost;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

/**
 * SNS topics + SQS subscriptions for one chunk of Encore topics. Each queue's visibility timeout is
 * the subscription's ack deadline and its redrive sends a message to the DLQ after `maxRetries + 1`
 * receives. Raw message delivery is off (the SNS envelope is kept); RUNBOOK-PROD.md §9 lists the
 * staging check that confirms Encore's SNS/SQS consumer reads it.
 */
export class SelfhostPubsubStack extends Stack {
  constructor(scope: Construct, id: string, props: SelfhostPubsubStackProps) {
    super(scope, id, props);
    tagSelfhost(this, "selfhost-pubsub");
    for (const g of props.groups) {
      if (g.topic.ordered) throw new Error(`ordered topic ${g.topic.name}: FIFO is not built here`);
      const tid = pascal(g.topic.name);
      const topic = new sns.Topic(this, `T${tid}`, {
        topicName: topicName(g.topic.name),
        masterKey: props.messagingKey,
        enforceSSL: true,
      });
      for (const s of g.subscriptions) {
        const sid = `${tid}${pascal(s.name)}`;
        const dlq = new sqs.Queue(this, `D${sid}`, {
          queueName: dlqName(g.topic.name, s.name),
          encryption: sqs.QueueEncryption.KMS,
          encryptionMasterKey: props.messagingKey,
          dataKeyReuse: Duration.hours(1),
          enforceSSL: true,
          retentionPeriod: Duration.days(14),
        });
        const queue = new sqs.Queue(this, `Q${sid}`, {
          queueName: queueName(g.topic.name, s.name),
          encryption: sqs.QueueEncryption.KMS,
          encryptionMasterKey: props.messagingKey,
          dataKeyReuse: Duration.hours(1),
          enforceSSL: true,
          visibilityTimeout: Duration.seconds(Math.max(s.ackDeadlineSeconds, 30)),
          retentionPeriod: Duration.days(7),
          deadLetterQueue: { queue: dlq, maxReceiveCount: Math.max(s.maxRetries + 1, 1) },
        });
        topic.addSubscription(new subs.SqsSubscription(queue, { rawMessageDelivery: false }));
      }
    }
  }
}
