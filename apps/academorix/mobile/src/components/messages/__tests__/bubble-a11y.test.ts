/*
 * Source-level contract (node, no React Native runtime) for message bubbles, HIGH RISK
 * (safeguarding): a screen reader must reach every attachment in a message. A message's words are
 * ONE accessible element; each attachment is its own element with a role and a label, and no
 * accessible group holds an attachment (an `accessible` container swallows its children).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const read = (rel: string) =>
  readFileSync(join(import.meta.dirname, "..", "..", "..", "..", rel), "utf8");

const bubble = read("src/components/messages/bubble.tsx");
const attachments = read("src/components/messages/attachments.tsx");
const caseMessage = read("src/components/safety/case-message.tsx");
const fileChips = read("src/components/shared/file-chips.tsx");

/** The source between the opening of the first `accessible` View and the first marker after it. */
function between(src: string, startNeedle: RegExp, endNeedle: string): string {
  const start = src.search(startNeedle);
  expect(start).toBeGreaterThan(-1);
  const end = src.indexOf(endNeedle, start);
  expect(end).toBeGreaterThan(start);
  return src.slice(start, end);
}

describe("conversation bubble", () => {
  it("is not itself one accessible group", () => {
    expect(bubble).toMatch(/<Pressable[\s\S]*?accessible=\{false\}[\s\S]*?>/);
  });

  it("closes the accessible text element before the attachments and links", () => {
    const words = between(
      bubble,
      /<View\s+accessible\s+accessibilityRole="text"/,
      "<MessageAttachments",
    );
    expect(words).toContain("</View>");
    expect(words).not.toContain("<LinkCard");
    const beforeLinks = between(
      bubble,
      /<View\s+accessible\s+accessibilityRole="text"/,
      "<LinkCard",
    );
    expect(beforeLinks).toContain("</View>");
  });

  it("does not make the bubble's words a second group inside an accessible parent", () => {
    // Exactly the words element (and the queued bubble's) is `accessible`; never the attachments.
    const accessibleViews = bubble.match(/<View\s+accessible\b/g) ?? [];
    expect(accessibleViews.length).toBe(2);
  });
});

describe("conversation attachments", () => {
  it("gives every picture a role and a label naming the file", () => {
    expect(attachments).toMatch(/accessibilityRole="imagebutton"/);
    expect(attachments).toMatch(
      /accessibilityLabel=\{tr\("mobile\.messages\.imageLabel", \{ name: file\.name \}\)\}/,
    );
  });

  it("gives every link preview a link role and a label", () => {
    expect(attachments).toMatch(/accessibilityRole="link"/);
    expect(attachments).toMatch(/accessibilityLabel=\{tr\("mobile\.messages\.linkLabel"/);
  });

  it("keeps the decorative thumbnails out of the reader", () => {
    expect(attachments.match(/accessible=\{false\}/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe("safeguarding case message", () => {
  it("is not one accessible group around its files", () => {
    // The outer row and the card are not accessible; only the words element is.
    const accessible = caseMessage.match(/^\s+accessible\s*$/gm) ?? [];
    expect(accessible.length).toBe(1);
    const words = between(caseMessage, /<View\s+testID=\{`\$\{testID\}\.text`\}/, "<FileChips");
    expect(words).toContain("accessible");
    expect(words).toContain('accessibilityRole="text"');
    expect(words).toContain("accessibilityLabel=");
    // The words element closes before the file chips.
    expect(words).toContain("</View>");
  });

  it("states how many files the message carries, in the words' label", () => {
    expect(caseMessage).toContain("mobile.messages.attachments");
  });

  it("hides the face from the reader (who is spoken in the label)", () => {
    expect(caseMessage).toMatch(/accessibilityElementsHidden/);
  });

  it("makes each file chip its own link with a label", () => {
    expect(fileChips).toMatch(/accessibilityRole="link"/);
    expect(fileChips).toMatch(/accessibilityLabel=\{t\("mobile\.files\.openNumbered", \{ n \}\)\}/);
  });
});
