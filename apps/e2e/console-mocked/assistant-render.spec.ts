import { mkdirSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

/*
 * The console Assistant renders with HeroUI Pro's AI components and streams an answer
 * (ACA-1995, ACA-2379). No backend: the API origin is answered here and the chat socket
 * (`/assistant/chat`, protocol v2) plays a scripted turn, so the run needs only the console build.
 *
 * Pro's chain-of-thought and chat-tool import its text-shimmer styles, which call tailwind-variants
 * with a custom `twMergeConfig` when the module loads. On a 4.x copy that throws, the panel's chunk
 * never loads and the panel never opens: this spec fails there (`pnpm academorix check tailwind-variants`
 * catches the same drift before a build).
 *
 * What it proves: the panel opens with its quick drafts (ChatTool), a question streams with the
 * "Working…" shimmer (ChainOfThought + TextShimmer), the text arrives in pieces, the turn ends as
 * "Worked for …" with the draft note, and the page logs no error beyond the mocked 404s.
 */

const SHOTS = ".cache/screens";

/** Any origin the build may call the API on: the development default and the e2e rows' ports. */
const API = /^https?:\/\/(localhost|127\.0\.0\.1):40\d\d\//;
const CHAT = /^wss?:\/\/(localhost|127\.0\.0\.1):40\d\d\/assistant\/chat/;

const USER = {
  id: "usr_assistant_e2e",
  email: "owner@assistant.e2e.test",
  name: "Assistant Owner",
  emailVerified: true,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
};

const FEATURES = {
  agent: true,
  threads: false,
  webSearch: false,
  studio: false,
  credits: false,
  settings: false,
  preferences: false,
  hints: false,
  dictation: false,
  permissions: false,
  uiTools: false,
};

const QUESTION = "Who missed sessions this week?";
const PIECES = ["Three athletes ", "missed two or more ", "sessions this week."];

/** Answers the API: a signed-in owner, AI on for the academy, everything else `not_found`. */
async function mockApi(page: Page) {
  await page.route(API, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/auth/get-session")
      return route.fulfill({
        json: {
          session: {
            id: "ses_assistant_e2e",
            userId: USER.id,
            expiresAt: "2030-01-01T00:00:00.000Z",
          },
          user: USER,
        },
      });
    if (path === "/assistant/availability")
      return route.fulfill({ json: { available: true, reason: null, features: FEATURES } });
    if (path === "/ai/settings") return route.fulfill({ json: { enabled: true, canManage: true } });
    return route.fulfill({ status: 404, json: { code: "not_found", message: "not in this mock" } });
  });
}

/** The chat socket: one v2 turn with two agent steps and the text in three pieces. */
async function mockChat(page: Page, release: Promise<void>) {
  const asks: unknown[] = [];
  await page.routeWebSocket(CHAT, (ws) => {
    ws.onMessage(async (raw) => {
      const frame = JSON.parse(String(raw)) as { t?: string };
      if (frame.t !== "ask") return;
      asks.push(frame);
      const turnId = "turn_assistant_e2e";
      const send = (f: object) => ws.send(JSON.stringify(f));
      send({ t: "step", turnId, step: 1, phase: "start", tools: [] });
      send({ t: "step", turnId, step: 1, phase: "end", tools: ["people_search"], ms: 300 });
      send({ t: "step", turnId, step: 2, phase: "start", tools: [] });
      for (const text of PIECES) send({ t: "delta", turnId, text });
      // The turn stays open until the test has looked at it while streaming.
      await release;
      send({ t: "step", turnId, step: 2, phase: "end", tools: ["attendance_summary"], ms: 900 });
      send({ t: "done", turnId, id: "ans_assistant_e2e", model: "e2e-scripted" });
    });
  });
  return asks;
}

test("the Assistant opens and streams an answer with HeroUI Pro's AI components", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    // The mock answers most of the shell with 404 on purpose; the browser logs each one.
    if (m.type() === "error" && !/status of 404/.test(m.text()))
      errors.push(`console: ${m.text()}`);
  });
  let finish = () => {};
  const release = new Promise<void>((resolve) => (finish = resolve));
  await mockApi(page);
  const asks = await mockChat(page, release);
  mkdirSync(SHOTS, { recursive: true });

  await page.goto("/");
  await page.getByTestId("assistant-button").click();

  // Open: the composer, and the quick drafts as Pro ChatTool rows.
  const input = page.getByTestId("assistant-input");
  await expect(input).toBeVisible();
  await expect(page.locator('[data-testid^="assistant-action-"]').first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/assistant-render-open.png` });

  // Streaming: the agent's steps under Pro ChainOfThought, "Working…" in Pro's TextShimmer.
  await input.fill(QUESTION);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(PIECES.join(""))).toBeVisible();
  await expect(page.getByText("Working…").first()).toBeVisible();
  await expect(page.locator(".text-shimmer").first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/assistant-render-streaming.png` });

  // Done: "Worked for …", the text and the draft note.
  finish();
  const reply = page.getByTestId("assistant-reply").last();
  await expect(reply).toContainText(/Worked for \d+ seconds?/);
  await expect(reply).toContainText(PIECES.join(""));
  await expect(reply).toContainText("AI-generated draft");
  await page.screenshot({ path: `${SHOTS}/assistant-render-done.png` });

  expect(asks).toHaveLength(1);
  expect(asks[0]).toMatchObject({ t: "ask", v: 2, question: QUESTION });
  expect(errors, "page and console errors").toEqual([]);
});
