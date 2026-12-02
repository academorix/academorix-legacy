import { CfnOutput, Stack, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

import { BEDROCK_MODEL_IDS, BEDROCK_REGION, BEDROCK_USER } from "./config.ts";

/*
 * The IAM user behind the long-term Amazon Bedrock API key (ADR 0044 §9). IAM is global; the stack
 * lives in me-central-1 with the rest. The user may only:
 *
 * - run the allowed models (`BEDROCK_MODEL_IDS`: the model tiers, ACA-2616) in eu-north-1, on the
 *   `bedrock-mantle` endpoint the app calls (bedrock-mantle:CreateInference on the account's Mantle
 *   projects in eu-north-1, `project/*` until the smoke check confirms the default project's ARN)
 *   and on `bedrock-runtime` (InvokeModel, InvokeModelWithResponseStream);
 * - authenticate with a LONG_TERM Bedrock API key on either endpoint (bedrock:CallWithBearerToken,
 *   bedrock-mantle:CallWithBearerToken);
 * - list foundation models in eu-north-1.
 *
 * Which model a Mantle call may name is the app's allow-list (services/platform/ai/src/modules/ai/functions/bedrock-policy.function.ts,
 * checked before any call). The `bedrock-mantle:Model` condition key can narrow CreateInference to
 * the same ids once its value format is confirmed against a staging call (the tier smoke check).
 *
 * No console password, no access key: the owner creates the Bedrock API key by hand (IAM → the user →
 * Security credentials → API keys for Amazon Bedrock), stores it in Infisical, and nothing else
 * ever sees it (runbook §8). An explicit deny stops every other region and every action outside the
 * list, so a later broad attachment can't widen it.
 */

export class BedrockAccessStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);
    // Tags: IAM users carry them; Bedrock spend is budgeted by service (budgets stack).
    const user = new iam.User(this, "BedrockUser", { userName: BEDROCK_USER });
    const regionOnly = { StringEquals: { "aws:RequestedRegion": BEDROCK_REGION } };
    const modelArns = BEDROCK_MODEL_IDS.map(
      (model) => `arn:aws:bedrock:${BEDROCK_REGION}::foundation-model/${model}`,
    );
    // Any Mantle project of this account in this Region (ACA-2616 r2, D2): the default project's
    // exact ARN format is not confirmed yet. Still pinned to the Region and the account. After the
    // staging tier smoke check, narrow this to the exact default-project ARN it confirms (runbook
    // apps/academorix/docs/src/internal/runbooks/ai-incidents.md "Model tiers: staging smoke check").
    const mantleProjects = `arn:aws:bedrock-mantle:${BEDROCK_REGION}:${this.account}:project/*`;

    const policy = new iam.ManagedPolicy(this, "BedrockPolicy", {
      managedPolicyName: "academorix-bedrock-glm",
      description: `Run the allowed models in ${BEDROCK_REGION} with a long-term Bedrock API key; nothing else`,
      users: [user],
      statements: [
        new iam.PolicyStatement({
          sid: "InvokeGlm",
          actions: ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
          resources: modelArns,
          conditions: regionOnly,
        }),
        new iam.PolicyStatement({
          sid: "MantleInference",
          actions: ["bedrock-mantle:CreateInference"],
          resources: [mantleProjects],
          conditions: regionOnly,
        }),
        new iam.PolicyStatement({
          sid: "LongTermApiKey",
          actions: ["bedrock:CallWithBearerToken"],
          resources: ["*"],
          conditions: { StringEquals: { "bedrock:bearerTokenType": "LONG_TERM" } },
        }),
        new iam.PolicyStatement({
          sid: "MantleLongTermApiKey",
          actions: ["bedrock-mantle:CallWithBearerToken"],
          resources: ["*"],
          conditions: { StringEquals: { "bedrock-mantle:BearerTokenType": "LONG_TERM" } },
        }),
        new iam.PolicyStatement({
          sid: "ListModels",
          actions: ["bedrock:ListFoundationModels"],
          resources: ["*"],
          conditions: regionOnly,
        }),
        new iam.PolicyStatement({
          sid: "DenyEverythingElse",
          effect: iam.Effect.DENY,
          notActions: [
            "bedrock:InvokeModel",
            "bedrock:InvokeModelWithResponseStream",
            "bedrock:CallWithBearerToken",
            "bedrock:ListFoundationModels",
            "bedrock-mantle:CreateInference",
            "bedrock-mantle:CallWithBearerToken",
          ],
          resources: ["*"],
        }),
        new iam.PolicyStatement({
          sid: "DenyOtherModels",
          effect: iam.Effect.DENY,
          actions: ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
          notResources: modelArns,
        }),
      ],
    });

    void new CfnOutput(this, "BedrockUserName", { value: user.userName });
    void new CfnOutput(this, "BedrockPolicyArn", { value: policy.managedPolicyArn });
  }
}
