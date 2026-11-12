import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { assistant, config } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, idem } from "../../lib/testing";
import { fakeAi } from "../../platform/ai/fake-ai";
import { PUBLIC_CANT_HELP, PUBLIC_HELP_PER_VISITOR } from "./public-help-rule";

/*
 * The public website's help chat (phase 4), Encore test: off (the default) → not_found; on → no
 * sign-in needed, the public corpus only (no academy, no tools), a health question answered
 * locally with no model call, and a visitor rate limit (test calls share one visitor key).
 */

const llm = fakeAi();
const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const globalFlag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

beforeAll(async () => {
  await globalFlag("ai.engine", true);
});
afterEach(() => llm.restore());
afterAll(async () => {
  await globalFlag("ai.publicHelp", null);
  await globalFlag("ai.engine", null);
});

describe("POST /assistant/public/help", () => {
  it("off (the default): not_found, no model call", async () => {
    const before = llm.sent().length;
    expect(await code(assistant.publicHelp({ question: "How much is Pro?" }))).toBe("not_found");
    expect(await assistant.publicHelpStatus()).toEqual({ enabled: false });
    expect(llm.sent().length).toBe(before);
  });

  it("on: works without sign-in, from the public corpus only, with no tools", async () => {
    await globalFlag("ai.publicHelp", true);
    const r = await assistant.publicHelp({ question: "Which plans include AI?", locale: "en" });
    expect(r.local).toBe(false);
    expect(r.aiGenerated).toBe(true);
    const sent = llm.sent().at(-1)!;
    expect(sent.tools ?? []).toEqual([]);
    expect(sent.prompt).toBe("Which plans include AI?");
    expect(sent.system).toContain("Reference text:");
    expect(sent.system).not.toMatch(/\b(tnt|usr|ath)_[A-Za-z0-9]+/);
  });

  it("a health question is answered locally: no model call", async () => {
    const before = llm.sent().length;
    const r = await assistant.publicHelp({ question: "Can the coach see my child's injury?" });
    expect(r).toEqual({ answer: PUBLIC_CANT_HELP.en, local: true, aiGenerated: false });
    expect(llm.sent().length).toBe(before);
  });

  it("rate limits a visitor", async () => {
    let limited = false;
    for (let i = 0; i < PUBLIC_HELP_PER_VISITOR + 2 && !limited; i++)
      limited =
        (await code(assistant.publicHelp({ question: `What does Academorix do? ${i}` }))) ===
        "resource_exhausted";
    expect(limited).toBe(true);
  });
});
