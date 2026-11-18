import { CfnOutput, Stack, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

import { BEDROCK_MODEL_ID, BEDROCK_REGION, BEDROCK_USER } from "./config.ts";

/*
 * The IAM user behind the long-term Amazon Bedrock API key (ADR 0044 §9). IAM is global; the stack
 * lives in me-central-1 with the rest. The user may only:
 *
 * - invoke `zai.glm-5` in eu-north-1 (InvokeModel, InvokeModelWithResponseStream);
 * - authenticate with a LONG_TERM Bedrock API key (bedrock:CallWithBearerToken);
 * - list foundation models in eu-north-1.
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
    const modelArn = `arn:aws:bedrock:${BEDROCK_REGION}::foundation-model/${BEDROCK_MODEL_ID}`;

    const policy = new iam.ManagedPolicy(this, "BedrockPolicy", {
      managedPolicyName: "academorix-bedrock-glm",
      description: `Invoke ${BEDROCK_MODEL_ID} in ${BEDROCK_REGION} with a long-term Bedrock API key; nothing else`,
      users: [user],
      statements: [
        new iam.PolicyStatement({
          sid: "InvokeGlm",
          actions: ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
          resources: [modelArn],
          conditions: regionOnly,
        }),
        new iam.PolicyStatement({
          sid: "LongTermApiKey",
          actions: ["bedrock:CallWithBearerToken"],
          resources: ["*"],
          conditions: { StringEquals: { "bedrock:bearerTokenType": "LONG_TERM" } },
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
          ],
          resources: ["*"],
        }),
        new iam.PolicyStatement({
          sid: "DenyOtherModels",
          effect: iam.Effect.DENY,
          actions: ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
          notResources: [modelArn],
        }),
      ],
    });

    void new CfnOutput(this, "BedrockUserName", { value: user.userName });
    void new CfnOutput(this, "BedrockPolicyArn", { value: policy.managedPolicyArn });
  }
}
