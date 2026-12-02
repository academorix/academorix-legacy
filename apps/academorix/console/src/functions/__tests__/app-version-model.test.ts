import assert from "node:assert/strict";
import { test } from "node:test";

import { buildId, versionFileText } from "../../build/build-id.plugin.ts";
import {
  CHECK_EVERY_MS,
  MIN_GAP_MS,
  PROMPT_EVERY_MS,
  createVersionWatcher,
  isNewerBuild,
  parseVersionFile,
  promptDue,
  promptHeldBy,
  type VersionHost,
} from "../app-version-model.function.ts";

/** A page whose clock, visibility, network and `version.json` the test sets. */
function page(over: Partial<{ served: string | Error; visible: boolean; online: boolean }> = {}) {
  const state = { now: 1_000_000, reads: 0, served: over.served ?? versionFileText("aaaa1111") };
  const host: VersionHost = {
    async readServed() {
      state.reads += 1;
      if (state.served instanceof Error) throw state.served;
      return state.served;
    },
    now: () => state.now,
    visible: () => over.visible ?? true,
    online: () => over.online ?? true,
  };
  return { state, host };
}

test("the file is believed only when it holds a build id", () => {
  assert.equal(parseVersionFile('{"build":"3f9c2a1b7d40"}'), "3f9c2a1b7d40");
  assert.equal(parseVersionFile(versionFileText("t1abc2")), "t1abc2");
  // The SPA fallback answers a missing file with the page: never a version.
  assert.equal(parseVersionFile("<!doctype html><html></html>"), null);
  assert.equal(parseVersionFile("null"), null);
  assert.equal(parseVersionFile("[]"), null);
  assert.equal(parseVersionFile('{"build":42}'), null);
  assert.equal(parseVersionFile('{"build":""}'), null);
  assert.equal(parseVersionFile('{"build":"has space"}'), null);
});

test("only a readable, different build is newer", () => {
  assert.equal(isNewerBuild("aaaa1111", "bbbb2222"), true);
  assert.equal(isNewerBuild("aaaa1111", "aaaa1111"), false);
  assert.equal(isNewerBuild("aaaa1111", null), false);
});

test("the build id is the commit, else a time stamp, and the file names it", () => {
  assert.equal(buildId({ GITHUB_SHA: "3f9c2a1b7d40e5a6b8c9d0e1f2a3b4c5d6e7f8a9" }), "3f9c2a1b7d40");
  assert.equal(buildId({ VITE_BUILD_ID: "release-42", GITHUB_SHA: "3f9c2a1b7d40" }), "release-42");
  assert.equal(buildId({}, 1_700_000_000_000), buildId({ GITHUB_SHA: "  " }, 1_700_000_000_000));
  assert.match(buildId({}, 1_700_000_000_000), /^t[0-9a-z]+$/);
  // Two local builds a moment apart differ.
  assert.notEqual(buildId({}, 1_700_000_000_000), buildId({}, 1_700_000_060_000));
  // Something that is not an id is not used.
  assert.match(buildId({ GITHUB_SHA: "a b" }, 5), /^t[0-9a-z]+$/);
  assert.equal(
    parseVersionFile(versionFileText(buildId({ GITHUB_SHA: "3f9c2a1b7d40" }))),
    "3f9c2a1b7d40",
  );
});

test("a page that has just loaded does not ask for the file it was just served with", async () => {
  const { host, state } = page();
  const watcher = createVersionWatcher(host, "aaaa1111");
  assert.equal(await watcher.check(), "skipped");
  assert.equal(state.reads, 0);
  state.now += MIN_GAP_MS;
  assert.equal(await watcher.check(), "same");
  assert.equal(state.reads, 1);
});

test("the live build is a different one: new, and the page stops reading the file", async () => {
  const { host, state } = page({ served: versionFileText("bbbb2222") });
  const watcher = createVersionWatcher(host, "aaaa1111");
  state.now += CHECK_EVERY_MS;
  assert.equal(await watcher.check(), "new");
  assert.equal(state.reads, 1);
  state.now += CHECK_EVERY_MS;
  assert.equal(await watcher.check(), "new");
  assert.equal(state.reads, 1);
});

test("two asks within a minute make one read, however the page was woken", async () => {
  const { host, state } = page();
  const watcher = createVersionWatcher(host, "aaaa1111");
  state.now += CHECK_EVERY_MS;
  assert.equal(await watcher.check(), "same");
  state.now += MIN_GAP_MS - 1;
  assert.equal(await watcher.check(), "skipped");
  assert.equal(state.reads, 1);
});

test("a read still running is not started twice", async () => {
  const { host, state } = page({ served: versionFileText("bbbb2222") });
  const watcher = createVersionWatcher(host, "aaaa1111");
  state.now += CHECK_EVERY_MS;
  const first = watcher.check();
  assert.equal(await watcher.check(), "skipped");
  assert.equal(await first, "new");
  assert.equal(state.reads, 1);
});

test("a hidden tab and an offline browser do not ask", async () => {
  const hidden = page({ visible: false });
  const w1 = createVersionWatcher(hidden.host, "aaaa1111");
  hidden.state.now += CHECK_EVERY_MS;
  assert.equal(await w1.check(), "skipped");
  const offline = page({ online: false });
  const w2 = createVersionWatcher(offline.host, "aaaa1111");
  offline.state.now += CHECK_EVERY_MS;
  assert.equal(await w2.check(), "skipped");
  assert.equal(hidden.state.reads + offline.state.reads, 0);
});

test("a file that cannot be read, or is not the file, never says new", async () => {
  const down = page({ served: new Error("network") });
  const w1 = createVersionWatcher(down.host, "aaaa1111");
  down.state.now += CHECK_EVERY_MS;
  assert.equal(await w1.check(), "unreadable");
  const html = page({ served: "<!doctype html><title>Console</title>" });
  const w2 = createVersionWatcher(html.host, "aaaa1111");
  html.state.now += CHECK_EVERY_MS;
  assert.equal(await w2.check(), "unreadable");
  // And the next ask, a while later, still reads (one failure is not the end of watching).
  down.state.served = versionFileText("bbbb2222");
  down.state.now += CHECK_EVERY_MS;
  assert.equal(await w1.check(), "new");
});

test("the prompt shows at most once a day", () => {
  const now = 10 * PROMPT_EVERY_MS;
  assert.equal(promptDue(null, now), true);
  assert.equal(promptDue(now - 1000, now), false);
  assert.equal(promptDue(now - PROMPT_EVERY_MS + 1, now), false);
  assert.equal(promptDue(now - PROMPT_EVERY_MS, now), true);
  // A clock that was set back, or a value that is not a time, does not silence it.
  assert.equal(promptDue(now + PROMPT_EVERY_MS, now), true);
  assert.equal(promptDue(Number.NaN, now), true);
});

test("an open drawer or the check-in station holds the prompt back", () => {
  assert.equal(promptHeldBy({ modalOpen: false, station: false }), null);
  assert.equal(promptHeldBy({ modalOpen: true, station: false }), "modal");
  assert.equal(promptHeldBy({ modalOpen: false, station: true }), "station");
  assert.equal(promptHeldBy({ modalOpen: true, station: true }), "station");
});
