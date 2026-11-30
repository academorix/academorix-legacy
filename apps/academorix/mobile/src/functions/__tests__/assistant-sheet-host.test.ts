import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * iOS 1.1.0 (41) crashed after sign-in: the assistant sheet (its chat calls useToast) rendered
 * outside ToastProvider. The root layout must mount AssistantSheetHost INSIDE ToastProvider.
 */
describe("assistant sheet host", () => {
  const layout = readFileSync(join(__dirname, "..", "..", "src", "app", "_layout.tsx"), "utf8");
  it("mounts AssistantSheetHost between <ToastProvider> and </ToastProvider>", () => {
    const open = layout.indexOf("<ToastProvider");
    const close = layout.indexOf("</ToastProvider>");
    const host = layout.indexOf("<AssistantSheetHost");
    expect(open).toBeGreaterThan(-1);
    expect(host).toBeGreaterThan(open);
    expect(host).toBeLessThan(close);
  });
  it("AssistantProvider no longer renders the sheet itself", () => {
    const src = readFileSync(
      join(__dirname, "..", "..", "components", "ai", "assistant.tsx"),
      "utf8",
    );
    const provider = src.slice(
      src.indexOf("export function AssistantProvider"),
      src.indexOf("export function AssistantSheetHost"),
    );
    expect(provider).not.toContain("<AssistantSheet\n");
    expect(provider).not.toMatch(/<AssistantSheet\s/);
  });
});
