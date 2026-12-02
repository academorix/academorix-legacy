/*
 * ACA-2585: the acceptance dialog's decision part, rendered under `react-dom/server`. Nothing is
 * pre-ticked: the box is unticked, the name field is empty, and Accept is disabled until the person
 * ticks the box themself. The words shown are the one agreement's, with the version shown, and the
 * audit line says who, when and that version are recorded. The full text opens in a new tab.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createElement } from "react";
import { renderToString } from "react-dom/server";

import { AcceptAgreementPanel, type AcceptPanelWords } from "../accept-agreement-panel.ts";

const WORDS: AcceptPanelWords = {
  unlocksTitle: "What this unlocks",
  unlocks: "Going live",
  readFull: "Read the full text (version 2.0)",
  newTab: "(opens in a new tab)",
  tick: "I have read “Data processing agreement (DPA)” (version 2.0) and accept it on behalf of Falcons Sports Academy.",
  nameLabel: "Your full name",
  nameInvalid: "Type your full name, 2 to 120 characters.",
  audit: "We record who accepted, when, and version 2.0.",
  cancel: "Cancel",
  submit: "Accept",
};

function render(over: { busy?: boolean; documentHref?: string | null } = {}): string {
  return renderToString(
    createElement(AcceptAgreementPanel, {
      words: WORDS,
      documentHref:
        over.documentHref === undefined ? "https://academorix.com/legal/dpa" : over.documentHref,
      busy: over.busy ?? false,
      onCancel: () => undefined,
      onAccept: () => undefined,
    }),
  );
}

/** The opening tag of the element carrying `data-testid`. */
function tagOf(html: string, testId: string): string {
  const at = html.indexOf(`data-testid="${testId}"`);
  assert.ok(at >= 0, `no ${testId} in the markup`);
  const start = html.lastIndexOf("<", at);
  return html.slice(start, html.indexOf(">", at) + 1);
}

describe("the acceptance dialog: nothing is pre-ticked", () => {
  const html = render();

  it("there is exactly one box and it is unticked", () => {
    const boxes = html.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? [];
    assert.equal(boxes.length, 1);
    assert.doesNotMatch(boxes[0] ?? "", /\schecked/);
    assert.doesNotMatch(tagOf(html, "accept-tick"), /data-selected="true"/);
  });

  it("the name is empty: the member types it", () => {
    const named = html.match(/<input[^>]*name="signerName"[^>]*>/g) ?? [];
    assert.equal(named.length, 1);
    assert.doesNotMatch(named[0] ?? "", /value="[^"]+"/);
    assert.match(named[0] ?? "", /maxLength="120"|maxlength="120"/);
  });

  it("Accept is disabled until the box is ticked", () => {
    const submit = tagOf(html, "accept-submit");
    assert.match(submit, /\sdisabled=""/);
    assert.match(submit, /data-disabled="true"/);
  });

  it("shows this agreement's words, its version and the audit line", () => {
    assert.match(html, /Data processing agreement \(DPA\)/);
    assert.match(html, /version 2\.0/);
    assert.match(html, /Falcons Sports Academy/);
    assert.match(html, /We record who accepted, when, and version 2\.0/);
  });

  it("the full text opens in a new tab and says so", () => {
    assert.match(html, /href="https:\/\/academorix\.com\/legal\/dpa"/);
    assert.match(html, /target="_blank"/);
    assert.match(html, /rel="noopener noreferrer"/);
    assert.match(html, /\(opens in a new tab\)/);
  });

  it("no link is drawn when there is no document to show", () => {
    assert.doesNotMatch(render({ documentHref: null }), /<a\s/);
  });

  it("while Accept waits nothing can be changed", () => {
    const busy = render({ busy: true });
    assert.match(tagOf(busy, "accept-tick"), /data-disabled="true"/);
    assert.doesNotMatch(busy.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0] ?? "", /\schecked/);
  });
});
