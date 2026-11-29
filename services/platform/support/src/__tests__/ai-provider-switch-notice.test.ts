import { AI_NOTICE_VERSION, errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { idem } from "../../../../lib/testing";
import { operatorWithCapabilities } from "../contracts/testing/test-world";

/*
 * ACA-1386: the Ops provider switch can't turn Amazon Bedrock on while the AI notice does not name
 * it. This file pins the platform to the last notice that said only "Anthropic's Claude API, in
 * the United States" (2026-11-11.3), as ai/bedrock-notice.test.ts does, whatever the real
 * constant is today. The refusal comes before any flag is written, so Bedrock stays off.
 */
vi.mock("@academorix/domain", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  AI_NOTICE_VERSION: "2026-11-11.3",
}));

const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const code = e instanceof Error && "code" in e ? String(e.code) : "unknown";
    const details = e instanceof Error && "details" in e ? e.details : undefined;
    return `${code}/${errorCodeOf(details) ?? "-"}`;
  }
};

let op: AuthData;
beforeAll(async () => {
  op = await operatorWithCapabilities(["platform_config"], { name: "Nora Notice" });
});

describe("the provider switch under a notice that does not name Bedrock (ACA-1386)", () => {
  it("runs under the pinned US-only notice", async () => {
    expect(AI_NOTICE_VERSION).toBe("2026-11-11.3");
    const view = await support.operatorAiProviderSwitch({ authData: op });
    expect(view.rules).toMatchObject({ noticeVersion: "2026-11-11.3", noticeNamesBedrock: false });
  });

  it("refuses to switch Bedrock on and writes nothing", async () => {
    const view = await support.operatorAiProviderSwitch({ authData: op });
    expect(view.current.bedrock).toBe(false);
    expect(
      await outcome(
        support.setOperatorAiProviderSwitch(
          {
            idempotencyKey: idem(),
            version: view.version,
            reason: "Try Bedrock before the notice names it",
            ...view.current,
            bedrock: true,
          },
          { authData: op },
        ),
      ),
    ).toBe("failed_precondition/ai_bedrock_notice_first");
    const after = await support.operatorAiProviderSwitch({ authData: op });
    expect(after.version).toBe(view.version);
    expect(after.current.bedrock).toBe(false);
    expect(after.effective).toMatchObject({ bedrockAllowed: false, platformProvider: "anthropic" });
  });
});
