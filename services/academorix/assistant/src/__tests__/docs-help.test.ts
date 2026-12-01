import { afterAll, describe, expect, it } from "vitest";
import { assistant, config } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../platform/service-kit/testing";
import { fakeAi } from "../../../../platform/ai/src/__tests__/fake-ai";
import {
  DOCS_HELP_FLAG,
  DOCS_HELP_PER_VISITOR,
  DOCS_NO_CONTACT_DETAILS,
  docsKeywordsSystem,
} from "../modules/ai_consent/functions/docs-help-rule";
import { DOCS_HELP_CORPUS } from "../modules/assistant/generated/docs-help-corpus";
import {
  PUBLIC_CANT_HELP,
  PUBLIC_HELP_FLAG,
} from "../modules/help/functions/public-help-rule.function";

/*
 * The Help Centre Assistant (ACA-2732), Encore test: off (the default) → not_found and no model
 * call; it needs both `ai.publicHelp` and `ai.publicHelp.docs`; on, no sign-in is needed, the model
 * is sent the matching public articles only (no academy, no tools, no records), an answer is shown
 * only with its cited pages, health / safeguarding words and contact details are answered locally,
 * and a visitor is rate limited (test calls share one visitor address). The fake model echoes the
 * question, so a question carrying "[1]" comes back citing page 1.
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
    return e instanceof Error && "code" in e ? String(e.code) : String(e);
  }
};
const optedOut = ["/getting-started/front-desk", "/safety/who-can-see-what"];

afterAll(async () => {
  llm.restore();
  await globalFlag(PUBLIC_HELP_FLAG, null);
  await globalFlag(DOCS_HELP_FLAG, null);
});

describe("POST /assistant/public/docs-help", () => {
  it("off (the default): not_found, status off, no model call", async () => {
    const before = llm.sent().length;
    expect(await code(assistant.docsHelp({ question: "How do I take a register?" }))).toBe(
      "not_found",
    );
    expect(await assistant.docsHelpStatus()).toEqual({ enabled: false });
    expect(llm.sent().length).toBe(before);
  });

  it("the public help chat's flag alone does not switch it on", async () => {
    await globalFlag(PUBLIC_HELP_FLAG, true);
    expect(await assistant.docsHelpStatus()).toEqual({ enabled: false });
    expect(await code(assistant.docsHelp({ question: "How do I take a register?" }))).toBe(
      "not_found",
    );
  });

  it("its own flag alone does not switch it on either", async () => {
    await globalFlag(PUBLIC_HELP_FLAG, false);
    await globalFlag(DOCS_HELP_FLAG, true);
    expect(await assistant.docsHelpStatus()).toEqual({ enabled: false });
    expect(await code(assistant.docsHelp({ question: "How do I take a register?" }))).toBe(
      "not_found",
    );
  });

  it("both on: no sign-in, the matching public articles only, no tools, the answer with its cited pages", async () => {
    await globalFlag(PUBLIC_HELP_FLAG, true);
    expect(await assistant.docsHelpStatus()).toEqual({ enabled: true });
    const r = await assistant.docsHelp({
      question: "How do I submit a register [1]?",
      locale: "en",
    });
    expect(r.outcome).toBe("answered");
    expect(r.aiGenerated).toBe(true);
    expect(r.answer).toContain("[1]");
    expect(r.sources).toEqual([
      { n: 1, path: "/schedule-and-attendance/registers", title: expect.any(String) },
    ]);
    const sent = llm.sent().at(-1);
    expect(sent?.tools ?? []).toEqual([]);
    expect(sent?.prompt).toBe("How do I submit a register [1]?");
    expect(sent?.system).toContain("Help pages:");
    expect(sent?.system).toContain("[1] ");
    expect(sent?.system).not.toMatch(/\b(tnt|ten|usr|ath|per)_[A-Za-z0-9]+/);
    for (const path of optedOut)
      expect(DOCS_HELP_CORPUS.en.some((a) => a.path === path)).toBe(false);
  });

  it("an answer that cites no page is not shown", async () => {
    const r = await assistant.docsHelp({ question: "How do I submit a register?" });
    expect(r).toEqual({ outcome: "not_found", answer: "", sources: [], aiGenerated: false });
  });

  it("a question no article has a word of: not_found with no model call", async () => {
    const before = llm.sent().length;
    const r = await assistant.docsHelp({ question: "zebra quantum lasagne" });
    expect(r.outcome).toBe("not_found");
    expect(llm.sent().length).toBe(before);
  });

  it("a health question is answered locally: no model call", async () => {
    const before = llm.sent().length;
    const r = await assistant.docsHelp({ question: "Can the coach see my child's injury?" });
    expect(r).toEqual({
      outcome: "declined",
      answer: PUBLIC_CANT_HELP.en,
      sources: [],
      aiGenerated: false,
    });
    expect(llm.sent().length).toBe(before);
  });

  it("a question with an email address is never sent: answered locally", async () => {
    const before = llm.sent().length;
    const r = await assistant.docsHelp({
      question: "I am sam@example.com, how do I take a register?",
      locale: "ar",
    });
    expect(r).toEqual({
      outcome: "declined",
      answer: DOCS_NO_CONTACT_DETAILS.ar,
      sources: [],
      aiGenerated: false,
    });
    expect(llm.sent().length).toBe(before);
  });

  it("a Russian question the local match misses is first turned into English search words, the question alone", async () => {
    const before = llm.sent().length;
    const r = await assistant.docsHelp({ question: "Как вернуть платёж?", locale: "ru" });
    const calls = llm.sent().slice(before);
    expect(calls[0]?.system).toBe(docsKeywordsSystem());
    expect(calls[0]?.prompt).toBe("Как вернуть платёж?");
    // The fake model's echo cites nothing, so nothing is shown.
    expect(r.outcome).toBe("not_found");
  });

  it("refuses an empty or oversized question", async () => {
    expect(await code(assistant.docsHelp({ question: "   " }))).toBe("invalid_argument");
    expect(await code(assistant.docsHelp({ question: "x".repeat(501) }))).toBe("invalid_argument");
  });

  it("rate limits a visitor", async () => {
    let limited = false;
    for (let i = 0; i < DOCS_HELP_PER_VISITOR + 2 && !limited; i++)
      limited =
        (await code(assistant.docsHelp({ question: `How do I take a register ${i}?` }))) ===
        "resource_exhausted";
    expect(limited).toBe(true);
  });
});
