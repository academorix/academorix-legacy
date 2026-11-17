import { Stack, type StackProps } from "aws-cdk-lib";
import * as budgets from "aws-cdk-lib/aws-budgets";
import * as cr from "aws-cdk-lib/custom-resources";
import type { Construct } from "constructs";

import { COMPONENTS, type PlatformConfig } from "./config.ts";
import { tagAll } from "./constructs/common.ts";

/*
 * Cost guards (ADR 0044 §8), in us-east-1: AWS Budgets is a global service and
 * `AWS::Budgets::Budget` is not a CloudFormation resource in me-central-1. The stack holds no data.
 *
 * - one monthly budget for the whole account;
 * - one per `component` cost-allocation tag this app sets (ops-apps, security, upload-scan,
 *   status, ci-cache), the same pattern as the video worker's budget (ADR 0045);
 * - one for Amazon Bedrock usage (model calls can't carry a resource tag).
 * Each alerts the owner at 50 / 80 / 100% of actual spend and at 100% of the forecast.
 *
 * The `component` and `env` tags are activated as cost allocation tags by a custom resource (Cost
 * Explorer API), best effort: AWS only accepts a tag key once billing has seen it (up to 24 h
 * after the first tagged resource), so a first deploy may skip it; the next deploy activates it.
 */

export interface BudgetsStackProps extends StackProps {
  config: PlatformConfig;
}

export class BudgetsStack extends Stack {
  constructor(scope: Construct, id: string, props: BudgetsStackProps) {
    super(scope, id, props);
    const c = props.config;
    tagAll(this, "security", "account");

    const notify = (): budgets.CfnBudget.NotificationWithSubscribersProperty[] =>
      [
        ...[50, 80, 100].map((threshold) => ({ threshold, notificationType: "ACTUAL" })),
        { threshold: 100, notificationType: "FORECASTED" },
      ].map(({ threshold, notificationType }) => ({
        notification: {
          notificationType,
          comparisonOperator: "GREATER_THAN",
          threshold,
          thresholdType: "PERCENTAGE",
        },
        subscribers: [{ subscriptionType: "EMAIL", address: c.alertEmail }],
      }));

    const budget = (
      idInner: string,
      name: string,
      amount: number,
      costFilters?: Record<string, string[]>,
    ) =>
      new budgets.CfnBudget(this, idInner, {
        budget: {
          budgetName: name,
          budgetType: "COST",
          timeUnit: "MONTHLY",
          budgetLimit: { amount, unit: "USD" },
          costFilters,
        },
        notificationsWithSubscribers: notify(),
      });

    budget("Account", "academorix-account", c.budgets.accountUsd);
    for (const component of COMPONENTS)
      budget(
        `Component-${component}`,
        `academorix-${component}`,
        c.budgets.componentUsd[component],
        { TagKeyValue: [`user:component$${component}`] },
      );
    budget("Bedrock", "academorix-bedrock", c.budgets.bedrockUsd, { Service: ["Amazon Bedrock"] });

    // Activate the cost allocation tags the component budgets filter on (best effort, see above).
    const call: cr.AwsSdkCall = {
      service: "CostExplorer",
      action: "updateCostAllocationTagsStatus",
      region: "us-east-1",
      parameters: {
        CostAllocationTagsStatus: ["component", "env", "app"].map((TagKey) => ({
          TagKey,
          Status: "Active",
        })),
      },
      physicalResourceId: cr.PhysicalResourceId.of("academorix-cost-allocation-tags"),
      ignoreErrorCodesMatching: ".*",
    };
    void new cr.AwsCustomResource(this, "CostAllocationTags", {
      onCreate: call,
      onUpdate: call,
      policy: cr.AwsCustomResourcePolicy.fromSdkCalls({
        resources: cr.AwsCustomResourcePolicy.ANY_RESOURCE,
      }),
      installLatestAwsSdk: false,
    });
  }
}
