// node tools/scripts/event-versions.test.mjs  (pnpm events:test)
import assert from "node:assert/strict";
import { checkTopics, parseTopics } from "./event-versions.mjs";

const v1 = `
export interface ThingChangedV1 {
  version: 1;
  nested: { version: 9 };
}
export const thingChanged = new Topic<ThingChangedV1>("thing-changed", {});
`;
const v2 = (doc) => `
export interface ThingChangedV2 {
  version: 2;
}
${doc}
export const thingChangedV2 = new Topic<ThingChangedV2>("thing-changed-v2", {});
`;
const check = (src) => checkTopics(parseTopics(src));

// Parsing: top-level version only, JSDoc tags read from the comment right above the topic.
assert.deepEqual(parseTopics(v1), [
  {
    name: "thing-changed",
    type: "ThingChangedV1",
    version: 1,
    internalJob: false,
    supersedes: null,
  },
]);
assert.deepEqual(parseTopics(v2("/** @supersedes thing-changed */"))[0].supersedes, {
  name: "thing-changed",
  removed: false,
});

// v1 alone is fine; a v1 naming a predecessor is not.
assert.deepEqual(check(v1), []);
assert.equal(check(v1.replace("export const", "/** @supersedes x */\nexport const")).length, 1);

// Dual publish window: v2 next to its v1.
assert.deepEqual(check(v1 + v2("/** @supersedes thing-changed */")), []);
// v2 without @supersedes, or pointing at nothing.
assert.match(check(v1 + v2(""))[0], /must name its predecessor/);
assert.match(check(v2("/** @supersedes thing-changed */"))[0], /not declared here/);
// After removal: v1 deleted and the tag says so.
assert.deepEqual(check(v2("/** @supersedes thing-changed removed */")), []);
assert.match(check(v1 + v2("/** @supersedes thing-changed removed */"))[0], /still declared/);
// Version gap and suffix mismatch.
const v3 = v2("/** @supersedes thing-changed */").replaceAll("2", "3");
assert.match(check(v1 + v3).join("\n"), /expected 2/);
assert.match(check(v1.replace('"thing-changed"', '"thing-changed-v2"')).join("\n"), /suffix -v2/);
// A version-2 payload on an unsuffixed topic.
assert.match(check(v1.replace("version: 1;", "version: 2;")).join("\n"), /must be a new topic/);

// Missing version fails unless the topic is an internal job.
const job = `
export interface Job { tenantId: string }
export const job = new Topic<Job>("job", {});
`;
assert.match(check(job)[0], /version: N/);
assert.deepEqual(check(job.replace("export const", "/** @internal-job */\nexport const")), []);

console.log("event-versions: ok");
