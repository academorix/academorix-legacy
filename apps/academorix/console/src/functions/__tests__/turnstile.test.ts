import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { turnstileRefusalCode, turnstileLanguage, turnstileMode } from "../turnstile.function";

/* ACA-2430: the widget is rendered and its script loaded only when the server asks. */

describe("turnstileMode", () => {
  it("is off until the server says it asks (and while that answer is loading)", () => {
    assert.equal(turnstileMode(undefined, "0x4AAA"), "off");
    assert.equal(turnstileMode(false, "0x4AAA"), "off");
    assert.equal(turnstileMode(false, ""), "off");
  });

  it("is on when the server asks and the build has a site key", () => {
    assert.equal(turnstileMode(true, "0x4AAA"), "on");
  });

  it("says so when the server asks and this build has no site key", () => {
    assert.equal(turnstileMode(true, ""), "unconfigured");
  });
});

describe("turnstileLanguage", () => {
  it("passes the catalogue languages Turnstile has and lets it pick for the rest", () => {
    assert.equal(turnstileLanguage("ar"), "ar");
    assert.equal(turnstileLanguage("ru"), "ru");
    assert.equal(turnstileLanguage("en"), "en");
    assert.equal(turnstileLanguage("fr"), "auto");
  });
});

describe("turnstileRefusalCode", () => {
  it("names the server's stable codes in lower case, whichever case they arrive in", () => {
    assert.equal(
      turnstileRefusalCode("identity_turnstile_required"),
      "identity_turnstile_required",
    );
    assert.equal(turnstileRefusalCode("IDENTITY_TURNSTILE_FAILED"), "identity_turnstile_failed");
  });

  it("is null for any other error", () => {
    assert.equal(turnstileRefusalCode("rate_limited"), null);
    assert.equal(turnstileRefusalCode("identity_turnstile_x; drop"), null);
    assert.equal(turnstileRefusalCode(undefined), null);
    assert.equal(turnstileRefusalCode(null), null);
  });
});
