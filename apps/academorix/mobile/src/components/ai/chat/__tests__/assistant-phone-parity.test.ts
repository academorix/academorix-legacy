/**
 * Board AssistantPhone / AssistantPhoneStates parity (ACA-3880). React Native components can't render
 * under this node runner, so the screens are held to the board by reading their source (like
 * `ai-states.test.ts`): saved conversations delete with a swipe and rename with press and hold, the
 * Me tab shows "not available for this role" from the server's answer, Connected apps carries the
 * audit line, and the `ai.phone` words exist in English and Arabic with the same keys.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const mobile = join(here, "..", "..", "..", "..", "..");
const read = (p: string) => readFileSync(join(mobile, p), "utf8");

/** Every dotted leaf key of a nested words file. */
const leaves = (o: object, prefix = ""): string[] =>
  Object.entries(o).flatMap(([k, v]) =>
    typeof v === "string" ? [`${prefix}${k}`] : leaves(v as object, `${prefix}${k}.`),
  );

describe("saved conversations (board AssistantPhone)", () => {
  const src = read("src/components/ai/chat/thread-list.tsx");

  it("a row deletes with a swipe, through the destructive confirm", () => {
    expect(src).toContain("<SwipeableRow");
    expect(src).toMatch(/<SwipeableRow\.Action\s+variant="danger"/);
    expect(src).toContain("confirmDelete(t, title, () => onDelete(id))");
  });

  it("a row renames with press and hold, and screen readers get both as actions", () => {
    expect(src).toContain("onLongPress={startRename}");
    expect(src).toContain('name: "rename"');
    expect(src).toContain('name: "delete"');
  });

  it("the sheet passes the row's id to rename and delete", () => {
    const sheet = read("src/components/ai/assistant-sheet.tsx");
    expect(sheet).toContain("onRename={(id, title) => turns.rename(title, id)}");
    expect(sheet).toContain("onDelete={(id) => void turns.remove(id)}");
  });
});

describe("AssistantPhoneStates", () => {
  it("Me shows the not-for-role line only from the server's availability answer", () => {
    const me = read("src/components/shared/me-screen.tsx");
    expect(me).toContain("aiNotForRole(useAssistantAvailability().data)");
    expect(me).toContain("<AiNotForRole />");
  });

  it("Connected apps carries the audit line", () => {
    expect(read("src/app/ai/connected-apps.tsx")).toContain('t("mobile.ai.connectors.recorded")');
  });

  it("the ai.phone words exist in English and Arabic with the same keys", () => {
    const en = JSON.parse(read("assets/lang/en/ai.phone.json")) as object;
    const ar = JSON.parse(read("assets/lang/ar/ai.phone.json")) as object;
    expect(leaves(ar).sort()).toEqual(leaves(en).sort());
    expect((en as { connectors: { recorded: string } }).connectors.recorded).toBe(
      "Every connection and revoke is recorded with who and when.",
    );
  });
});
