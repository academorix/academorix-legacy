import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadingVisible, PAGE_LOADING_DELAY_MS, resolvePageState } from "../page-states-model";

describe("page states", () => {
  it("no access beats everything", () => {
    assert.equal(
      resolvePageState({ isPending: true, error: new Error("x"), canView: false }),
      "noAccess",
    );
  });
  it("offline explains a pending or failed load, not a loaded page", () => {
    assert.equal(resolvePageState({ isPending: true, online: false }), "offline");
    assert.equal(
      resolvePageState({ isPending: false, error: new Error("x"), online: false }),
      "offline",
    );
    assert.equal(resolvePageState({ isPending: false, count: 3, online: false }), "success");
  });
  it("failed, loading, empty and success", () => {
    assert.equal(resolvePageState({ isPending: false, error: new Error("x") }), "failed");
    assert.equal(resolvePageState({ isPending: true }), "loading");
    assert.equal(resolvePageState({ isPending: false, count: 0 }), "empty");
    assert.equal(resolvePageState({ isPending: false, count: 2 }), "success");
    assert.equal(resolvePageState({ isPending: false }), "success");
  });
  it("the skeleton waits 300 ms", () => {
    assert.equal(PAGE_LOADING_DELAY_MS, 300);
    assert.equal(loadingVisible(299), false);
    assert.equal(loadingVisible(300), true);
  });
});
