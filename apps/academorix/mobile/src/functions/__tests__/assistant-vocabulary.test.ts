import {
  ASSISTANT_SENSITIVE_KEY_PATTERN,
  ASSISTANT_SENSITIVE_TEXT_PATTERN,
  isDeniedAssistantKind,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { SENSITIVE_PATTERN, SENSITIVE_TEXT_PATTERN } from "../assistant-context.function";

// FS-5: the phone and the backend share one vocabulary (the kinds it may never be given, and the
// words that mark a key or a label as medical or safeguarding).
describe("one sensitive vocabulary (FS-5)", () => {
  it("the phone's patterns are the domain's, not a copy", () => {
    expect(SENSITIVE_PATTERN).toBe(ASSISTANT_SENSITIVE_KEY_PATTERN);
    expect(SENSITIVE_TEXT_PATTERN).toBe(ASSISTANT_SENSITIVE_TEXT_PATTERN);
  });

  it("every denied record kind is also caught as a key", () => {
    for (const kind of ["medical", "injury", "incident", "concern", "safeguarding-case"]) {
      expect(isDeniedAssistantKind(kind)).toBe(true);
      expect(ASSISTANT_SENSITIVE_KEY_PATTERN.test(kind)).toBe(true);
    }
  });

  it("a name that contains a word survives in text, an injury update does not", () => {
    expect(ASSISTANT_SENSITIVE_TEXT_PATTERN.test("Casey")).toBe(false);
    expect(ASSISTANT_SENSITIVE_TEXT_PATTERN.test("Omar – injury update")).toBe(true);
  });
});
