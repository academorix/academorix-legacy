import { describe, expect, it } from "vitest";

import {
  STEP_MAX_ATTACHMENTS,
  StepCallError,
  WEB_NO_ATTACHMENTS,
  parseStepAttachments,
  parseStepCall,
  withAttachments,
  type StepPrompt,
} from "../functions/step-call.function";

/*
 * ACA-1513, the engine's pure part: a step names its attachments by file id only, the engine adds
 * each signed link to the question (the last user message, before its text), and the product can
 * never put a file of its own in a message.
 */

const prompt: StepPrompt = [
  { role: "system", content: "You help coaches." },
  { role: "user", content: [{ type: "text", text: "Earlier question" }] },
  { role: "assistant", content: [{ type: "text", text: "Earlier answer" }] },
  { role: "user", content: [{ type: "text", text: "What does this drill need?" }] },
];
const LINK = "https://storage.example/care-files/t/f?X-Goog-Signature=abc";

describe("step attachments (ACA-1513)", () => {
  it("names at most five distinct file ids", () => {
    expect(parseStepAttachments(undefined)).toEqual([]);
    expect(parseStepAttachments(null)).toEqual([]);
    expect(parseStepAttachments(["fil_a", "fil_b"])).toEqual(["fil_a", "fil_b"]);
    expect(() => parseStepAttachments(["fil_a", "fil_a"])).toThrow(StepCallError);
    expect(() =>
      parseStepAttachments(Array.from({ length: STEP_MAX_ATTACHMENTS + 1 }, (_, i) => `fil_${i}`)),
    ).toThrow(StepCallError);
    expect(() => parseStepAttachments(["https://evil.example/x.pdf"])).toThrow(StepCallError);
    expect(() => parseStepAttachments("fil_a")).toThrow(StepCallError);
  });

  it("adds each file to the question only, before its text", () => {
    const out = withAttachments(prompt, [
      { mime: "application/pdf", url: LINK },
      { mime: "image/png", url: LINK },
    ]);
    const q = out[3];
    if (q?.role !== "user") throw new Error("the question moved");
    expect(q.content.map((c) => c.type)).toEqual(["file", "file", "text"]);
    const first = q.content[0];
    if (first?.type !== "file") throw new Error("no file part");
    expect(first.mediaType).toBe("application/pdf");
    expect(first.data.type === "url" && first.data.url.toString()).toBe(LINK);
    // The earlier question and every other message are as they were.
    expect(out.slice(0, 3)).toEqual(prompt.slice(0, 3));
    expect(withAttachments(prompt, [])).toBe(prompt);
  });

  it("refuses a type the provider is not sent, and a link that is not http(s)", () => {
    expect(() => withAttachments(prompt, [{ mime: "image/heic", url: LINK }])).toThrow(
      StepCallError,
    );
    expect(() =>
      withAttachments(prompt, [{ mime: "image/png", url: "file:///etc/passwd" }]),
    ).toThrow(StepCallError);
    expect(() => withAttachments(prompt, [{ mime: "image/png", url: "not a link" }])).toThrow(
      StepCallError,
    );
  });

  it("the product can never send a file itself: a user file part is refused", () => {
    const call = JSON.stringify({
      prompt: [
        {
          role: "user",
          content: [{ type: "file", data: LINK, mediaType: "application/pdf" }],
        },
      ],
    });
    expect(() => parseStepCall(call)).toThrow("user messages carry text only");
  });

  it("a web step takes no attachments (the refusal's words)", () => {
    expect(WEB_NO_ATTACHMENTS).toMatch(/web step takes no attachments/);
  });
});
