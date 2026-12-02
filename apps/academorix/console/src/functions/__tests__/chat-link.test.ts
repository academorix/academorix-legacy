import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CHAT_LINK_PATH,
  CHAT_LINK_SIGN_IN,
  chatLinkFromHash,
  chatLinkReadView,
  chatLinkRefusal,
  codeGroups,
  spokenCode,
} from "../chat-link";

/* ACA-2718: the chat link page reads only a well-formed token from the fragment. */
const TOKEN = "A".repeat(20) + "b-_".repeat(7) + "Zz";

describe("chatLinkFromHash", () => {
  it("reads a sign-in link (#r=) and a step-up link (#s=)", () => {
    assert.equal(TOKEN.length, 43);
    assert.deepEqual(chatLinkFromHash(`#r=${TOKEN}`), { kind: "link", token: TOKEN });
    assert.deepEqual(chatLinkFromHash(`#s=${TOKEN}`), { kind: "step_up", token: TOKEN });
    assert.deepEqual(chatLinkFromHash(`r=${TOKEN}`), { kind: "link", token: TOKEN });
  });

  it("refuses anything else: no fragment, another key, a short, long or odd token, extra parts", () => {
    for (const h of [
      "",
      "#",
      `#x=${TOKEN}`,
      "#r=short",
      `#r=${TOKEN}A`,
      `#r=${TOKEN.slice(0, 42)}!`,
      `#r=${TOKEN}&s=${TOKEN}`,
      `#r=${TOKEN}<script>`,
    ])
      assert.equal(chatLinkFromHash(h), null, h);
  });
});

describe("sign-in comes back here", () => {
  it("the page's own path is a post-sign-in destination that carries no token", () => {
    assert.equal(CHAT_LINK_SIGN_IN, "/sign-in?next=%2Flink%2Fchat");
    // safe-next.ts accepts a plain path like this one (/^(\/[\w-]+)*\/?$/).
    assert.match(CHAT_LINK_PATH, /^(\/[\w-]+)*\/?$/);
    assert.ok(!CHAT_LINK_SIGN_IN.includes("#"));
  });
});

describe("refusals", () => {
  it("a gone link, an impersonation and anything else when reading", () => {
    assert.equal(chatLinkReadView("assistant_channel_link_not_found"), "gone");
    assert.equal(chatLinkReadView("assistant_channel_link_not_while_acting"), "acting");
    assert.equal(chatLinkReadView("unavailable"), "failed");
    assert.equal(chatLinkReadView(null), "failed");
  });

  it("a refused confirm names its reason; a gone link is not a line but the gone page", () => {
    assert.equal(chatLinkRefusal("assistant_channel_link_not_found"), null);
    assert.equal(chatLinkRefusal("assistant_channel_link_phone_unverified"), "phoneUnverified");
    assert.equal(chatLinkRefusal("assistant_channel_link_phone_mismatch"), "phoneMismatch");
    assert.equal(chatLinkRefusal("assistant_channel_academy_ai_off"), "academyAiOff");
    assert.equal(chatLinkRefusal("assistant_channel_off"), "channelOff");
    assert.equal(chatLinkRefusal("assistant_channel_person_ai_off"), "personAiOff");
    assert.equal(chatLinkRefusal("rate_limited"), "tooMany");
    assert.equal(chatLinkRefusal("assistant_channel_link_other_academy"), "otherAcademy");
    assert.equal(chatLinkRefusal("boom"), "failed");
  });
});

describe("the code", () => {
  it("shows in two groups of three and is read digit by digit", () => {
    assert.deepEqual(codeGroups("123456"), ["123", "456"]);
    assert.equal(spokenCode("123456"), "1 2 3 4 5 6");
  });
});
