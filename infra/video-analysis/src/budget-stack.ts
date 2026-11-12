import { Stack, Tags, type StackProps } from "aws-cdk-lib";
import * as budgets from "aws-cdk-lib/aws-budgets";
import type { Construct } from "constructs";

import { names, type WorkerStackConfig } from "./config.ts";

/*
 * The video worker's cost guard (ADR 0043): one AWS Budget per environment on the resources
 * tagged `component=video-worker` (whatever their region), alerts at 50 / 80 / 100% of
 * `budgetUsd` to `budgetEmail`. Its own stack in us-east-1: AWS Budgets is a global service and
 * `AWS::Budgets::Budget` is not a CloudFormation resource in me-central-1 (cfn-lint F3006).
 * The tag must be activated as a cost allocation tag once (runbook step 10), or it reads US$0.
 */

/** Where the budget stack is deployed (AWS Budgets' home region). */
export const BUDGET_REGION = "us-east-1";

export interface BudgetStackProps extends StackProps {
  config: Pick<WorkerStackConfig, "stage" | "budgetUsd" | "budgetEmail">;
}

export class VideoBudgetStack extends Stack {
  constructor(scope: Construct, id: string, props: BudgetStackProps) {
    super(scope, id, props);
    const c = props.config;
    Tags.of(this).add("app", "academorix");
    Tags.of(this).add("component", "video-worker");
    Tags.of(this).add("env", c.stage);
    Tags.of(this).add("managed-by", "cdk");

    new budgets.CfnBudget(this, "Budget", {
      budget: {
        budgetName: names(c.stage).budget,
        budgetType: "COST",
        timeUnit: "MONTHLY",
        budgetLimit: { amount: c.budgetUsd, unit: "USD" },
        costFilters: { TagKeyValue: ["user:component$video-worker"] },
      },
      notificationsWithSubscribers: [50, 80, 100].map((threshold) => ({
        notification: {
          notificationType: "ACTUAL",
          comparisonOperator: "GREATER_THAN",
          threshold,
          thresholdType: "PERCENTAGE",
        },
        subscribers: [{ subscriptionType: "EMAIL", address: c.budgetEmail }],
      })),
    });
  }
}
