/*
 * Source-level contract (node, no React Native runtime) for the chat actions of rows MSG-1 to MSG-5:
 * reactions, edit, reply quote, pin and archive. Pins the safeguarding rules around them: the
 * server's flags decide (`canEdit`, `oversight`, `postBlocked`), "Edited" is never hidden, a reaction
 * never relies on colour alone, and writes go through the hooks with a toast on failure.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(join(import.meta.dirname, "..", "..", rel), "utf8");

const thread = read("app/messages/[id].tsx");
const inbox = read("app/messages/index.tsx");
const bubble = read("components/messages/bubble.tsx");
const reactions = read("components/messages/reactions.tsx");
const flags = read("components/messages/thread-flags.ts");
const row = read("components/messages/thread-row.tsx");

describe("reactions (MSG-1)", () => {
  it("toggle through the hook, with a toast on failure", () => {
    expect(thread).toMatch(/\buseReactToMessage\b/);
    expect(thread).toMatch(/react\s*\.mutateAsync\(\{\s*messageId:\s*m\.id,\s*emoji,\s*on\s*\}\)/);
    expect(thread).toContain("mobile.messages.reactFailed");
  });

  it("show a count, a check mark and words for the caller's own reaction", () => {
    expect(reactions).toContain("r.count");
    expect(reactions).toMatch(/r\.mine \? <Icon as=\{Check\}/);
    expect(reactions).toContain("mobile.messages.reactionMine");
    expect(reactions).toMatch(/accessibilityState=\{\{\s*selected:\s*r\.mine\s*\}\}/);
  });

  it("are not offered to someone reading through oversight", () => {
    expect(thread).toMatch(/canReact\s*=\s*!t\.oversight/);
  });
});

describe("edit (MSG-2)", () => {
  it("is offered only where the server says canEdit, through the hook", () => {
    // The server flag leads; the composer being on screen narrows it, never widens it.
    expect(thread).toMatch(/canEditHere\(m\)\s*\?/);
    expect(thread).toContain("m.canEdit && canWrite");
    expect(thread).toMatch(/\buseEditMessage\b/);
    expect(thread).toMatch(/edit\.mutateAsync\(\{\s*messageId:\s*m\.id,\s*body:\s*text\s*\}\)/);
    expect(thread).toContain("mobile.messages.editFailed");
  });

  it("keeps the 'Edited' marker visible and spoken", () => {
    expect(bubble).toMatch(/m\.edited\s*\?/);
    expect(bubble).toContain("mobile.messages.edited");
  });

  it("needs a connection, like a reply", () => {
    expect(thread).toMatch(
      /needsConnectionNow\s*=\s*needsConnection\s*\|\|\s*\(!online\s*&&\s*\(editing\s*!==\s*null\s*\|\|\s*replyTo\s*!==\s*null\)\)/,
    );
  });
});

describe("reply quote (MSG-3)", () => {
  it("renders the quote the server sent and sends the answered message's id", () => {
    expect(bubble).toMatch(/m\.replyTo\s*\?/);
    expect(bubble).toContain("m.replyTo.senderName");
    expect(thread).toMatch(/replyToMessageId:\s*replyTo\.id/);
  });

  it("is offered only where the server lets the caller post", () => {
    expect(thread).toMatch(/canReplyTo\s*=\s*!t\.oversight\s*&&\s*t\.postBlocked\s*===\s*null/);
  });
});

describe("pin and archive (MSG-4, MSG-5)", () => {
  it("write through the hooks and toast a failure", () => {
    expect(flags).toMatch(/\busePinThread\b/);
    expect(flags).toMatch(/\buseArchiveThread\b/);
    expect(flags).toContain("mobile.messages.pinFailed");
    expect(flags).toContain("mobile.messages.archiveFailed");
  });

  it("offer nothing on a thread read through oversight", () => {
    expect(flags).toMatch(/t\.oversight\s*\?\s*\[\]/);
  });

  it("the thread header and the row's long press carry them", () => {
    expect(thread).toContain("Stack.Toolbar.Menu");
    expect(thread).toMatch(/useThreadFlags\(\)/);
    expect(inbox).toMatch(/flags\.options\(t\)/);
    expect(row).toMatch(/onLongPress:\s*onMenu/);
  });

  it("the folder switch reaches Pinned and Archived and the row says so in words", () => {
    expect(inbox).toContain('value: "archived"');
    expect(inbox).toContain('value: "pinned"');
    expect(row).toContain("mobile.messages.archivedBadge");
    expect(row).toContain("mobile.messages.pinned");
  });

  it("an edit gives the half-typed draft back and is offered only where the composer shows (review)", () => {
    const thread = read("app/messages/[id].tsx");
    expect(thread).toContain("draftBeforeEdit.current = { body, files }");
    expect(thread).toContain("const endEdit = () => {");
    expect(thread).toContain("m.canEdit && canWrite && !t.oversight && !reporting");
    // Cancel, save and an unchanged edit all end through `endEdit`, never by clearing the draft.
    expect(thread).not.toContain('if (editing) setBody("");');
  });
});
