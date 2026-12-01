import { describe, expect, it } from "vitest";

import { readSource, tagProps } from "#components/pilot-states/contract";

/*
 * F10 (HIGH RISK verdicts): the safeguarding case reference is the only handle the person keeps, so it can
 * be selected and copied as one piece. The shown code is otherwise one selectable cell per character, which
 * can only be copied one character at a time; `CodeDisplay asOne` renders it as a single selectable text.
 * No clipboard package is added: a long press selects the whole token with the system's own copy.
 */
describe("the concern receipt shows the reference as one copyable piece", () => {
  const receipt = readSource("src/components/safety/concern-receipt.tsx");
  const field = readSource("src/components/ui/code-field.tsx");

  it("the reference is a CodeDisplay with asOne", () => {
    const tags = tagProps(receipt, "CodeDisplay");
    expect(tags).toHaveLength(1);
    expect(tags[0]!.props).toMatch(/\basOne\b/);
    expect(tags[0]!.props).toMatch(/code=\{r\.reference\}/);
  });

  it("the reference is never put into a test id", () => {
    const tags = tagProps(receipt, "CodeDisplay");
    expect(tags[0]!.props).toMatch(/testID="concern\.reference"/);
  });

  it("asOne renders a single selectable Text holding the whole code", () => {
    const start = field.indexOf("if (asOne)");
    expect(start).toBeGreaterThan(-1);
    const branch = field.slice(start, field.indexOf("\n  }\n", start));
    const texts = tagProps(branch, "Text");
    expect(texts).toHaveLength(1);
    expect(texts[0]!.props).toMatch(/\bselectable\b/);
    expect(branch).toMatch(/\{code\}/);
    // The whole code, not split into characters.
    expect(branch).not.toMatch(/code\.split/);
  });

  it("the default CodeDisplay is unchanged for pickup and order codes", () => {
    expect(field).toMatch(/code\.split\(""\)\.map/);
  });

  it("adds no clipboard dependency", () => {
    expect(receipt).not.toMatch(/expo-clipboard|@react-native-clipboard/);
    expect(field).not.toMatch(/expo-clipboard|@react-native-clipboard/);
  });
});
