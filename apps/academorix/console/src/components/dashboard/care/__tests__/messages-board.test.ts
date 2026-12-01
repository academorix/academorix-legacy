/*
 * The messages page against MessagesInbox (ACA-2646, wave 1 drift communication-messages.md, the
 * small drifts): the line under the title always shown, New message as a secondary action (Send
 * is the thread's accent), the search inside the list, the folders as tabs with the Unread count,
 * and the empty inbox with the brand illustration and New message.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const view = readFileSync(new URL("../messages-view.tsx", import.meta.url), "utf8");
const page = view.slice(
  view.indexOf("export function MessagesView"),
  view.indexOf("function MessageSearchHits"),
);
const pageState = readFileSync(
  new URL("../../../platform/page-states/page-state.tsx", import.meta.url),
  "utf8",
);

describe("the messages page", () => {
  it("shows the line under the title and New message as a secondary action", () => {
    assert.match(page, /dateNav=\{/);
    assert.match(page, /console\.care\.care\.messages\.description/);
    assert.match(page, /variant="secondary" onPress=\{\(\) => setComposing\(true\)\}/);
    assert.doesNotMatch(page, /variant="primary" onPress=\{\(\) => setComposing\(true\)\}/);
  });

  it("searches inside the list and shows the folders as tabs with the Unread count", () => {
    assert.doesNotMatch(page, /search=\{\{ value: q/);
    assert.match(page, /<SearchField/);
    assert.match(page, /<PageTabs<Folder>/);
    assert.match(page, /count: unread > 0 \? unread : null/);
  });

  it("draws the empty inbox with the brand illustration and New message", () => {
    assert.match(page, /illustration: "empty-inbox" as const/);
    assert.match(page, /action: inbox\.data\?\.canCompose \? newMessage : undefined/);
    assert.match(pageState, /illustration\?: SpotName;/);
  });
});
