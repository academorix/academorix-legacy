import { generateText } from "ai";
import { describe, expect, it } from "vitest";

import { converseFetch, type ConverseSeen } from "../../../../../../lib/ai/bedrock-converse-fake";
import { mantleFetch, type MantleSeen } from "../../../../../../lib/ai/bedrock-mantle-fake";
import { MODEL_TIER_ALLOW, MODEL_TIER_PARKED, bedrockAdapterOf } from "../functions/bedrock-policy";
import { bedrockModel } from "../functions/engine";

/*
 * The Bedrock adapters are data (ACA-2616): every offered tier model runs on Mantle's Chat
 * Completions API, and the Converse adapter the parked Claude slot would need already runs the
 * real `@ai-sdk/amazon-bedrock` SDK, so turning Claude on later is an allow-list entry, an offer and
 * a price, never a new code path. Both over their fakes: nothing leaves the process.
 */

describe("Bedrock adapters", () => {
  it("every tier model is a Mantle model and reaches the Mantle Chat Completions endpoint", async () => {
    for (const id of new Set(Object.values(MODEL_TIER_ALLOW).flat())) {
      expect(bedrockAdapterOf(id), id).toBe("mantle");
      const seen: MantleSeen[] = [];
      const res = await generateText({
        model: bedrockModel("mantle", {
          region: "eu-north-1",
          apiKey: "fake-key",
          modelId: id,
          fetch: mantleFetch((s) => {
            seen.push(s);
            return { text: "ok" };
          }),
        }),
        prompt: "ping",
        maxRetries: 0,
      });
      expect(res.text).toBe("ok");
      expect(seen[0]).toMatchObject({ region: "eu-north-1", modelId: id, bearer: true });
    }
  });

  it("the Converse adapter runs an EU-profile Claude id on bedrock-runtime with the same key", async () => {
    const seen: ConverseSeen[] = [];
    const res = await generateText({
      model: bedrockModel("converse", {
        region: "eu-north-1",
        apiKey: "fake-key",
        modelId: MODEL_TIER_PARKED.main,
        fetch: converseFetch((s) => {
          seen.push(s);
          return { text: "ok" };
        }),
      }),
      system: "Reply with one word.",
      prompt: "ping",
      maxRetries: 0,
    });
    expect(res.text).toBe("ok");
    expect(seen[0]).toMatchObject({
      region: "eu-north-1",
      modelId: "eu.anthropic.claude-sonnet-5-5",
      stream: false,
      bearer: true,
    });
    // Parked: not in the catalogue yet, so the engine would never pick Converse for it on its own.
    expect(bedrockAdapterOf(MODEL_TIER_PARKED.main)).toBe("mantle");
  });
});
